from __future__ import annotations

import asyncio
import csv
import io
import json
import os
import time
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from fastapi import FastAPI, Header, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from .analytics import compute_comparison
from .collector import collector, fetch_eastmoney_7x24, fetch_sina_7x24, fetch_tencent_quotes, hub, scrape_url_content, sync_market_quotes, sync_rss_news, test_rss_feed
from .db import BASE_DIR, DB_PATH, db_session, get_setting, init_db, is_turso_mode, parse_json_list, set_setting
from .indicators import compute_indicators
from .seed import seed_database_if_empty
from .sentiment import analyze_news_item
import hashlib
import httpx

# Lightweight in-memory TTL cache to make Vercel/Turso reads sub-200ms
_CACHE: dict[str, tuple[float, Any]] = {}


def _cache_get(key: str, ttl_sec: float) -> Any | None:
    hit = _CACHE.get(key)
    if hit and (time.monotonic() - hit[0]) < ttl_sec:
        return hit[1]
    return None


def _cache_set(key: str, val: Any) -> None:
    _CACHE[key] = (time.monotonic(), val)


def _cache_clear() -> None:
    _CACHE.clear()

IS_SERVERLESS = os.getenv("VERCEL") == "1" or os.getenv("DISABLE_BACKGROUND_COLLECTOR") == "1"


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    if not IS_SERVERLESS:
        seed_database_if_empty()
        collector.start()
    yield
    if not IS_SERVERLESS:
        collector.stop()


app = FastAPI(
    title="Meridian Financial Terminal API",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ─── Pydantic Schemas ────────────────────────────────────────────────────────

class WatchlistAdd(BaseModel):
    symbol: str = Field(..., min_length=1, max_length=20)
    name: str = Field(..., min_length=1, max_length=80)
    name_zh: str = Field(..., min_length=1, max_length=80)
    region: str = "US"
    asset_type: str = "equity"
    sector: str = "自定义"
    exchange: str = "CUSTOM"
    currency: str = "USD"
    market_cap_b: float = 100.0


class ArchivePayload(BaseModel):
    title: str = Field(..., min_length=1, max_length=200)
    category: str = "thesis"
    tickers: list[str] = []
    tags: list[str] = []
    conviction: str = "medium"
    stance: str = "neutral"
    target_price: float | None = None
    entry_price: float | None = None
    summary: str = ""
    content: str = ""
    source_url: str | None = None
    news_id: int | None = None


class RssSourcePayload(BaseModel):
    name: str = Field(..., min_length=1, max_length=100)
    url: str = Field(..., min_length=8, max_length=500)
    region: str = "GLOBAL"
    category: str = "market"
    enabled: bool = True


class AlertPayload(BaseModel):
    symbol: str
    condition: str  # price_above | price_below | pct_above | pct_below
    threshold: float
    note: str = ""


class EventPayload(BaseModel):
    event_date: str
    event_time: str = "21:30"
    region: str = "US"
    title: str
    importance: str = "medium"
    actual: str | None = None
    forecast: str | None = None
    previous: str | None = None
    notes: str | None = None


class SettingsUpdate(BaseModel):
    collector_enabled: bool | None = None
    collector_interval_sec: int | None = None
    color_scheme: str | None = None
    finnhub_api_key: str | None = None


class RssTestPayload(BaseModel):
    url: str


class PortfolioPayload(BaseModel):
    symbol: str
    name_zh: str = ""
    shares: float = Field(..., gt=0)
    avg_cost: float = Field(..., gt=0)
    notes: str = ""


class KeywordPayload(BaseModel):
    keyword: str = Field(..., min_length=1, max_length=40)
    category: str = "题材"


class ClipUrlPayload(BaseModel):
    url: str = Field(..., min_length=8, max_length=800)
    save_to_archive: bool = True


# ─── Helpers ─────────────────────────────────────────────────────────────────

def _fetch_quotes(conn, only_indices: bool = False, region: str | None = None, asset_type: str | None = None) -> list[dict[str, Any]]:
    sql = """
        SELECT s.*, q.price, q.prev_close, q.open_price, q.high, q.low,
               q.change, q.change_pct, q.volume, q.week52_high, q.week52_low,
               q.source AS data_source, q.updated_at,
               qe.turnover_rate, qe.amount_yi, qe.total_cap_yi, qe.float_cap_yi,
               qe.pe_ttm, qe.pb
        FROM symbols s
        LEFT JOIN quotes q ON s.symbol = q.symbol
        LEFT JOIN quote_extras qe ON s.symbol = qe.symbol
        WHERE s.is_watchlist = 1
    """
    params: list[Any] = []
    if only_indices:
        sql += " AND s.is_index = 1"
    if region and region != "ALL":
        sql += " AND s.region = ?"
        params.append(region)
    if asset_type and asset_type != "ALL":
        sql += " AND s.asset_type = ?"
        params.append(asset_type)
    sql += " ORDER BY s.sort_order ASC, s.symbol ASC"

    rows = conn.execute(sql, params).fetchall()
    if not rows:
        return []

    # SINGLE batch query for all sparklines (fixes 38x N+1 Turso HTTP roundtrips -> 25x faster!)
    sp_rows = conn.execute(
        "SELECT symbol, close FROM ohlcv WHERE date >= date('now', '-50 days') ORDER BY symbol ASC, date ASC"
    ).fetchall()
    sp_map: dict[str, list[float]] = {}
    for sr in sp_rows:
        sp_map.setdefault(sr["symbol"], []).append(float(sr["close"]))

    out: list[dict[str, Any]] = []
    for r in rows:
        item = dict(r)
        pts = sp_map.get(item["symbol"], [])
        item["sparkline"] = pts[-25:]
        out.append(item)
    return out


def _compute_sentiment_index(conn, quotes: list[dict[str, Any]]) -> dict[str, Any]:
    # Combine breadth, news sentiment, and VIX into 0..100 institutional mood gauge
    equities = [q for q in quotes if q["asset_type"] in ("index", "equity") and q["symbol"] != "^VIX" and q.get("change_pct") is not None]
    adv = sum(1 for q in equities if (q["change_pct"] or 0) > 0)
    dec = sum(1 for q in equities if (q["change_pct"] or 0) < 0)
    breadth_score = (adv / max(1, adv + dec)) * 100.0

    vix_row = next((q for q in quotes if q["symbol"] == "^VIX"), None)
    vix_val = float(vix_row["price"]) if vix_row and vix_row.get("price") else 16.0
    # Lower VIX -> greedier
    vix_score = max(5.0, min(95.0, 100.0 - (vix_val - 10.0) * 3.4))

    news_rows = conn.execute("SELECT sentiment_score FROM news ORDER BY published_at DESC LIMIT 40").fetchall()
    if news_rows:
        avg_sent = sum(float(r["sentiment_score"]) for r in news_rows) / len(news_rows)
        news_score = (avg_sent + 1.0) * 50.0
    else:
        news_score = 50.0

    composite = round(0.42 * breadth_score + 0.30 * vix_score + 0.28 * news_score)
    composite = max(0, min(100, composite))
    if composite >= 75:
        label = "极度贪婪"
    elif composite >= 56:
        label = "偏乐观"
    elif composite >= 44:
        label = "中性平衡"
    elif composite >= 25:
        label = "偏谨慎"
    else:
        label = "极度恐慌"

    return {
        "score": composite,
        "label": label,
        "advancers": adv,
        "decliners": dec,
        "flat": max(0, len(equities) - adv - dec),
        "vix": round(vix_val, 2),
        "news_score": round(news_score, 1),
        "breadth_score": round(breadth_score, 1),
    }


def _news_row_to_dict(row) -> dict[str, Any]:
    d = dict(row)
    d["tickers"] = parse_json_list(d.get("tickers"))
    d["tags"] = parse_json_list(d.get("tags"))
    d["is_bookmarked"] = bool(d.get("is_bookmarked"))
    d["is_live"] = bool(d.get("is_live"))
    return d


def _archive_row_to_dict(row) -> dict[str, Any]:
    d = dict(row)
    d["tickers"] = parse_json_list(d.get("tickers"))
    d["tags"] = parse_json_list(d.get("tags"))
    return d


# ─── Core Endpoints ──────────────────────────────────────────────────────────

@app.get("/api/health")
def health():
    return {
        "ok": True,
        "service": "Meridian Terminal",
        "db_backend": "turso" if is_turso_mode() else "sqlite",
        "serverless": IS_SERVERLESS,
        "time": datetime.now(timezone.utc).isoformat(),
    }


@app.get("/api/stream")
async def sse_stream():
    if IS_SERVERLESS:
        async def noop_gen():
            yield f"data: {json.dumps({'type': 'serverless'})}\n\n"
        return StreamingResponse(noop_gen(), media_type="text/event-stream", headers={"Cache-Control": "no-cache"})

    queue = hub.subscribe()

    async def event_gen():
        try:
            yield f"data: {json.dumps({'type': 'connected'})}\n\n"
            while True:
                try:
                    msg = await asyncio.wait_for(queue.get(), timeout=20.0)
                    yield f"data: {msg}\n\n"
                except asyncio.TimeoutError:
                    yield ": keepalive\n\n"
        except asyncio.CancelledError:
            pass
        finally:
            hub.unsubscribe(queue)

    return StreamingResponse(
        event_gen(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "Connection": "keep-alive"},
    )


@app.get("/api/live/pulse")
async def live_pulse(with_news: bool = Query(False)):
    """Ultra-fast real-time A-share quote pulse (~250ms Tencent batch) + optional 7x24 flash news."""
    t0 = time.monotonic()
    with db_session() as conn:
        syms = [r["symbol"] for r in conn.execute("SELECT symbol FROM symbols WHERE is_watchlist = 1").fetchall()]

    async with httpx.AsyncClient(follow_redirects=True) as client:
        tc_task = fetch_tencent_quotes(client, syms)
        if with_news:
            em_task = fetch_eastmoney_7x24(client, 12)
            sn_task = fetch_sina_7x24(client, 12)
            tc_map, em_news, sn_news = await asyncio.gather(tc_task, em_task, sn_task)
        else:
            tc_map = await tc_task
            em_news, sn_news = [], []

    now_iso = datetime.now(timezone.utc).isoformat()
    news_inserted = 0

    with db_session() as conn:
        if tc_map:
            q_rows = [
                (
                    sym, tc["price"], tc["prev_close"], tc["open_price"], tc["high"], tc["low"],
                    tc["change"], tc["change_pct"], tc["volume"], tc["high"], tc["low"], "tencent", now_iso,
                )
                for sym, tc in tc_map.items()
            ]
            # Fast upsert preserving existing 52w high/low when already stored
            conn.executemany(
                """
                INSERT INTO quotes (symbol, price, prev_close, open_price, high, low, change, change_pct, volume, week52_high, week52_low, source, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(symbol) DO UPDATE SET
                  price=excluded.price, prev_close=excluded.prev_close, open_price=excluded.open_price,
                  high=excluded.high, low=excluded.low, change=excluded.change, change_pct=excluded.change_pct,
                  volume=excluded.volume, source='tencent', updated_at=excluded.updated_at
                """,
                q_rows,
            )
            extra_rows = [
                (sym, tc["turnover_rate"], tc["amount_yi"], tc["total_cap_yi"], tc["float_cap_yi"], tc["pe_ttm"], tc["pb"], now_iso)
                for sym, tc in tc_map.items()
            ]
            conn.executemany(
                """
                INSERT OR REPLACE INTO quote_extras (symbol, turnover_rate, amount_yi, total_cap_yi, float_cap_yi, pe_ttm, pb, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                extra_rows,
            )
            set_setting(conn, "last_sync_at", now_iso)

        if em_news or sn_news:
            n_rows = []
            for item in (em_news + sn_news):
                uid = hashlib.sha256(f"{item['url']}|{item['title']}".encode()).hexdigest()[:24]
                analysis = analyze_news_item(item["title"], item["summary"])
                n_rows.append((
                    uid, item["title"], None, item["summary"], item["url"],
                    item["source"], item["region"], analysis["category"],
                    analysis["sentiment_label"], analysis["sentiment_score"],
                    json.dumps(analysis["tickers"], ensure_ascii=False),
                    json.dumps(analysis["tags"], ensure_ascii=False),
                    item["published_at"], now_iso,
                ))
            cur = conn.executemany(
                """
                INSERT OR IGNORE INTO news
                (uid, title, title_zh, summary, url, source, region, category,
                 sentiment_label, sentiment_score, tickers, tags, published_at, fetched_at, is_bookmarked, is_live)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1)
                """,
                n_rows,
            )
            news_inserted = max(0, cur.rowcount)

    _cache_clear()
    return {
        "ok": True,
        "updated_quotes": len(tc_map),
        "news_inserted": news_inserted,
        "duration_ms": int((time.monotonic() - t0) * 1000),
        "ts": now_iso,
        "quotes": tc_map,
    }


@app.get("/api/overview")
def get_overview():
    cached = _cache_get("overview", 8.0)
    if cached is not None:
        return cached
    with db_session() as conn:
        quotes = _fetch_quotes(conn)
        indices = [q for q in quotes if q["is_index"] == 1 and q["symbol"] != "^VIX"]
        benchmarks = [q for q in quotes if q["asset_type"] in ("commodity", "fx", "crypto") or q["symbol"] == "^VIX"]
        equities = [q for q in quotes if q["asset_type"] == "equity"]

        sorted_eq = sorted(equities, key=lambda x: float(x.get("change_pct") or 0), reverse=True)
        top_gainers = sorted_eq[:5]
        top_losers = list(reversed(sorted_eq[-5:]))

        # Sector aggregation
        sector_map: dict[str, dict[str, Any]] = {}
        for q in equities:
            sec = q["sector"]
            if sec not in sector_map:
                sector_map[sec] = {"sector": sec, "weight": 0.0, "weighted_chg": 0.0, "count": 0, "leaders": []}
            w = max(50.0, float(q.get("market_cap_b") or 100.0))
            chg = float(q.get("change_pct") or 0.0)
            sector_map[sec]["weight"] += w
            sector_map[sec]["weighted_chg"] += w * chg
            sector_map[sec]["count"] += 1
            sector_map[sec]["leaders"].append({
                "symbol": q["symbol"],
                "name_zh": q["name_zh"],
                "price": q.get("price"),
                "change_pct": chg,
                "market_cap_b": q.get("market_cap_b") or 100.0,
            })

        sectors = []
        for s in sector_map.values():
            avg_chg = round(s["weighted_chg"] / s["weight"], 2) if s["weight"] > 0 else 0.0
            s["leaders"].sort(key=lambda x: x["market_cap_b"], reverse=True)
            sectors.append({
                "sector": s["sector"],
                "change_pct": avg_chg,
                "market_cap_b": round(s["weight"], 1),
                "count": s["count"],
                "top_stock": s["leaders"][0]["name_zh"] if s["leaders"] else "",
                "leaders": s["leaders"][:4],
            })
        sectors.sort(key=lambda x: x["market_cap_b"], reverse=True)

        news_rows = conn.execute("SELECT * FROM news ORDER BY published_at DESC LIMIT 8").fetchall()
        archive_count = conn.execute("SELECT COUNT(*) AS c FROM archives").fetchone()["c"]
        news_count = conn.execute("SELECT COUNT(*) AS c FROM news").fetchone()["c"]
        triggered_alerts = conn.execute("SELECT COUNT(*) AS c FROM alerts WHERE enabled = 1 AND triggered_at IS NOT NULL").fetchone()["c"]
        live_quotes = sum(1 for q in quotes if q.get("data_source") not in (None, "seed"))

        mood = _compute_sentiment_index(conn, quotes)

        sent_rows = conn.execute(
            "SELECT sentiment_label, COUNT(*) AS c FROM news GROUP BY sentiment_label"
        ).fetchall()
        sent_dist = {"bullish": 0, "neutral": 0, "bearish": 0}
        for sr in sent_rows:
            if sr["sentiment_label"] in sent_dist:
                sent_dist[sr["sentiment_label"]] = int(sr["c"])

        settings = {
            "color_scheme": get_setting(conn, "color_scheme", "intl"),
            "collector_enabled": get_setting(conn, "collector_enabled", "true") == "true",
            "collector_interval_sec": int(get_setting(conn, "collector_interval_sec", "180") or 180),
            "last_sync_at": get_setting(conn, "last_sync_at", ""),
            "data_mode": "live" if live_quotes > 0 else "seed",
        }

        upcoming_events = [
            dict(r) for r in conn.execute(
                "SELECT * FROM economic_events WHERE event_date >= date('now', '-3 days') ORDER BY event_date ASC LIMIT 5"
            ).fetchall()
        ]

        result_payload = {
            "indices": indices,
            "benchmarks": benchmarks,
            "top_gainers": top_gainers,
            "top_losers": top_losers,
            "sectors": sectors,
            "mood": mood,
            "sentiment_distribution": sent_dist,
            "latest_news": [_news_row_to_dict(r) for r in news_rows],
            "upcoming_events": upcoming_events,
            "stats": {
                "symbols_count": len(quotes),
                "live_quotes_count": live_quotes,
                "news_count": news_count,
                "archive_count": archive_count,
                "triggered_alerts": triggered_alerts,
            },
            "settings": settings,
        }
        _cache_set("overview", result_payload)
        return result_payload


@app.get("/api/quotes")
def get_quotes(region: str = "ALL", asset_type: str = "ALL"):
    ck = f"quotes:{region}:{asset_type}"
    cached = _cache_get(ck, 6.0)
    if cached is not None:
        return cached
    with db_session() as conn:
        res = {"items": _fetch_quotes(conn, region=region, asset_type=asset_type)}
        _cache_set(ck, res)
        return res


@app.post("/api/watchlist")
def add_watchlist_symbol(payload: WatchlistAdd):
    sym = payload.symbol.strip().upper()
    now_iso = datetime.now(timezone.utc).isoformat()
    with db_session() as conn:
        conn.execute(
            """
            INSERT INTO symbols (symbol, name, name_zh, region, asset_type, sector, exchange, currency, is_index, is_watchlist, market_cap_b, sort_order)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?, 99)
            ON CONFLICT(symbol) DO UPDATE SET is_watchlist = 1, name = excluded.name, name_zh = excluded.name_zh, sector = excluded.sector
            """,
            (sym, payload.name, payload.name_zh, payload.region, payload.asset_type, payload.sector, payload.exchange, payload.currency, payload.market_cap_b),
        )
        has_quote = conn.execute("SELECT 1 FROM quotes WHERE symbol = ?", (sym,)).fetchone()
        if not has_quote:
            from .seed import _generate_ohlcv_series, _generate_trading_dates
            dates = _generate_trading_dates(120)
            bars = _generate_ohlcv_series(sym, 100.0, 0.018, 0.08, dates)
            conn.executemany(
                "INSERT OR IGNORE INTO ohlcv (symbol, date, open, high, low, close, volume) VALUES (?, ?, ?, ?, ?, ?, ?)",
                bars,
            )
            last_bar, prev_bar = bars[-1], bars[-2]
            chg = round(last_bar[5] - prev_bar[5], 4)
            chg_pct = round(chg / prev_bar[5] * 100.0, 2) if prev_bar[5] else 0.0
            conn.execute(
                """
                INSERT OR REPLACE INTO quotes
                (symbol, price, prev_close, open_price, high, low, change, change_pct, volume, week52_high, week52_low, source, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'seed', ?)
                """,
                (sym, last_bar[5], prev_bar[5], last_bar[2], last_bar[3], last_bar[4], chg, chg_pct, last_bar[6],
                 max(b[3] for b in bars), min(b[4] for b in bars), now_iso),
            )
    return {"ok": True, "symbol": sym}


@app.delete("/api/watchlist/{symbol}")
def remove_watchlist_symbol(symbol: str):
    with db_session() as conn:
        row = conn.execute("SELECT is_index FROM symbols WHERE symbol = ?", (symbol,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="标的不存在")
        conn.execute("UPDATE symbols SET is_watchlist = 0 WHERE symbol = ?", (symbol,))
    return {"ok": True}


@app.get("/api/chart/{symbol}")
def get_chart(symbol: str, range_key: str = Query("6M", alias="range")):
    limit_map = {"1W": 7, "1M": 23, "3M": 66, "6M": 132, "1Y": 260, "ALL": 1000}
    limit = limit_map.get(range_key.upper(), 132)

    with db_session() as conn:
        sym_row = conn.execute(
            """
            SELECT s.*, q.price, q.prev_close, q.open_price, q.high, q.low,
                   q.change, q.change_pct, q.volume, q.week52_high, q.week52_low,
                   q.source AS data_source, q.updated_at
            FROM symbols s
            LEFT JOIN quotes q ON s.symbol = q.symbol
            WHERE s.symbol = ?
            """,
            (symbol,),
        ).fetchone()
        if not sym_row:
            raise HTTPException(status_code=404, detail=f"未找到标的 {symbol}")

        # Fetch extra warmup bars so MA60 / MACD / RSI are fully computed at visible window start
        all_rows = conn.execute(
            "SELECT date, open, high, low, close, volume FROM ohlcv WHERE symbol = ? ORDER BY date ASC",
            (symbol,),
        ).fetchall()
        raw_bars = [dict(r) for r in all_rows]
        computed = compute_indicators(raw_bars)
        bars = computed["bars"][-limit:] if len(computed["bars"]) > limit else computed["bars"]

        related_news = conn.execute(
            "SELECT * FROM news WHERE tickers LIKE ? ORDER BY published_at DESC LIMIT 6",
            (f'%"{symbol}"%',),
        ).fetchall()

        return {
            "symbol": dict(sym_row),
            "range": range_key.upper(),
            "bars": bars,
            "summary": computed["summary"],
            "related_news": [_news_row_to_dict(n) for n in related_news],
        }


# ─── A-Share Screener, 3D Data, Portfolio & Enhanced Intel ───────────────────

@app.get("/api/screener")
def get_screener(
    sector: str = "ALL",
    rating: str = "ALL",
    min_pe: float | None = None,
    max_pe: float | None = None,
    min_div: float | None = None,
    q: str = "",
):
    with db_session() as conn:
        quotes = _fetch_quotes(conn, asset_type="equity")
        # Fetch recent 80 bars per stock in one fast batch query
        all_bars_rows = conn.execute(
            "SELECT symbol, date, open, high, low, close, volume FROM ohlcv ORDER BY symbol, date ASC"
        ).fetchall()
        bars_by_sym: dict[str, list[dict[str, Any]]] = {}
        for r in all_bars_rows:
            bars_by_sym.setdefault(r["symbol"], []).append(dict(r))

        items = []
        sectors_set = set()
        for item in quotes:
            sectors_set.add(item["sector"])
            if sector != "ALL" and item["sector"] != sector:
                continue
            if q.strip() and q.strip().lower() not in f"{item['symbol']} {item['name_zh']} {item['sector']}".lower():
                continue
            bars = bars_by_sym.get(item["symbol"], [])[-100:]
            summary = compute_indicators(bars)["summary"] if len(bars) >= 20 else None
            pe = item.get("pe_ttm") or item.get("pe_ratio")
            pb = item.get("pb") or item.get("pb_ratio")
            div_y = item.get("dividend_yield") or 0.0
            r_key = summary["rating_key"] if summary else "neutral"
            if rating != "ALL" and r_key != rating:
                continue
            if min_pe is not None and (pe is None or pe < min_pe):
                continue
            if max_pe is not None and (pe is None or pe > max_pe):
                continue
            if min_div is not None and div_y < min_div:
                continue

            ma20_bias = None
            if summary and summary.get("ma20") and item.get("price"):
                ma20_bias = round((float(item["price"]) - float(summary["ma20"])) / float(summary["ma20"]) * 100.0, 2)

            items.append({
                "symbol": item["symbol"],
                "name_zh": item["name_zh"],
                "sector": item["sector"],
                "price": item.get("price"),
                "change_pct": item.get("change_pct"),
                "turnover_rate": item.get("turnover_rate"),
                "amount_yi": item.get("amount_yi"),
                "total_cap_yi": item.get("total_cap_yi") or round((item.get("market_cap_b") or 0) * 7.2, 1),
                "pe_ttm": pe,
                "pb": pb,
                "dividend_yield": item.get("dividend_yield"),
                "rsi14": summary["rsi14"] if summary else None,
                "ma20_bias": ma20_bias,
                "ret_5d": summary["ret_5d"] if summary else None,
                "ret_20d": summary["ret_20d"] if summary else None,
                "score": summary["score"] if summary else 0,
                "rating": summary["rating"] if summary else "中性",
                "rating_key": r_key,
                "annualized_vol": summary["annualized_vol"] if summary else 0.0,
            })

        return {"items": items, "sectors": sorted(sectors_set)}


@app.get("/api/3d")
def get_3d_scene_data():
    """Data payload powering Three.js 3D Market Cityscape, Correlation Constellation, and Risk-Return Space."""
    with db_session() as conn:
        equities = _fetch_quotes(conn, asset_type="equity")
        all_bars_rows = conn.execute(
            "SELECT symbol, date, close FROM ohlcv ORDER BY symbol, date ASC"
        ).fetchall()
        closes_map: dict[str, list[tuple[str, float]]] = {}
        for r in all_bars_rows:
            closes_map.setdefault(r["symbol"], []).append((r["date"], float(r["close"])))

        # Compute 3D metrics & correlation links for top 28 liquid stocks
        meta_map = {q["symbol"]: {"name_zh": q["name_zh"], "region": q["region"], "sector": q["sector"]} for q in equities[:28]}
        trimmed_bars = {s: closes_map.get(s, [])[-80:] for s in meta_map}
        comp = compute_comparison(meta_map, trimmed_bars, benchmark_sym="000001.SS")
        metric_by_sym = {m["symbol"]: m for m in comp["metrics"]}

        nodes = []
        for q in equities:
            m = metric_by_sym.get(q["symbol"])
            cap_yi = float(q.get("total_cap_yi") or ((q.get("market_cap_b") or 100) * 7.2))
            nodes.append({
                "symbol": q["symbol"],
                "name_zh": q["name_zh"],
                "sector": q["sector"],
                "price": q.get("price") or 0,
                "change_pct": q.get("change_pct") or 0,
                "turnover_rate": q.get("turnover_rate") or 0,
                "amount_yi": q.get("amount_yi") or 0,
                "total_cap_yi": round(cap_yi, 1),
                "pe_ttm": q.get("pe_ttm") or q.get("pe_ratio"),
                "ann_return": m["annualized_return"] if m else 0,
                "ann_vol": m["annualized_vol"] if m else 18,
                "sharpe": m["sharpe"] if m else 0,
                "max_drawdown": m["max_drawdown"] if m else 0,
            })

        # Correlation edges > 0.45 for constellation graph
        edges = []
        corr_syms = comp["correlation"]["symbols"]
        corr_mat = comp["correlation"]["matrix"]
        for i in range(len(corr_syms)):
            for j in range(i + 1, len(corr_syms)):
                v = corr_mat[i][j]
                if v is not None and v >= 0.42:
                    edges.append({
                        "source": corr_syms[i]["symbol"],
                        "target": corr_syms[j]["symbol"],
                        "weight": v,
                    })

        return {"nodes": nodes, "edges": edges}


@app.get("/api/portfolio")
def get_portfolio():
    with db_session() as conn:
        rows = conn.execute(
            """
            SELECT p.*, q.price AS current_price, q.change_pct, s.sector, q.source AS data_source
            FROM portfolio_positions p
            LEFT JOIN quotes q ON p.symbol = q.symbol
            LEFT JOIN symbols s ON p.symbol = s.symbol
            ORDER BY p.updated_at DESC
            """
        ).fetchall()
        items = []
        total_cost = 0.0
        total_value = 0.0
        total_daily_pnl = 0.0
        sector_totals: dict[str, float] = {}

        for r in rows:
            d = dict(r)
            shares = float(d["shares"])
            avg_cost = float(d["avg_cost"])
            cur_p = float(d["current_price"] or avg_cost)
            pct = float(d["change_pct"] or 0.0)
            cost_val = shares * avg_cost
            mkt_val = shares * cur_p
            pnl = mkt_val - cost_val
            pnl_pct = (pnl / cost_val * 100.0) if cost_val > 0 else 0.0
            daily_pnl = mkt_val * (pct / 100.0) / (1.0 + pct / 100.0) if pct != -100 else 0.0

            sec = d.get("sector") or "其他"
            sector_totals[sec] = sector_totals.get(sec, 0.0) + mkt_val
            total_cost += cost_val
            total_value += mkt_val
            total_daily_pnl += daily_pnl

            d["market_value"] = round(mkt_val, 2)
            d["cost_value"] = round(cost_val, 2)
            d["pnl"] = round(pnl, 2)
            d["pnl_pct"] = round(pnl_pct, 2)
            d["daily_pnl"] = round(daily_pnl, 2)
            items.append(d)

        total_pnl = total_value - total_cost
        total_pnl_pct = (total_pnl / total_cost * 100.0) if total_cost > 0 else 0.0
        alloc = [
            {"sector": k, "value": round(v, 2), "pct": round(v / total_value * 100.0, 1) if total_value > 0 else 0.0}
            for k, v in sorted(sector_totals.items(), key=lambda x: x[1], reverse=True)
        ]
        return {
            "items": items,
            "summary": {
                "total_cost": round(total_cost, 2),
                "total_value": round(total_value, 2),
                "total_pnl": round(total_pnl, 2),
                "total_pnl_pct": round(total_pnl_pct, 2),
                "total_daily_pnl": round(total_daily_pnl, 2),
                "positions_count": len(items),
            },
            "allocation": alloc,
        }


@app.post("/api/portfolio")
def add_portfolio_position(payload: PortfolioPayload):
    now_iso = datetime.now(timezone.utc).isoformat()
    sym = payload.symbol.strip().upper()
    with db_session() as conn:
        srow = conn.execute("SELECT name_zh FROM symbols WHERE symbol = ?", (sym,)).fetchone()
        name_zh = payload.name_zh.strip() or (srow["name_zh"] if srow else sym)
        cur = conn.execute(
            "INSERT INTO portfolio_positions (symbol, name_zh, shares, avg_cost, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
            (sym, name_zh, payload.shares, payload.avg_cost, payload.notes, now_iso, now_iso),
        )
        return {"ok": True, "id": cur.lastrowid}


@app.delete("/api/portfolio/{pos_id}")
def delete_portfolio_position(pos_id: int):
    with db_session() as conn:
        conn.execute("DELETE FROM portfolio_positions WHERE id = ?", (pos_id,))
    return {"ok": True}


@app.get("/api/keywords")
def list_keywords():
    with db_session() as conn:
        return {"items": [dict(r) for r in conn.execute("SELECT * FROM watch_keywords ORDER BY hit_count DESC, id ASC").fetchall()]}


@app.post("/api/keywords")
def add_keyword(payload: KeywordPayload):
    now_iso = datetime.now(timezone.utc).isoformat()
    with db_session() as conn:
        try:
            cur = conn.execute(
                "INSERT INTO watch_keywords (keyword, category, enabled, hit_count, created_at) VALUES (?, ?, 1, 0, ?)",
                (payload.keyword.strip(), payload.category.strip(), now_iso),
            )
            return {"ok": True, "id": cur.lastrowid}
        except Exception:
            raise HTTPException(status_code=400, detail="关键词已存在")


@app.post("/api/keywords/{kw_id}/toggle")
def toggle_keyword(kw_id: int):
    with db_session() as conn:
        row = conn.execute("SELECT enabled FROM watch_keywords WHERE id = ?", (kw_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="关键词不存在")
        conn.execute("UPDATE watch_keywords SET enabled = ? WHERE id = ?", (0 if row["enabled"] else 1, kw_id))
    return {"ok": True}


@app.delete("/api/keywords/{kw_id}")
def delete_keyword(kw_id: int):
    with db_session() as conn:
        conn.execute("DELETE FROM watch_keywords WHERE id = ?", (kw_id,))
    return {"ok": True}


@app.post("/api/intel/clip-url")
async def clip_url(payload: ClipUrlPayload):
    try:
        scraped = await scrape_url_content(payload.url.strip())
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    if payload.save_to_archive:
        now_iso = datetime.now(timezone.utc).isoformat()
        with db_session() as conn:
            cur = conn.execute(
                """
                INSERT INTO archives
                (title, category, tickers, tags, conviction, stance, target_price, entry_price,
                 summary, content, source_url, news_id, created_at, updated_at)
                VALUES (?, 'news_clip', ?, ?, 'medium', ?, NULL, NULL, ?, ?, ?, NULL, ?, ?)
                """,
                (
                    scraped["title"],
                    json.dumps(scraped["tickers"], ensure_ascii=False),
                    json.dumps(scraped["tags"], ensure_ascii=False),
                    scraped["sentiment_label"],
                    scraped["summary"],
                    f"> 原文链接：[{scraped['url']}]({scraped['url']})\n\n{scraped['content']}",
                    scraped["url"],
                    now_iso,
                    now_iso,
                ),
            )
            scraped["archive_id"] = cur.lastrowid
    return {"ok": True, **scraped}


@app.post("/api/system/reset-universe")
async def reset_to_ashare_universe():
    """Rebuild symbols/quotes/rss_sources cleanly to the focused A-share universe (preserves archives & portfolio)."""
    with db_session() as conn:
        conn.execute("DELETE FROM quote_extras")
        conn.execute("DELETE FROM ohlcv")
        conn.execute("DELETE FROM quotes")
        conn.execute("DELETE FROM symbols")
        conn.execute("DELETE FROM rss_sources")
        conn.execute("DELETE FROM macro_series")
        set_setting(conn, "color_scheme", "cn")
    seed_database_if_empty()
    q_res = await sync_market_quotes(include_klines=True)
    n_res = await sync_rss_news()
    return {"ok": True, "quotes": q_res, "news": n_res}


# ─── Multi-Asset Comparison & Daily Briefing ─────────────────────────────────

@app.get("/api/compare")
def compare_assets(
    symbols: str = Query("^GSPC,^IXIC,000001.SS,^HSI,GC=F,NVDA"),
    range_key: str = Query("6M", alias="range"),
):
    limit_map = {"1M": 23, "3M": 66, "6M": 132, "1Y": 260, "ALL": 1000}
    limit = limit_map.get(range_key.upper(), 132)
    requested = [s.strip().upper() for s in symbols.split(",") if s.strip()][:8]
    if not requested:
        raise HTTPException(status_code=400, detail="请至少选择一个标的")

    with db_session() as conn:
        symbols_meta: dict[str, dict[str, Any]] = {}
        bars_by_sym: dict[str, list[tuple[str, float]]] = {}

        for sym in requested:
            row = conn.execute("SELECT symbol, name_zh, region, sector FROM symbols WHERE symbol = ?", (sym,)).fetchone()
            if not row:
                continue
            symbols_meta[sym] = dict(row)
            rows = conn.execute(
                "SELECT date, close FROM ohlcv WHERE symbol = ? ORDER BY date DESC LIMIT ?",
                (sym, limit),
            ).fetchall()
            bars_by_sym[sym] = [(r["date"], float(r["close"])) for r in reversed(rows)]

        res = compute_comparison(symbols_meta, bars_by_sym, benchmark_sym="^GSPC")
        res["range"] = range_key.upper()
        return res


@app.post("/api/briefing/generate")
def generate_daily_briefing():
    now_dt = datetime.now(timezone.utc)
    today_str = now_dt.strftime("%Y-%m-%d")
    now_iso = now_dt.isoformat()

    with db_session() as conn:
        quotes = _fetch_quotes(conn)
        indices = [q for q in quotes if q["is_index"] == 1 and q["symbol"] != "^VIX"]
        equities = [q for q in quotes if q["asset_type"] == "equity"]
        benchmarks = [q for q in quotes if q["asset_type"] in ("commodity", "fx", "crypto") or q["symbol"] == "^VIX"]
        mood = _compute_sentiment_index(conn, quotes)

        sorted_eq = sorted(equities, key=lambda x: float(x.get("change_pct") or 0), reverse=True)
        gainers = sorted_eq[:4]
        losers = list(reversed(sorted_eq[-4:]))

        bullish_news = conn.execute(
            "SELECT title, source, sentiment_score FROM news WHERE sentiment_label = 'bullish' ORDER BY published_at DESC LIMIT 4"
        ).fetchall()
        bearish_news = conn.execute(
            "SELECT title, source, sentiment_score FROM news WHERE sentiment_label = 'bearish' ORDER BY published_at DESC LIMIT 4"
        ).fetchall()
        events = conn.execute(
            "SELECT event_date, region, title, importance FROM economic_events WHERE event_date >= date('now') ORDER BY event_date ASC LIMIT 4"
        ).fetchall()

        idx_rows = "\n".join(
            f"| {i['name_zh']} (`{i['symbol']}`) | {i.get('price') or 0:,.2f} | {(i.get('change_pct') or 0):+.2f}% | {i.get('data_source','seed')} |"
            for i in indices[:8]
        )
        bm_rows = "\n".join(
            f"- **{b['name_zh']}** (`{b['symbol']}`): `{b.get('price') or 0:,.2f}` ({(b.get('change_pct') or 0):+.2f}%)"
            for b in benchmarks
        )
        g_line = "、".join(f"`{g['name_zh']}` ({(g.get('change_pct') or 0):+.2f}%)" for g in gainers)
        l_line = "、".join(f"`{l['name_zh']}` ({(l.get('change_pct') or 0):+.2f}%)" for l in losers)
        bn_lines = "\n".join(f"- {r['title']} *({r['source']}, {r['sentiment_score']:+.2f})*" for r in bullish_news) or "- 暂无"
        rn_lines = "\n".join(f"- {r['title']} *({r['source']}, {r['sentiment_score']:+.2f})*" for r in bearish_news) or "- 暂无"
        ev_lines = "\n".join(f"- **{e['event_date']}** [{e['region']}] {e['title']}" for e in events) or "- 近期暂无高关注事件"

        content = f"""## 全球市场快照（{today_str}）

> 情绪指数：**{mood['score']} / 100（{mood['label']}）** · 上涨 {mood['advancers']} / 下跌 {mood['decliners']} / VIX `{mood['vix']}`

| 指数 | 最新点位 | 当日涨跌 | 数据源 |
| --- | --- | --- | --- |
{idx_rows}

## 跨资产风向标
{bm_rows}

## 强弱分化
- **领涨焦点**：{g_line}
- **领跌焦点**：{l_line}

## 实时资讯情绪脉络
### 偏多催化
{bn_lines}

### 偏空风险
{rn_lines}

## 即将来临的宏观节点
{ev_lines}
"""
        title = f"{today_str} 全球市场每日复盘简报（情绪 {mood['score']} · {mood['label']}）"
        summary = f"上涨 {mood['advancers']} / 下跌 {mood['decliners']}，VIX {mood['vix']}；领涨：{gainers[0]['name_zh'] if gainers else '—'}，领跌：{losers[0]['name_zh'] if losers else '—'}。"
        stance = "bullish" if mood["score"] >= 56 else ("bearish" if mood["score"] <= 44 else "neutral")

        cur = conn.execute(
            """
            INSERT INTO archives
            (title, category, tickers, tags, conviction, stance, target_price, entry_price,
             summary, content, source_url, news_id, created_at, updated_at)
            VALUES (?, 'memo', ?, ?, 'medium', ?, NULL, NULL, ?, ?, NULL, NULL, ?, ?)
            """,
            (
                title,
                json.dumps(["^GSPC", "^IXIC", "000001.SS", "GC=F"], ensure_ascii=False),
                json.dumps(["每日简报", "市场复盘", today_str[:7]], ensure_ascii=False),
                stance,
                summary,
                content,
                now_iso,
                now_iso,
            ),
        )
        row = conn.execute("SELECT * FROM archives WHERE id = ?", (cur.lastrowid,)).fetchone()
        return _archive_row_to_dict(row)


@app.get("/api/news/topics")
def get_news_topics():
    with db_session() as conn:
        rows = conn.execute("SELECT tags, source FROM news ORDER BY published_at DESC LIMIT 200").fetchall()
        tag_counts: dict[str, int] = {}
        src_counts: dict[str, int] = {}
        for r in rows:
            src_counts[r["source"]] = src_counts.get(r["source"], 0) + 1
            for tg in parse_json_list(r["tags"]):
                tag_counts[tg] = tag_counts.get(tg, 0) + 1
        top_tags = [{"tag": k, "count": v} for k, v in sorted(tag_counts.items(), key=lambda x: x[1], reverse=True)[:10]]
        top_sources = [{"source": k, "count": v} for k, v in sorted(src_counts.items(), key=lambda x: x[1], reverse=True)[:10]]
        return {"tags": top_tags, "sources": top_sources}


# ─── News Endpoints ──────────────────────────────────────────────────────────

@app.get("/api/news")
def list_news(
    q: str = "",
    sentiment: str = "ALL",
    category: str = "ALL",
    region: str = "ALL",
    bookmarked: bool = False,
    limit: int = Query(80, ge=1, le=200),
):
    sql = "SELECT * FROM news WHERE 1=1"
    params: list[Any] = []
    if q.strip():
        like = f"%{q.strip()}%"
        sql += " AND (title LIKE ? OR summary LIKE ? OR source LIKE ? OR tickers LIKE ?)"
        params.extend([like, like, like, like])
    if sentiment != "ALL":
        sql += " AND sentiment_label = ?"
        params.append(sentiment)
    if category != "ALL":
        sql += " AND category = ?"
        params.append(category)
    if region != "ALL":
        sql += " AND region = ?"
        params.append(region)
    if bookmarked:
        sql += " AND is_bookmarked = 1"
    sql += " ORDER BY published_at DESC LIMIT ?"
    params.append(limit)

    with db_session() as conn:
        rows = conn.execute(sql, params).fetchall()
        stats_rows = conn.execute("SELECT sentiment_label, COUNT(*) AS c FROM news GROUP BY sentiment_label").fetchall()
        stats = {"total": 0, "bullish": 0, "neutral": 0, "bearish": 0}
        for sr in stats_rows:
            c = int(sr["c"])
            stats["total"] += c
            if sr["sentiment_label"] in stats:
                stats[sr["sentiment_label"]] = c

        return {"items": [_news_row_to_dict(r) for r in rows], "stats": stats}


@app.post("/api/news/{news_id}/bookmark")
def toggle_news_bookmark(news_id: int):
    with db_session() as conn:
        row = conn.execute("SELECT is_bookmarked FROM news WHERE id = ?", (news_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="新闻不存在")
        new_val = 0 if row["is_bookmarked"] else 1
        conn.execute("UPDATE news SET is_bookmarked = ? WHERE id = ?", (new_val, news_id))
    return {"ok": True, "is_bookmarked": bool(new_val)}


@app.post("/api/news/{news_id}/archive")
def clip_news_to_archive(news_id: int):
    now_iso = datetime.now(timezone.utc).isoformat()
    with db_session() as conn:
        row = conn.execute("SELECT * FROM news WHERE id = ?", (news_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="新闻不存在")
        conn.execute("UPDATE news SET is_bookmarked = 1 WHERE id = ?", (news_id,))
        existing = conn.execute("SELECT id FROM archives WHERE news_id = ?", (news_id,)).fetchone()
        if existing:
            return {"ok": True, "archive_id": existing["id"], "already_exists": True}
        content = f"> 来源：**{row['source']}** | 发布时间：{row['published_at'][:16].replace('T', ' ')}\n\n{row['summary']}\n\n[查看原文链接]({row['url']})"
        cur = conn.execute(
            """
            INSERT INTO archives
            (title, category, tickers, tags, conviction, stance, target_price, entry_price,
             summary, content, source_url, news_id, created_at, updated_at)
            VALUES (?, 'news_clip', ?, ?, 'medium', ?, NULL, NULL, ?, ?, ?, ?, ?, ?)
            """,
            (
                row["title"], row["tickers"], row["tags"], row["sentiment_label"],
                row["summary"][:200], content, row["url"], news_id, now_iso, now_iso,
            ),
        )
        return {"ok": True, "archive_id": cur.lastrowid, "already_exists": False}


# ─── Archive Endpoints ───────────────────────────────────────────────────────

@app.get("/api/archives")
def list_archives(q: str = "", category: str = "ALL", stance: str = "ALL"):
    sql = "SELECT * FROM archives WHERE 1=1"
    params: list[Any] = []
    if q.strip():
        like = f"%{q.strip()}%"
        sql += " AND (title LIKE ? OR summary LIKE ? OR content LIKE ? OR tickers LIKE ? OR tags LIKE ?)"
        params.extend([like, like, like, like, like])
    if category != "ALL":
        sql += " AND category = ?"
        params.append(category)
    if stance != "ALL":
        sql += " AND stance = ?"
        params.append(stance)
    sql += " ORDER BY updated_at DESC"

    with db_session() as conn:
        rows = conn.execute(sql, params).fetchall()
        # Enrich with current prices for primary ticker if available
        items = []
        for r in rows:
            d = _archive_row_to_dict(r)
            if d["tickers"]:
                qr = conn.execute("SELECT price, change_pct, currency FROM quotes q JOIN symbols s ON q.symbol = s.symbol WHERE q.symbol = ?", (d["tickers"][0],)).fetchone()
                if qr:
                    d["primary_quote"] = dict(qr)
            items.append(d)
        return {"items": items}


@app.post("/api/archives")
def create_archive(payload: ArchivePayload):
    now_iso = datetime.now(timezone.utc).isoformat()
    with db_session() as conn:
        cur = conn.execute(
            """
            INSERT INTO archives
            (title, category, tickers, tags, conviction, stance, target_price, entry_price,
             summary, content, source_url, news_id, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                payload.title, payload.category,
                json.dumps(payload.tickers, ensure_ascii=False),
                json.dumps(payload.tags, ensure_ascii=False),
                payload.conviction, payload.stance,
                payload.target_price, payload.entry_price,
                payload.summary, payload.content, payload.source_url, payload.news_id,
                now_iso, now_iso,
            ),
        )
        row = conn.execute("SELECT * FROM archives WHERE id = ?", (cur.lastrowid,)).fetchone()
        return _archive_row_to_dict(row)


@app.put("/api/archives/{archive_id}")
def update_archive(archive_id: int, payload: ArchivePayload):
    now_iso = datetime.now(timezone.utc).isoformat()
    with db_session() as conn:
        existing = conn.execute("SELECT id FROM archives WHERE id = ?", (archive_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="档案不存在")
        conn.execute(
            """
            UPDATE archives SET
              title = ?, category = ?, tickers = ?, tags = ?, conviction = ?, stance = ?,
              target_price = ?, entry_price = ?, summary = ?, content = ?, source_url = ?, updated_at = ?
            WHERE id = ?
            """,
            (
                payload.title, payload.category,
                json.dumps(payload.tickers, ensure_ascii=False),
                json.dumps(payload.tags, ensure_ascii=False),
                payload.conviction, payload.stance,
                payload.target_price, payload.entry_price,
                payload.summary, payload.content, payload.source_url, now_iso,
                archive_id,
            ),
        )
        row = conn.execute("SELECT * FROM archives WHERE id = ?", (archive_id,)).fetchone()
        return _archive_row_to_dict(row)


@app.delete("/api/archives/{archive_id}")
def delete_archive(archive_id: int):
    with db_session() as conn:
        conn.execute("DELETE FROM archives WHERE id = ?", (archive_id,))
    return {"ok": True}


# ─── Macro & Events & Alerts ─────────────────────────────────────────────────

@app.get("/api/macro")
def get_macro():
    with db_session() as conn:
        rows = conn.execute("SELECT * FROM macro_series ORDER BY series_key, date ASC").fetchall()
        grouped: dict[str, dict[str, Any]] = {}
        for r in rows:
            k = r["series_key"]
            if k not in grouped:
                grouped[k] = {
                    "key": k,
                    "label": r["label"],
                    "unit": r["unit"],
                    "region": r["region"],
                    "points": [],
                }
            grouped[k]["points"].append({"date": r["date"][:7], "value": r["value"]})

        series = []
        for s in grouped.values():
            pts = s["points"]
            latest = pts[-1]["value"] if pts else 0
            prev = pts[-2]["value"] if len(pts) > 1 else latest
            s["latest"] = latest
            s["prev"] = prev
            s["delta"] = round(latest - prev, 2)
            series.append(s)

        events = [
            dict(r) for r in conn.execute("SELECT * FROM economic_events ORDER BY event_date ASC, event_time ASC").fetchall()
        ]
        return {"series": series, "events": events}


@app.post("/api/events")
def add_event(payload: EventPayload):
    with db_session() as conn:
        cur = conn.execute(
            """
            INSERT INTO economic_events (event_date, event_time, region, title, importance, actual, forecast, previous, notes)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (payload.event_date, payload.event_time, payload.region, payload.title, payload.importance, payload.actual, payload.forecast, payload.previous, payload.notes),
        )
        return {"ok": True, "id": cur.lastrowid}


@app.delete("/api/events/{event_id}")
def delete_event(event_id: int):
    with db_session() as conn:
        conn.execute("DELETE FROM economic_events WHERE id = ?", (event_id,))
    return {"ok": True}


@app.get("/api/alerts")
def list_alerts():
    with db_session() as conn:
        alerts = [
            dict(r) for r in conn.execute(
                """
                SELECT a.*, s.name_zh, q.price AS current_price, q.change_pct AS current_change_pct
                FROM alerts a
                LEFT JOIN symbols s ON a.symbol = s.symbol
                LEFT JOIN quotes q ON a.symbol = q.symbol
                ORDER BY a.created_at DESC
                """
            ).fetchall()
        ]
        logs = [dict(r) for r in conn.execute("SELECT * FROM alert_logs ORDER BY created_at DESC LIMIT 40").fetchall()]
        return {"alerts": alerts, "logs": logs}


@app.post("/api/alerts")
def create_alert(payload: AlertPayload):
    now_iso = datetime.now(timezone.utc).isoformat()
    with db_session() as conn:
        cur = conn.execute(
            "INSERT INTO alerts (symbol, condition, threshold, note, enabled, created_at) VALUES (?, ?, ?, ?, 1, ?)",
            (payload.symbol.upper(), payload.condition, payload.threshold, payload.note, now_iso),
        )
        return {"ok": True, "id": cur.lastrowid}


@app.post("/api/alerts/{alert_id}/reset")
def reset_alert(alert_id: int):
    with db_session() as conn:
        conn.execute("UPDATE alerts SET triggered_at = NULL, enabled = 1 WHERE id = ?", (alert_id,))
    return {"ok": True}


@app.post("/api/alerts/{alert_id}/toggle")
def toggle_alert(alert_id: int):
    with db_session() as conn:
        row = conn.execute("SELECT enabled FROM alerts WHERE id = ?", (alert_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="预警不存在")
        conn.execute("UPDATE alerts SET enabled = ? WHERE id = ?", (0 if row["enabled"] else 1, alert_id))
    return {"ok": True}


@app.delete("/api/alerts/{alert_id}")
def delete_alert(alert_id: int):
    with db_session() as conn:
        conn.execute("DELETE FROM alerts WHERE id = ?", (alert_id,))
    return {"ok": True}


# ─── Collector & Settings & Sources ──────────────────────────────────────────

@app.get("/api/settings")
def get_settings_view():
    with db_session() as conn:
        rss = [dict(r) for r in conn.execute("SELECT * FROM rss_sources ORDER BY id ASC").fetchall()]
        logs = [dict(r) for r in conn.execute("SELECT * FROM collector_logs ORDER BY id DESC LIMIT 40").fetchall()]
        db_size_kb = 0.0 if is_turso_mode() else (round(DB_PATH.stat().st_size / 1024, 1) if DB_PATH.exists() else 0.0)
        counts = {
            "symbols": conn.execute("SELECT COUNT(*) AS c FROM symbols").fetchone()["c"],
            "ohlcv_bars": conn.execute("SELECT COUNT(*) AS c FROM ohlcv").fetchone()["c"],
            "news": conn.execute("SELECT COUNT(*) AS c FROM news").fetchone()["c"],
            "archives": conn.execute("SELECT COUNT(*) AS c FROM archives").fetchone()["c"],
            "alerts": conn.execute("SELECT COUNT(*) AS c FROM alerts").fetchone()["c"],
            "db_size_kb": db_size_kb,
        }
        source_rows = conn.execute("SELECT source, COUNT(*) AS c FROM quotes GROUP BY source").fetchall()
        source_counts = {r["source"]: int(r["c"]) for r in source_rows}
        fh_key = get_setting(conn, "finnhub_api_key", "")
        masked_fh = f"{fh_key[:4]}...{fh_key[-3:]}" if len(fh_key) > 8 else ("已配置" if fh_key else "")
        return {
            "settings": {
                "collector_enabled": get_setting(conn, "collector_enabled", "true") == "true",
                "collector_interval_sec": int(get_setting(conn, "collector_interval_sec", "180") or 180),
                "color_scheme": get_setting(conn, "color_scheme", "intl"),
                "last_sync_at": get_setting(conn, "last_sync_at", ""),
                "data_mode": get_setting(conn, "data_mode", "seed"),
                "is_syncing": collector.is_syncing,
                "has_finnhub_key": bool(fh_key),
                "finnhub_key_masked": masked_fh,
            },
            "source_counts": source_counts,
            "rss_sources": rss,
            "logs": logs,
            "db_stats": counts,
        }


@app.put("/api/settings")
def update_settings(payload: SettingsUpdate):
    with db_session() as conn:
        if payload.collector_enabled is not None:
            set_setting(conn, "collector_enabled", "true" if payload.collector_enabled else "false")
        if payload.collector_interval_sec is not None:
            val = max(60, min(3600, payload.collector_interval_sec))
            set_setting(conn, "collector_interval_sec", str(val))
        if payload.color_scheme in ("intl", "cn"):
            set_setting(conn, "color_scheme", payload.color_scheme)
        if payload.finnhub_api_key is not None:
            set_setting(conn, "finnhub_api_key", payload.finnhub_api_key.strip())
    return {"ok": True}


@app.post("/api/collector/sync")
async def trigger_sync(target: str = Query("all"), authorization: str | None = Header(default=None)):
    cron_secret = os.getenv("CRON_SECRET", "").strip()
    if cron_secret and authorization != f"Bearer {cron_secret}":
        # Allow local non-serverless UI calls; require Bearer token on serverless only when CRON_SECRET is configured
        if IS_SERVERLESS:
            raise HTTPException(status_code=401, detail="Unauthorized sync request")
    if collector.is_syncing:
        return {"ok": False, "message": "采集任务正在运行中，请稍候..."}
    collector.is_syncing = True
    try:
        res: dict[str, Any] = {"ok": True}
        if target in ("all", "quotes"):
            res["quotes"] = await sync_market_quotes()
        if target in ("all", "news"):
            res["news"] = await sync_rss_news()
        return res
    finally:
        collector.is_syncing = False


@app.post("/api/rss")
def add_rss_source(payload: RssSourcePayload):
    with db_session() as conn:
        try:
            cur = conn.execute(
                "INSERT INTO rss_sources (name, url, region, category, enabled) VALUES (?, ?, ?, ?, ?)",
                (payload.name, payload.url.strip(), payload.region, payload.category, 1 if payload.enabled else 0),
            )
            return {"ok": True, "id": cur.lastrowid}
        except Exception:
            raise HTTPException(status_code=400, detail="该 RSS 地址已存在")


@app.post("/api/rss/{source_id}/toggle")
def toggle_rss_source(source_id: int):
    with db_session() as conn:
        row = conn.execute("SELECT enabled FROM rss_sources WHERE id = ?", (source_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="RSS 源不存在")
        conn.execute("UPDATE rss_sources SET enabled = ? WHERE id = ?", (0 if row["enabled"] else 1, source_id))
    return {"ok": True}


@app.delete("/api/rss/{source_id}")
def delete_rss_source(source_id: int):
    with db_session() as conn:
        conn.execute("DELETE FROM rss_sources WHERE id = ?", (source_id,))
    return {"ok": True}


@app.post("/api/rss/test")
async def api_test_rss(payload: RssTestPayload):
    return await test_rss_feed(payload.url.strip())


# ─── Export Endpoints ────────────────────────────────────────────────────────

@app.get("/api/export/{kind}")
def export_data(kind: str):
    with db_session() as conn:
        if kind == "archives-json":
            rows = [_archive_row_to_dict(r) for r in conn.execute("SELECT * FROM archives ORDER BY updated_at DESC").fetchall()]
            return JSONResponse(
                content={"exported_at": datetime.now(timezone.utc).isoformat(), "items": rows},
                headers={"Content-Disposition": 'attachment; filename="meridian-archives.json"'},
            )
        if kind == "news-csv":
            rows = [_news_row_to_dict(r) for r in conn.execute("SELECT * FROM news ORDER BY published_at DESC").fetchall()]
            buf = io.StringIO()
            writer = csv.writer(buf)
            writer.writerow(["published_at", "source", "region", "sentiment_label", "sentiment_score", "tickers", "title", "url"])
            for r in rows:
                writer.writerow([r["published_at"], r["source"], r["region"], r["sentiment_label"], r["sentiment_score"], ",".join(r["tickers"]), r["title"], r["url"]])
            return StreamingResponse(
                iter([buf.getvalue().encode("utf-8-sig")]),
                media_type="text/csv",
                headers={"Content-Disposition": 'attachment; filename="meridian-news.csv"'},
            )
        if kind == "quotes-csv":
            rows = _fetch_quotes(conn)
            buf = io.StringIO()
            writer = csv.writer(buf)
            writer.writerow(["symbol", "name_zh", "region", "sector", "price", "change_pct", "volume", "pe_ratio", "market_cap_b", "data_source", "updated_at"])
            for r in rows:
                writer.writerow([r["symbol"], r["name_zh"], r["region"], r["sector"], r.get("price"), r.get("change_pct"), r.get("volume"), r.get("pe_ratio"), r.get("market_cap_b"), r.get("data_source"), r.get("updated_at")])
            return StreamingResponse(
                iter([buf.getvalue().encode("utf-8-sig")]),
                media_type="text/csv",
                headers={"Content-Disposition": 'attachment; filename="meridian-quotes.csv"'},
            )
    raise HTTPException(status_code=400, detail="不支持的导出类型")


# ─── Static SPA Hosting ──────────────────────────────────────────────────────

FRONTEND_DIST = BASE_DIR / "frontend" / "dist"
if (FRONTEND_DIST / "assets").exists():
    app.mount("/assets", StaticFiles(directory=str(FRONTEND_DIST / "assets")), name="assets")


@app.get("/{full_path:path}")
def serve_spa(full_path: str):
    if full_path.startswith("api/"):
        raise HTTPException(status_code=404, detail="API endpoint not found")
    target = FRONTEND_DIST / full_path
    if full_path and target.exists() and target.is_file():
        return FileResponse(str(target))
    index_file = FRONTEND_DIST / "index.html"
    if index_file.exists():
        return FileResponse(str(index_file))
    return JSONResponse({"message": "Meridian API 运行中。请先构建前端或启动 Vite 开发服务器。"})
