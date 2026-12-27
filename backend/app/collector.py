from __future__ import annotations

import asyncio
import hashlib
import json
import os
import time
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from typing import Any

import httpx

from .db import db_session, get_setting, set_setting
from .sentiment import analyze_news_item, strip_html

HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    ),
    "Accept": "application/json, text/xml, application/rss+xml, */*",
}


class LiveEventHub:
    """In-memory Server-Sent Events hub for pushing live updates to connected UI tabs."""

    def __init__(self) -> None:
        self._subscribers: set[asyncio.Queue[str]] = set()

    def subscribe(self) -> asyncio.Queue[str]:
        q: asyncio.Queue[str] = asyncio.Queue(maxsize=64)
        self._subscribers.add(q)
        return q

    def unsubscribe(self, q: asyncio.Queue[str]) -> None:
        self._subscribers.discard(q)

    async def broadcast(self, event_type: str, payload: dict[str, Any]) -> None:
        msg = json.dumps({"type": event_type, "data": payload, "ts": datetime.now(timezone.utc).isoformat()}, ensure_ascii=False)
        dead: list[asyncio.Queue[str]] = []
        for q in self._subscribers:
            try:
                if q.full():
                    q.get_nowait()
                q.put_nowait(msg)
            except Exception:
                dead.append(q)
        for q in dead:
            self._subscribers.discard(q)


hub = LiveEventHub()


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _log_collector(job_type: str, status: str, message: str, items: int, duration_ms: int) -> None:
    with db_session() as conn:
        conn.execute(
            """
            INSERT INTO collector_logs (job_type, status, message, items_processed, duration_ms, created_at)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (job_type, status, message, items, duration_ms, _now_iso()),
        )
        # Keep recent 150 logs
        conn.execute(
            "DELETE FROM collector_logs WHERE id NOT IN (SELECT id FROM collector_logs ORDER BY id DESC LIMIT 150)"
        )


def _evaluate_alerts() -> int:
    triggered_count = 0
    now_iso = _now_iso()
    with db_session() as conn:
        alerts = conn.execute(
            """
            SELECT a.*, q.price, q.change_pct, s.name_zh
            FROM alerts a
            JOIN quotes q ON a.symbol = q.symbol
            JOIN symbols s ON a.symbol = s.symbol
            WHERE a.enabled = 1
            """
        ).fetchall()
        for a in alerts:
            price = float(a["price"])
            pct = float(a["change_pct"])
            cond = a["condition"]
            thr = float(a["threshold"])
            hit = False
            desc = ""
            if cond == "price_above" and price >= thr:
                hit = True
                desc = f"{a['name_zh']} ({a['symbol']}) 价格 {price:.2f} 突破目标上限 {thr:.2f}"
            elif cond == "price_below" and price <= thr:
                hit = True
                desc = f"{a['name_zh']} ({a['symbol']}) 价格 {price:.2f} 跌破预警下限 {thr:.2f}"
            elif cond == "pct_above" and pct >= thr:
                hit = True
                desc = f"{a['name_zh']} ({a['symbol']}) 涨幅 {pct:+.2f}% 达到预警阈值 {thr:+.2f}%"
            elif cond == "pct_below" and pct <= thr:
                hit = True
                desc = f"{a['name_zh']} ({a['symbol']}) 跌幅 {pct:+.2f}% 触发风控阈值 {thr:+.2f}%"

            conn.execute("UPDATE alerts SET last_checked_at = ? WHERE id = ?", (now_iso, a["id"]))
            if hit and not a["triggered_at"]:
                conn.execute("UPDATE alerts SET triggered_at = ? WHERE id = ?", (now_iso, a["id"]))
                conn.execute(
                    """
                    INSERT INTO alert_logs (alert_id, symbol, message, price, change_pct, created_at)
                    VALUES (?, ?, ?, ?, ?, ?)
                    """,
                    (a["id"], a["symbol"], desc, price, pct, now_iso),
                )
                triggered_count += 1
    return triggered_count


async def fetch_yahoo_symbol(client: httpx.AsyncClient, symbol: str) -> dict[str, Any] | None:
    """Fetch 1y daily chart + live quote metadata from Yahoo Finance v8 chart endpoint."""
    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{symbol}"
    params = {"interval": "1d", "range": "1y"}
    try:
        resp = await client.get(url, params=params, headers=HEADERS, timeout=10.0)
        if resp.status_code != 200:
            return None
        payload = resp.json()
        result_list = payload.get("chart", {}).get("result") or []
        if not result_list:
            return None
        result = result_list[0]
        meta = result.get("meta") or {}
        timestamps = result.get("timestamp") or []
        quote_data = ((result.get("indicators") or {}).get("quote") or [{}])[0]
        opens = quote_data.get("open") or []
        highs = quote_data.get("high") or []
        lows = quote_data.get("low") or []
        closes = quote_data.get("close") or []
        volumes = quote_data.get("volume") or []

        bars: list[tuple] = []
        for ts, o, h, l, c, v in zip(timestamps, opens, highs, lows, closes, volumes):
            if o is None or h is None or l is None or c is None:
                continue
            d_str = datetime.fromtimestamp(ts, tz=timezone.utc).date().isoformat()
            bars.append((symbol, d_str, round(float(o), 4), round(float(h), 4), round(float(l), 4), round(float(c), 4), float(v or 0)))

        if not bars:
            return None

        price = float(meta.get("regularMarketPrice") or bars[-1][5])
        # CRITICAL: Never use meta['chartPreviousClose'] for range=1y — that is the 1-year-ago close!
        if meta.get("regularMarketPreviousClose"):
            prev_close = float(meta["regularMarketPreviousClose"])
        elif len(bars) >= 2:
            # If latest bar close differs significantly from regularMarketPrice (intraday live quote),
            # previous close is bars[-1] only if date is earlier; otherwise bars[-2]
            prev_close = float(bars[-2][5])
        else:
            prev_close = price

        chg = round(price - prev_close, 4)
        chg_pct = round((chg / prev_close) * 100.0, 2) if prev_close else 0.0
        w52_high = float(meta.get("fiftyTwoWeekHigh") or max(b[3] for b in bars))
        w52_low = float(meta.get("fiftyTwoWeekLow") or min(b[4] for b in bars))
        vol = float(meta.get("regularMarketVolume") or bars[-1][6])
        open_p = float(bars[-1][2])
        high_p = float(meta.get("regularMarketDayHigh") or bars[-1][3])
        low_p = float(meta.get("regularMarketDayLow") or bars[-1][4])

        return {
            "symbol": symbol,
            "bars": bars,
            "quote": (
                symbol, round(price, 4), round(prev_close, 4), round(open_p, 4),
                round(high_p, 4), round(low_p, 4), chg, chg_pct, vol,
                round(w52_high, 4), round(w52_low, 4), "yahoo", _now_iso(),
            ),
        }
    except Exception:
        return None


def _to_tencent_code(symbol: str) -> str | None:
    s = symbol.upper()
    if s.endswith(".SS"):
        return "sh" + s[:-3]
    if s.endswith(".SZ"):
        return "sz" + s[:-3]
    if s.endswith(".HK"):
        num = s[:-3].zfill(5)
        return "hk" + num
    if s == "^HSI":
        return "hkHSI"
    return None


async def fetch_tencent_quotes(client: httpx.AsyncClient, symbols: list[str]) -> dict[str, dict[str, Any]]:
    """Batch real-time A-share & HK quote overlay from Tencent Finance (qt.gtimg.cn)."""
    mapping: dict[str, str] = {}
    for sym in symbols:
        code = _to_tencent_code(sym)
        if code:
            mapping[code] = sym
    if not mapping:
        return {}

    url = f"https://qt.gtimg.cn/q={','.join(mapping.keys())}"
    out: dict[str, dict[str, Any]] = {}
    try:
        resp = await client.get(url, headers={"User-Agent": HEADERS["User-Agent"], "Referer": "https://gu.qq.com/"}, timeout=8.0)
        if resp.status_code != 200:
            return {}
        text = resp.content.decode("gbk", errors="ignore")
        for line in text.split(";"):
            line = line.strip()
            if not line or "=\"" not in line:
                continue
            key_part, val_part = line.split("=\"", 1)
            code = key_part.replace("v_", "").strip()
            sym = mapping.get(code)
            if not sym:
                continue
            fields = val_part.rstrip("\"").split("~")
            if len(fields) < 35:
                continue
            price = float(fields[3] or 0)
            prev_close = float(fields[4] or price)
            open_p = float(fields[5] or price)
            if price <= 0:
                continue
            chg = round(price - prev_close, 4)
            chg_pct = round((chg / prev_close) * 100.0, 2) if prev_close else 0.0
            high_p = float(fields[33] or price) if fields[33] else price
            low_p = float(fields[34] or price) if fields[34] else price
            vol = float(fields[6] or 0)
            out[sym] = {
                "price": round(price, 4),
                "prev_close": round(prev_close, 4),
                "open_price": round(open_p, 4),
                "high": round(high_p, 4),
                "low": round(low_p, 4),
                "change": chg,
                "change_pct": chg_pct,
                "volume": vol,
                "source": "tencent",
            }
    except Exception:
        return {}
    return out


async def fetch_binance_crypto(client: httpx.AsyncClient, symbol: str) -> dict[str, Any] | None:
    """Exchange-direct official Binance REST API for crypto pairs like BTC-USD -> BTCUSDT."""
    pair_map = {"BTC-USD": "BTCUSDT", "ETH-USD": "ETHUSDT", "SOL-USD": "SOLUSDT", "BNB-USD": "BNBUSDT"}
    b_sym = pair_map.get(symbol.upper())
    if not b_sym:
        return None
    try:
        t_resp, k_resp = await asyncio.gather(
            client.get("https://api.binance.com/api/v3/ticker/24hr", params={"symbol": b_sym}, timeout=8.0),
            client.get("https://api.binance.com/api/v3/klines", params={"symbol": b_sym, "interval": "1d", "limit": 260}, timeout=8.0),
        )
        if t_resp.status_code != 200 or k_resp.status_code != 200:
            return None
        tk = t_resp.json()
        klines = k_resp.json()
        bars: list[tuple] = []
        for k in klines:
            d_str = datetime.fromtimestamp(k[0] / 1000.0, tz=timezone.utc).date().isoformat()
            bars.append((symbol, d_str, round(float(k[1]), 4), round(float(k[2]), 4), round(float(k[3]), 4), round(float(k[4]), 4), float(k[5])))
        if not bars:
            return None
        price = float(tk["lastPrice"])
        prev_close = float(tk["prevClosePrice"])
        chg = round(float(tk["priceChange"]), 4)
        chg_pct = round(float(tk["priceChangePercent"]), 2)
        high_p = float(tk["highPrice"])
        low_p = float(tk["lowPrice"])
        open_p = float(tk["openPrice"])
        vol = float(tk["volume"])
        w52_high = max(b[3] for b in bars)
        w52_low = min(b[4] for b in bars)
        return {
            "symbol": symbol,
            "bars": bars,
            "quote": (
                symbol, round(price, 4), round(prev_close, 4), round(open_p, 4),
                round(high_p, 4), round(low_p, 4), chg, chg_pct, vol,
                round(w52_high, 4), round(w52_low, 4), "binance", _now_iso(),
            ),
        }
    except Exception:
        return None


async def fetch_finnhub_quote(client: httpx.AsyncClient, symbol: str, api_key: str) -> dict[str, Any] | None:
    """Optional official Finnhub REST API quote overlay when user provides an API key."""
    if not api_key or "^" in symbol or "=" in symbol or "." in symbol or "-" in symbol:
        return None
    try:
        resp = await client.get("https://finnhub.io/api/v1/quote", params={"symbol": symbol, "token": api_key}, timeout=8.0)
        if resp.status_code != 200:
            return None
        d = resp.json()
        price = float(d.get("c") or 0)
        prev_close = float(d.get("pc") or 0)
        if price <= 0 or prev_close <= 0:
            return None
        chg = round(float(d.get("d") if d.get("d") is not None else price - prev_close), 4)
        chg_pct = round(float(d.get("dp") if d.get("dp") is not None else (chg / prev_close) * 100.0), 2)
        return {
            "price": round(price, 4),
            "prev_close": round(prev_close, 4),
            "open_price": round(float(d.get("o") or price), 4),
            "high": round(float(d.get("h") or price), 4),
            "low": round(float(d.get("l") or price), 4),
            "change": chg,
            "change_pct": chg_pct,
            "source": "finnhub",
        }
    except Exception:
        return None


async def sync_market_quotes(symbols: list[str] | None = None) -> dict[str, Any]:
    start = time.monotonic()
    with db_session() as conn:
        if symbols is None:
            rows = conn.execute("SELECT symbol, region, asset_type FROM symbols WHERE is_watchlist = 1 ORDER BY sort_order").fetchall()
            target_meta = [dict(r) for r in rows]
        else:
            rows = conn.execute(
                f"SELECT symbol, region, asset_type FROM symbols WHERE symbol IN ({','.join('?' for _ in symbols)})",
                symbols,
            ).fetchall()
            target_meta = [dict(r) for r in rows]
        finnhub_key = (get_setting(conn, "finnhub_api_key", "") or os.getenv("FINNHUB_API_KEY", "")).strip()

    target_symbols = [m["symbol"] for m in target_meta]
    cn_hk_symbols = [m["symbol"] for m in target_meta if m["region"] in ("CN", "HK")]
    crypto_symbols = [m["symbol"] for m in target_meta if m["asset_type"] == "crypto"]
    us_equity_symbols = [m["symbol"] for m in target_meta if m["region"] == "US" and m["asset_type"] == "equity"]

    sem = asyncio.Semaphore(6)
    updated = 0
    failed = 0
    src_breakdown: dict[str, int] = {}

    async with httpx.AsyncClient(follow_redirects=True) as client:
        # 1) Fetch Binance official direct data for crypto
        binance_results = await asyncio.gather(*(fetch_binance_crypto(client, s) for s in crypto_symbols), return_exceptions=True)
        binance_map = {r["symbol"]: r for r in binance_results if isinstance(r, dict) and r}

        # 2) Fetch Yahoo 1Y OHLCV history & quotes for all remaining symbols
        async def _worker(sym: str):
            async with sem:
                return await fetch_yahoo_symbol(client, sym)

        yahoo_targets = [s for s in target_symbols if s not in binance_map]
        yahoo_results = await asyncio.gather(*(_worker(s) for s in yahoo_targets), return_exceptions=True)

        # 3) Batch real-time CN/HK quote overlay from Tencent Finance
        tencent_map = await fetch_tencent_quotes(client, cn_hk_symbols)

        # 4) Optional official Finnhub overlay for US equities
        finnhub_map: dict[str, dict[str, Any]] = {}
        if finnhub_key and us_equity_symbols:
            async def _fh(sym: str):
                async with sem:
                    return sym, await fetch_finnhub_quote(client, sym, finnhub_key)
            fh_res = await asyncio.gather(*(_fh(s) for s in us_equity_symbols), return_exceptions=True)
            for item in fh_res:
                if isinstance(item, tuple) and item[1]:
                    finnhub_map[item[0]] = item[1]

    now_iso = _now_iso()
    all_chart_res = list(binance_map.values()) + [r for r in yahoo_results if isinstance(r, dict) and r]
    succeeded_syms = {r["symbol"] for r in all_chart_res}

    with db_session() as conn:
        for res in all_chart_res:
            sym = res["symbol"]
            conn.executemany(
                "INSERT OR REPLACE INTO ohlcv (symbol, date, open, high, low, close, volume) VALUES (?, ?, ?, ?, ?, ?, ?)",
                res["bars"],
            )
            q = list(res["quote"])
            # Apply higher-authority real-time quote overlays
            if sym in tencent_map:
                tc = tencent_map[sym]
                q[1], q[2], q[3], q[4], q[5], q[6], q[7], q[8], q[11] = (
                    tc["price"], tc["prev_close"], tc["open_price"], tc["high"], tc["low"],
                    tc["change"], tc["change_pct"], tc["volume"], "tencent",
                )
            elif sym in finnhub_map:
                fh = finnhub_map[sym]
                q[1], q[2], q[3], q[4], q[5], q[6], q[7], q[11] = (
                    fh["price"], fh["prev_close"], fh["open_price"], fh["high"], fh["low"],
                    fh["change"], fh["change_pct"], "finnhub",
                )
            q[12] = now_iso
            conn.execute(
                """
                INSERT OR REPLACE INTO quotes
                (symbol, price, prev_close, open_price, high, low, change, change_pct, volume,
                 week52_high, week52_low, source, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                tuple(q),
            )
            src_name = str(q[11])
            src_breakdown[src_name] = src_breakdown.get(src_name, 0) + 1
            updated += 1

        # Apply Tencent even if Yahoo failed for a CN/HK symbol
        for sym, tc in tencent_map.items():
            if sym not in succeeded_syms:
                conn.execute(
                    """
                    UPDATE quotes SET price=?, prev_close=?, open_price=?, high=?, low=?,
                    change=?, change_pct=?, volume=?, source='tencent', updated_at=? WHERE symbol=?
                    """,
                    (tc["price"], tc["prev_close"], tc["open_price"], tc["high"], tc["low"],
                     tc["change"], tc["change_pct"], tc["volume"], now_iso, sym),
                )
                src_breakdown["tencent"] = src_breakdown.get("tencent", 0) + 1
                succeeded_syms.add(sym)
                updated += 1

        failed = max(0, len(target_symbols) - len(succeeded_syms))
        if updated > 0:
            set_setting(conn, "last_sync_at", now_iso)
            set_setting(conn, "data_mode", "live")

    triggered = _evaluate_alerts()
    dur_ms = int((time.monotonic() - start) * 1000)

    if updated > 0:
        detail = " / ".join(f"{k}:{v}" for k, v in sorted(src_breakdown.items()))
        status = "ok" if failed == 0 else "warn"
        msg = f"多源同步完成（{detail}），成功 {updated}，失败 {failed}，触发预警 {triggered}"
    else:
        status = "warn"
        msg = f"无法连接外网行情源（已保留本地基准/缓存数据，共 {len(target_symbols)} 个标的）"

    _log_collector("quotes", status, msg, updated, dur_ms)
    await hub.broadcast("quotes_updated", {"updated": updated, "failed": failed, "triggered": triggered, "sources": src_breakdown})
    return {"updated": updated, "failed": failed, "triggered": triggered, "sources": src_breakdown, "duration_ms": dur_ms, "message": msg}


def _parse_feed_xml(xml_text: str, source_name: str, region: str) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    try:
        root = ET.fromstring(xml_text.strip())
    except Exception:
        return items

    now_iso = _now_iso()

    def _safe_date(raw: str | None) -> str:
        if not raw:
            return now_iso
        raw = raw.strip()
        try:
            return parsedate_to_datetime(raw).astimezone(timezone.utc).isoformat()
        except Exception:
            try:
                return datetime.fromisoformat(raw.replace("Z", "+00:00")).astimezone(timezone.utc).isoformat()
            except Exception:
                return now_iso

    # RSS 2.0
    rss_items = root.findall(".//item")
    for el in rss_items[:25]:
        title = strip_html(el.findtext("title") or "")
        link = (el.findtext("link") or "").strip()
        desc = strip_html(el.findtext("description") or "")[:450]
        pub = _safe_date(el.findtext("pubDate"))
        if not title or not link:
            continue
        items.append({"title": title, "summary": desc, "url": link, "source": source_name, "region": region, "published_at": pub})

    # Atom fallback
    if not items:
        ns = {"atom": "http://www.w3.org/2005/Atom"}
        for el in root.findall(".//atom:entry", ns)[:25]:
            title = strip_html(el.findtext("atom:title", default="", namespaces=ns))
            link_el = el.find("atom:link", ns)
            link = (link_el.attrib.get("href", "") if link_el is not None else "").strip()
            desc = strip_html(el.findtext("atom:summary", default="", namespaces=ns) or el.findtext("atom:content", default="", namespaces=ns))[:450]
            pub = _safe_date(el.findtext("atom:updated", default="", namespaces=ns) or el.findtext("atom:published", default="", namespaces=ns))
            if not title or not link:
                continue
            items.append({"title": title, "summary": desc, "url": link, "source": source_name, "region": region, "published_at": pub})

    return items


async def sync_rss_news() -> dict[str, Any]:
    start = time.monotonic()
    with db_session() as conn:
        sources = conn.execute("SELECT * FROM rss_sources WHERE enabled = 1").fetchall()

    inserted = 0
    ok_sources = 0
    failed_sources = 0
    now_iso = _now_iso()

    async with httpx.AsyncClient(follow_redirects=True) as client:
        for src in sources:
            src_id = src["id"]
            src_name = src["name"]
            src_url = src["url"]
            src_region = src["region"]
            try:
                resp = await client.get(src_url, headers=HEADERS, timeout=10.0)
                if resp.status_code != 200:
                    raise RuntimeError(f"HTTP {resp.status_code}")
                # Decode UTF-8 cleanly with fallback for Chinese RSS feeds
                try:
                    raw_text = resp.content.decode("utf-8")
                except UnicodeDecodeError:
                    raw_text = resp.content.decode("gb18030", errors="ignore")
                parsed = _parse_feed_xml(raw_text, src_name, src_region)
                src_added = 0
                with db_session() as conn:
                    for item in parsed:
                        uid = hashlib.sha256(f"{item['url']}|{item['title']}".encode()).hexdigest()[:24]
                        analysis = analyze_news_item(item["title"], item["summary"])
                        cur = conn.execute(
                            """
                            INSERT OR IGNORE INTO news
                            (uid, title, title_zh, summary, url, source, region, category,
                             sentiment_label, sentiment_score, tickers, tags, published_at, fetched_at, is_bookmarked, is_live)
                            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1)
                            """,
                            (
                                uid, item["title"], None, item["summary"], item["url"],
                                item["source"], item["region"], analysis["category"],
                                analysis["sentiment_label"], analysis["sentiment_score"],
                                json.dumps(analysis["tickers"], ensure_ascii=False),
                                json.dumps(analysis["tags"], ensure_ascii=False),
                                item["published_at"], now_iso,
                            ),
                        )
                        if cur.rowcount > 0:
                            src_added += 1
                    conn.execute(
                        "UPDATE rss_sources SET last_fetched_at = ?, last_status = 'ok', item_count = item_count + ? WHERE id = ?",
                        (now_iso, src_added, src_id),
                    )
                inserted += src_added
                ok_sources += 1
            except Exception as exc:
                failed_sources += 1
                with db_session() as conn:
                    conn.execute(
                        "UPDATE rss_sources SET last_fetched_at = ?, last_status = ? WHERE id = ?",
                        (now_iso, f"err: {str(exc)[:60]}", src_id),
                    )

    dur_ms = int((time.monotonic() - start) * 1000)
    status = "ok" if ok_sources > 0 and failed_sources == 0 else ("warn" if ok_sources > 0 or len(sources) > 0 else "error")
    msg = (
        f"资讯采集完成：{ok_sources}/{len(sources)} 个RSS源成功，新增 {inserted} 条新闻"
        if ok_sources > 0
        else "RSS资讯源暂不可达（已保留本地归档与基准快讯）"
    )
    _log_collector("news", status, msg, inserted, dur_ms)
    await hub.broadcast("news_updated", {"inserted": inserted, "ok_sources": ok_sources, "failed_sources": failed_sources})
    return {"inserted": inserted, "ok_sources": ok_sources, "failed_sources": failed_sources, "duration_ms": dur_ms, "message": msg}


async def test_rss_feed(url: str) -> dict[str, Any]:
    async with httpx.AsyncClient(follow_redirects=True) as client:
        try:
            resp = await client.get(url, headers=HEADERS, timeout=10.0)
            if resp.status_code != 200:
                return {"ok": False, "message": f"HTTP 状态码 {resp.status_code}", "count": 0}
            parsed = _parse_feed_xml(resp.text, "Preview", "GLOBAL")
            return {
                "ok": len(parsed) > 0,
                "count": len(parsed),
                "sample_title": parsed[0]["title"] if parsed else None,
                "message": f"解析成功，检测到 {len(parsed)} 条新闻" if parsed else "未检测到有效的 RSS/Atom 条目",
            }
        except Exception as exc:
            return {"ok": False, "message": f"连接失败: {str(exc)[:100]}", "count": 0}


class BackgroundCollector:
    def __init__(self) -> None:
        self._task: asyncio.Task | None = None
        self._stop = asyncio.Event()
        self.running = False
        self.last_run: str | None = None
        self.is_syncing = False

    def start(self) -> None:
        if self._task and not self._task.done():
            return
        self._stop.clear()
        self._task = asyncio.create_task(self._loop())
        self.running = True

    def stop(self) -> None:
        self._stop.set()
        self.running = False

    async def _loop(self) -> None:
        # Initial quick delay so server responds fast on boot
        try:
            await asyncio.wait_for(self._stop.wait(), timeout=3.0)
            return
        except asyncio.TimeoutError:
            pass

        while not self._stop.is_set():
            with db_session() as conn:
                enabled = get_setting(conn, "collector_enabled", "true") == "true"
                interval_s = max(60, int(get_setting(conn, "collector_interval_sec", "180") or 180))

            if enabled and not self.is_syncing:
                self.is_syncing = True
                try:
                    await sync_market_quotes()
                    await sync_rss_news()
                    self.last_run = _now_iso()
                finally:
                    self.is_syncing = False

            try:
                await asyncio.wait_for(self._stop.wait(), timeout=float(interval_s))
            except asyncio.TimeoutError:
                continue


collector = BackgroundCollector()
