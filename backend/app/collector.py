from __future__ import annotations

import asyncio
import hashlib
import json
import os
import re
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
    "Referer": "https://gu.qq.com/",
    "Accept": "application/json, text/xml, application/rss+xml, text/html, */*",
}


class LiveEventHub:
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


def _to_tencent_code(symbol: str) -> str | None:
    s = symbol.upper()
    if s.endswith(".SS"):
        return "sh" + s[:-3]
    if s.endswith(".SZ"):
        return "sz" + s[:-3]
    if s.endswith(".BJ"):
        return "bj" + s[:-3]
    if s.endswith(".HK"):
        return "hk" + s[:-3].zfill(5)
    return None


def _safe_float(val: str | None, default: float = 0.0) -> float:
    if not val:
        return default
    try:
        return float(val)
    except Exception:
        return default


async def fetch_tencent_quotes(client: httpx.AsyncClient, symbols: list[str]) -> dict[str, dict[str, Any]]:
    """Single ultra-fast batch call returning real-time A-share quotes + PE/PB/turnover/amount/market cap."""
    mapping: dict[str, str] = {}
    for sym in symbols:
        code = _to_tencent_code(sym)
        if code:
            mapping[code] = sym
    if not mapping:
        return {}

    out: dict[str, dict[str, Any]] = {}
    codes = list(mapping.keys())
    for i in range(0, len(codes), 40):
        chunk = codes[i : i + 40]
        url = f"https://qt.gtimg.cn/q={','.join(chunk)}"
        try:
            resp = await client.get(url, headers=HEADERS, timeout=10.0)
            if resp.status_code != 200:
                continue
            text = resp.content.decode("gbk", errors="ignore")
            for line in text.split(";"):
                line = line.strip()
                if not line or '="' not in line:
                    continue
                key_part, val_part = line.split('="', 1)
                code = key_part.replace("v_", "").strip()
                sym = mapping.get(code)
                if not sym:
                    continue
                fields = val_part.rstrip('"').split("~")
                if len(fields) < 46:
                    continue
                price = _safe_float(fields[3])
                if price <= 0:
                    continue
                prev_close = _safe_float(fields[4], price)
                open_p = _safe_float(fields[5], price)
                vol = _safe_float(fields[6]) * 100.0  # lots -> shares
                chg = round(price - prev_close, 4)
                chg_pct = round((chg / prev_close) * 100.0, 2) if prev_close else 0.0
                high_p = _safe_float(fields[33], price)
                low_p = _safe_float(fields[34], price)
                amount_wan = _safe_float(fields[37])  # 万元
                turnover_rate = _safe_float(fields[38]) if len(fields) > 38 else 0.0
                pe_ttm = _safe_float(fields[39]) if len(fields) > 39 else None
                float_cap_yi = _safe_float(fields[44]) if len(fields) > 44 else 0.0
                total_cap_yi = _safe_float(fields[45]) if len(fields) > 45 else 0.0
                pb = _safe_float(fields[46]) if len(fields) > 46 else None

                out[sym] = {
                    "price": round(price, 2),
                    "prev_close": round(prev_close, 2),
                    "open_price": round(open_p, 2),
                    "high": round(high_p, 2),
                    "low": round(low_p, 2),
                    "change": round(chg, 2),
                    "change_pct": chg_pct,
                    "volume": round(vol, 0),
                    "turnover_rate": round(turnover_rate, 2) if turnover_rate else None,
                    "amount_yi": round(amount_wan / 10000.0, 2) if amount_wan else None,
                    "total_cap_yi": round(total_cap_yi, 1) if total_cap_yi else None,
                    "float_cap_yi": round(float_cap_yi, 1) if float_cap_yi else None,
                    "pe_ttm": round(pe_ttm, 2) if pe_ttm and pe_ttm > 0 else None,
                    "pb": round(pb, 2) if pb and pb > 0 else None,
                    "source": "tencent",
                }
        except Exception:
            continue
    return out


async def fetch_tencent_kline(client: httpx.AsyncClient, symbol: str, count: int = 160) -> list[tuple]:
    """Fetch forward-adjusted (前复权 qfq) A-share daily K-lines from Tencent ifzq endpoint."""
    code = _to_tencent_code(symbol)
    if not code:
        return []
    url = f"https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param={code},day,,,{count},qfq"
    try:
        resp = await client.get(url, headers=HEADERS, timeout=10.0)
        if resp.status_code != 200:
            return []
        payload = resp.json()
        node = (payload.get("data") or {}).get(code) or {}
        raw_bars = node.get("qfqday") or node.get("day") or []
        bars: list[tuple] = []
        for row in raw_bars:
            if len(row) < 6:
                continue
            d_str = str(row[0])
            o = _safe_float(str(row[1]))
            c = _safe_float(str(row[2]))
            h = _safe_float(str(row[3]))
            l = _safe_float(str(row[4]))
            v = _safe_float(str(row[5])) * 100.0
            if c <= 0:
                continue
            bars.append((symbol, d_str, round(o, 2), round(h, 2), round(l, 2), round(c, 2), round(v, 0)))
        return bars
    except Exception:
        return []


async def sync_market_quotes(symbols: list[str] | None = None, include_klines: bool = True) -> dict[str, Any]:
    start = time.monotonic()
    with db_session() as conn:
        if symbols is None:
            rows = conn.execute("SELECT symbol FROM symbols WHERE is_watchlist = 1 ORDER BY sort_order").fetchall()
            target_symbols = [r["symbol"] for r in rows]
        else:
            target_symbols = symbols

    now_iso = _now_iso()
    sem = asyncio.Semaphore(8)

    async with httpx.AsyncClient(follow_redirects=True) as client:
        # 1) One single blazing-fast batch request for all real-time A-share quotes + fundamentals
        tc_map = await fetch_tencent_quotes(client, target_symbols)

        # 2) Concurrent forward-adjusted K-line fetch (optional skip for ultra-fast snapshot refresh)
        kline_map: dict[str, list[tuple]] = {}
        if include_klines:
            async def _kw(sym: str):
                async with sem:
                    return sym, await fetch_tencent_kline(client, sym, count=140)
            k_res = await asyncio.gather(*(_kw(s) for s in target_symbols), return_exceptions=True)
            for item in k_res:
                if isinstance(item, tuple) and item[1]:
                    kline_map[item[0]] = item[1]

    # Single batched DB session (HUGE speedup for Turso cloud HTTP pipeline!)
    all_quote_rows: list[tuple] = []
    all_extra_rows: list[tuple] = []
    all_bar_rows: list[tuple] = []
    updated = 0

    for sym in target_symbols:
        bars = kline_map.get(sym, [])
        if bars:
            all_bar_rows.extend(bars)
        tc = tc_map.get(sym)
        if tc:
            w52_high = max((b[3] for b in bars), default=tc["high"])
            w52_low = min((b[4] for b in bars), default=tc["low"])
            all_quote_rows.append((
                sym, tc["price"], tc["prev_close"], tc["open_price"], tc["high"], tc["low"],
                tc["change"], tc["change_pct"], tc["volume"], w52_high, w52_low, "tencent", now_iso,
            ))
            all_extra_rows.append((
                sym, tc["turnover_rate"], tc["amount_yi"], tc["total_cap_yi"],
                tc["float_cap_yi"], tc["pe_ttm"], tc["pb"], now_iso,
            ))
            updated += 1
        elif bars:
            last_b = bars[-1]
            prev_b = bars[-2] if len(bars) >= 2 else last_b
            chg = round(last_b[5] - prev_b[5], 2)
            chg_pct = round(chg / prev_b[5] * 100.0, 2) if prev_b[5] else 0.0
            all_quote_rows.append((
                sym, last_b[5], prev_b[5], last_b[2], last_b[3], last_b[4],
                chg, chg_pct, last_b[6], max(b[3] for b in bars), min(b[4] for b in bars),
                "tencent", now_iso,
            ))
            updated += 1

    with db_session() as conn:
        if all_quote_rows:
            conn.executemany(
                """
                INSERT OR REPLACE INTO quotes
                (symbol, price, prev_close, open_price, high, low, change, change_pct, volume,
                 week52_high, week52_low, source, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                all_quote_rows,
            )
        if all_extra_rows:
            conn.executemany(
                """
                INSERT OR REPLACE INTO quote_extras
                (symbol, turnover_rate, amount_yi, total_cap_yi, float_cap_yi, pe_ttm, pb, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                all_extra_rows,
            )
            # Also sync latest PE/PB/total_cap onto symbols table
            conn.executemany(
                """
                UPDATE symbols SET
                  pe_ratio = COALESCE(?, pe_ratio),
                  pb_ratio = COALESCE(?, pb_ratio),
                  market_cap_b = CASE WHEN ? > 0 THEN ? ELSE market_cap_b END
                WHERE symbol = ?
                """,
                [(e[5], e[6], e[3] or 0, round((e[3] or 0) / 7.2, 1), e[0]) for e in all_extra_rows],
            )
        if all_bar_rows:
            conn.executemany(
                "INSERT OR REPLACE INTO ohlcv (symbol, date, open, high, low, close, volume) VALUES (?, ?, ?, ?, ?, ?, ?)",
                all_bar_rows,
            )
        if updated > 0:
            set_setting(conn, "last_sync_at", now_iso)
            set_setting(conn, "data_mode", "live")

    failed = max(0, len(target_symbols) - updated)
    triggered = _evaluate_alerts()
    dur_ms = int((time.monotonic() - start) * 1000)

    if updated > 0:
        status = "ok" if failed == 0 else "warn"
        msg = f"A股多源同步完成（腾讯实时+前复权K线）：成功 {updated}/{len(target_symbols)}，K线 {len(all_bar_rows)} 根，触发预警 {triggered}"
    else:
        status = "warn"
        msg = "暂时无法连接腾讯行情源（已保留本地缓存数据）"

    _log_collector("quotes", status, msg, updated, dur_ms)
    await hub.broadcast("quotes_updated", {"updated": updated, "failed": failed, "triggered": triggered, "bars": len(all_bar_rows)})
    return {"updated": updated, "failed": failed, "triggered": triggered, "bars": len(all_bar_rows), "duration_ms": dur_ms, "message": msg}


async def fetch_eastmoney_7x24(client: httpx.AsyncClient, page_size: int = 25) -> list[dict[str, Any]]:
    url = f"https://np-listapi.eastmoney.com/comm/web/getFastNewsList?client=web&biz=web_724&fastColumn=102&sortEnd=&pageSize={page_size}&req_trace=1"
    try:
        resp = await client.get(url, headers={"User-Agent": HEADERS["User-Agent"], "Referer": "https://kuaixun.eastmoney.com/"}, timeout=10.0)
        if resp.status_code != 200:
            return []
        data = (resp.json().get("data") or {}).get("fastNewsList") or []
        out = []
        for it in data:
            title = strip_html(it.get("title") or "")
            summary = strip_html(it.get("summary") or "")
            if not title and summary:
                title = summary[:48]
            code = str(it.get("code") or "")
            link = f"https://finance.eastmoney.com/a/{code}.html" if code else "https://kuaixun.eastmoney.com/"
            show_time = str(it.get("showTime") or "").strip()
            try:
                pub_iso = datetime.strptime(show_time, "%Y-%m-%d %H:%M:%S").isoformat() + "+08:00"
            except Exception:
                pub_iso = _now_iso()
            if title:
                out.append({
                    "title": title,
                    "summary": summary or title,
                    "url": link,
                    "source": "东方财富7×24",
                    "region": "CN",
                    "published_at": pub_iso,
                })
        return out
    except Exception:
        return []


async def fetch_sina_7x24(client: httpx.AsyncClient, page_size: int = 25) -> list[dict[str, Any]]:
    url = f"https://zhibo.sina.com.cn/api/zhibo/feed?page=1&page_size={page_size}&zhibo_id=152"
    try:
        resp = await client.get(url, headers={"User-Agent": HEADERS["User-Agent"], "Referer": "https://finance.sina.com.cn/"}, timeout=10.0)
        if resp.status_code != 200:
            return []
        lst = (((resp.json().get("result") or {}).get("data") or {}).get("feed") or {}).get("list") or []
        out = []
        for it in lst:
            raw = strip_html(it.get("rich_text") or "")
            if not raw:
                continue
            m = re.match(r"【([^】]+)】(.*)$", raw)
            title = m.group(1).strip() if m else raw[:52]
            summary = raw
            link = str(it.get("docurl") or "https://finance.sina.com.cn/7x24/").strip()
            ct = str(it.get("create_time") or "").strip()
            try:
                pub_iso = datetime.strptime(ct, "%Y-%m-%d %H:%M:%S").isoformat() + "+08:00"
            except Exception:
                pub_iso = _now_iso()
            out.append({
                "title": title,
                "summary": summary,
                "url": link,
                "source": "新浪财经7×24",
                "region": "CN",
                "published_at": pub_iso,
            })
        return out
    except Exception:
        return []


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

    for el in root.findall(".//item")[:20]:
        title = strip_html(el.findtext("title") or "")
        link = (el.findtext("link") or "").strip()
        desc = strip_html(el.findtext("description") or "")[:450]
        pub = _safe_date(el.findtext("pubDate"))
        if title and link:
            items.append({"title": title, "summary": desc, "url": link, "source": source_name, "region": region, "published_at": pub})

    if not items:
        ns = {"atom": "http://www.w3.org/2005/Atom"}
        for el in root.findall(".//atom:entry", ns)[:20]:
            title = strip_html(el.findtext("atom:title", default="", namespaces=ns))
            link_el = el.find("atom:link", ns)
            link = (link_el.attrib.get("href", "") if link_el is not None else "").strip()
            desc = strip_html(el.findtext("atom:summary", default="", namespaces=ns) or el.findtext("atom:content", default="", namespaces=ns))[:450]
            pub = _safe_date(el.findtext("atom:updated", default="", namespaces=ns) or el.findtext("atom:published", default="", namespaces=ns))
            if title and link:
                items.append({"title": title, "summary": desc, "url": link, "source": source_name, "region": region, "published_at": pub})
    return items


async def sync_rss_news() -> dict[str, Any]:
    start = time.monotonic()
    with db_session() as conn:
        sources = [dict(r) for r in conn.execute("SELECT * FROM rss_sources WHERE enabled = 1").fetchall()]
        keywords = [dict(r) for r in conn.execute("SELECT id, keyword FROM watch_keywords WHERE enabled = 1").fetchall()]

    now_iso = _now_iso()
    collected_items: list[tuple[int, dict[str, Any]]] = []
    source_updates: list[tuple] = []
    ok_sources = 0
    failed_sources = 0

    async with httpx.AsyncClient(follow_redirects=True) as client:
        for src in sources:
            src_id = src["id"]
            src_url = str(src["url"])
            try:
                if src_url == "builtin://eastmoney-7x24":
                    parsed = await fetch_eastmoney_7x24(client, page_size=25)
                elif src_url == "builtin://sina-7x24":
                    parsed = await fetch_sina_7x24(client, page_size=25)
                else:
                    resp = await client.get(src_url, headers=HEADERS, timeout=10.0)
                    if resp.status_code != 200:
                        raise RuntimeError(f"HTTP {resp.status_code}")
                    try:
                        raw_text = resp.content.decode("utf-8")
                    except UnicodeDecodeError:
                        raw_text = resp.content.decode("gb18030", errors="ignore")
                    parsed = _parse_feed_xml(raw_text, src["name"], src["region"])

                for p in parsed:
                    collected_items.append((src_id, p))
                source_updates.append((now_iso, "ok", len(parsed), src_id))
                ok_sources += 1
            except Exception as exc:
                failed_sources += 1
                source_updates.append((now_iso, f"err: {str(exc)[:50]}", 0, src_id))

    news_rows: list[tuple] = []
    kw_hits: dict[int, int] = {}

    for _src_id, item in collected_items:
        uid = hashlib.sha256(f"{item['url']}|{item['title']}".encode()).hexdigest()[:24]
        analysis = analyze_news_item(item["title"], item["summary"])
        hay = f"{item['title']} {item['summary']}"
        extra_tags = list(analysis["tags"])
        for kw in keywords:
            if kw["keyword"] in hay:
                kw_hits[kw["id"]] = kw_hits.get(kw["id"], 0) + 1
                if kw["keyword"] not in extra_tags:
                    extra_tags.append(kw["keyword"])

        news_rows.append((
            uid, item["title"], None, item["summary"], item["url"],
            item["source"], item["region"], analysis["category"],
            analysis["sentiment_label"], analysis["sentiment_score"],
            json.dumps(analysis["tickers"], ensure_ascii=False),
            json.dumps(extra_tags[:6], ensure_ascii=False),
            item["published_at"], now_iso,
        ))

    inserted = 0
    with db_session() as conn:
        if news_rows:
            cur = conn.executemany(
                """
                INSERT OR IGNORE INTO news
                (uid, title, title_zh, summary, url, source, region, category,
                 sentiment_label, sentiment_score, tickers, tags, published_at, fetched_at, is_bookmarked, is_live)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1)
                """,
                news_rows,
            )
            inserted = max(0, cur.rowcount)
        if source_updates:
            conn.executemany(
                "UPDATE rss_sources SET last_fetched_at = ?, last_status = ?, item_count = ? WHERE id = ?",
                source_updates,
            )
        for kw_id, cnt in kw_hits.items():
            conn.execute("UPDATE watch_keywords SET hit_count = hit_count + ? WHERE id = ?", (cnt, kw_id))

    dur_ms = int((time.monotonic() - start) * 1000)
    status = "ok" if ok_sources > 0 and failed_sources == 0 else ("warn" if ok_sources > 0 else "error")
    msg = f"情报采集完成：{ok_sources}/{len(sources)} 个源成功，扫描 {len(news_rows)} 条，新增 {inserted} 条"
    _log_collector("news", status, msg, inserted, dur_ms)
    await hub.broadcast("news_updated", {"inserted": inserted, "ok_sources": ok_sources, "failed_sources": failed_sources})
    return {"inserted": inserted, "scanned": len(news_rows), "ok_sources": ok_sources, "failed_sources": failed_sources, "duration_ms": dur_ms, "message": msg}


async def scrape_url_content(url: str) -> dict[str, Any]:
    """Extract clean title & readable text from any web article URL for archiving."""
    async with httpx.AsyncClient(follow_redirects=True) as client:
        resp = await client.get(url, headers=HEADERS, timeout=12.0)
        if resp.status_code != 200:
            raise RuntimeError(f"网页抓取失败 HTTP {resp.status_code}")
        try:
            html = resp.content.decode("utf-8")
        except UnicodeDecodeError:
            html = resp.content.decode("gb18030", errors="ignore")

    m_title = re.search(r"<title[^>]*>(.*?)</title>", html, re.S | re.I)
    title = strip_html(m_title.group(1)) if m_title else url

    # Remove scripts/styles/nav then extract paragraphs
    cleaned = re.sub(r"<(script|style|noscript|header|footer|nav)[^>]*>.*?</\1>", " ", html, flags=re.S | re.I)
    paras = [strip_html(p) for p in re.findall(r"<p[^>]*>(.*?)</p>", cleaned, flags=re.S | re.I)]
    paras = [p for p in paras if len(p) >= 18]
    body = "\n\n".join(paras[:35]) if paras else strip_html(cleaned)[:2500]
    analysis = analyze_news_item(title, body[:800])
    return {
        "title": title[:180],
        "summary": body[:200],
        "content": body,
        "url": url,
        "sentiment_label": analysis["sentiment_label"],
        "tickers": analysis["tickers"],
        "tags": analysis["tags"],
    }


async def test_rss_feed(url: str) -> dict[str, Any]:
    async with httpx.AsyncClient(follow_redirects=True) as client:
        try:
            if url == "builtin://eastmoney-7x24":
                parsed = await fetch_eastmoney_7x24(client, 5)
            elif url == "builtin://sina-7x24":
                parsed = await fetch_sina_7x24(client, 5)
            else:
                resp = await client.get(url, headers=HEADERS, timeout=10.0)
                if resp.status_code != 200:
                    return {"ok": False, "message": f"HTTP 状态码 {resp.status_code}", "count": 0}
                parsed = _parse_feed_xml(resp.text, "Preview", "CN")
            return {
                "ok": len(parsed) > 0,
                "count": len(parsed),
                "sample_title": parsed[0]["title"] if parsed else None,
                "message": f"解析成功，检测到 {len(parsed)} 条情报" if parsed else "未检测到有效条目",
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
        try:
            await asyncio.wait_for(self._stop.wait(), timeout=2.5)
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
