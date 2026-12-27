from __future__ import annotations

import json
import os
import sqlite3
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Iterator, Sequence

import httpx

BASE_DIR = Path(__file__).resolve().parent.parent.parent
DATA_DIR = BASE_DIR / "data"
DB_PATH = DATA_DIR / "meridian.db"


def get_turso_config() -> tuple[str, str] | None:
    url = os.getenv("TURSO_DATABASE_URL", "").strip()
    token = os.getenv("TURSO_AUTH_TOKEN", "").strip()
    if not url:
        return None
    # Normalize libsql:// or wss:// to https:// for Hrana v2 HTTP pipeline API
    if url.startswith("libsql://"):
        url = "https://" + url[len("libsql://") :]
    elif url.startswith("wss://"):
        url = "https://" + url[len("wss://") :]
    elif url.startswith("http://") or url.startswith("https://"):
        pass
    else:
        url = "https://" + url
    return url.rstrip("/"), token


def is_turso_mode() -> bool:
    return get_turso_config() is not None


class TursoRow:
    """Minimal sqlite3.Row-compatible mapping supporting dict(row), row['col'], and row[0]."""

    def __init__(self, columns: list[str], values: list[Any]) -> None:
        self._columns = columns
        self._values = values
        self._map = dict(zip(columns, values))

    def __getitem__(self, key: str | int) -> Any:
        if isinstance(key, int):
            return self._values[key]
        return self._map[key]

    def get(self, key: str, default: Any = None) -> Any:
        return self._map.get(key, default)

    def keys(self) -> list[str]:
        return list(self._columns)

    def values(self) -> list[Any]:
        return list(self._values)

    def items(self):
        return self._map.items()

    def __iter__(self):
        return iter(self._values)

    def __len__(self) -> int:
        return len(self._values)

    def __contains__(self, key: object) -> bool:
        return key in self._map

    def __repr__(self) -> str:
        return f"TursoRow({self._map!r})"


class TursoCursor:
    def __init__(self, rows: list[TursoRow], rowcount: int = 0, lastrowid: int | None = None) -> None:
        self._rows = rows
        self._idx = 0
        self.rowcount = rowcount
        self.lastrowid = lastrowid

    def fetchone(self) -> TursoRow | None:
        if self._idx >= len(self._rows):
            return None
        row = self._rows[self._idx]
        self._idx += 1
        return row

    def fetchall(self) -> list[TursoRow]:
        rest = self._rows[self._idx :]
        self._idx = len(self._rows)
        return rest

    def __iter__(self):
        return iter(self.fetchall())


def _encode_arg(val: Any) -> dict[str, Any]:
    if val is None:
        return {"type": "null"}
    if isinstance(val, bool):
        return {"type": "integer", "value": "1" if val else "0"}
    if isinstance(val, int):
        return {"type": "integer", "value": str(val)}
    if isinstance(val, float):
        return {"type": "float", "value": val}
    if isinstance(val, bytes):
        import base64
        return {"type": "blob", "base64": base64.b64encode(val).decode("ascii")}
    return {"type": "text", "value": str(val)}


def _decode_cell(cell: dict[str, Any]) -> Any:
    t = cell.get("type")
    if t == "null":
        return None
    if t == "integer":
        return int(cell["value"])
    if t == "float":
        return float(cell["value"])
    if t == "text":
        return cell["value"]
    if t == "blob":
        import base64
        return base64.b64decode(cell.get("base64", ""))
    return cell.get("value")


class TursoConnection:
    """Zero-C-dependency SQLite-compatible client backed by Turso Hrana v2 HTTP pipeline API."""

    def __init__(self, base_url: str, auth_token: str) -> None:
        self._endpoint = f"{base_url}/v2/pipeline"
        headers = {"Content-Type": "application/json"}
        if auth_token:
            headers["Authorization"] = f"Bearer {auth_token}"
        self._client = httpx.Client(headers=headers, timeout=30.0)

    def _pipeline(self, stmts: list[tuple[str, Sequence[Any]]]) -> list[TursoCursor]:
        if not stmts:
            return []
        requests: list[dict[str, Any]] = []
        for sql, args in stmts:
            req: dict[str, Any] = {"type": "execute", "stmt": {"sql": sql}}
            if args:
                req["stmt"]["args"] = [_encode_arg(a) for a in args]
            requests.append(req)
        requests.append({"type": "close"})

        resp = self._client.post(self._endpoint, json={"requests": requests})
        if resp.status_code != 200:
            raise RuntimeError(f"Turso HTTP {resp.status_code}: {resp.text[:300]}")
        data = resp.json()
        results = data.get("results") or []
        cursors: list[TursoCursor] = []

        for r in results:
            if r.get("type") == "error":
                err = r.get("error") or {}
                raise RuntimeError(f"Turso SQL error: {err.get('message', err)}")
            response = r.get("response") or {}
            if response.get("type") != "execute":
                continue
            res = response.get("result") or {}
            cols = [c.get("name", f"c{i}") for i, c in enumerate(res.get("cols") or [])]
            raw_rows = res.get("rows") or []
            rows = [TursoRow(cols, [_decode_cell(cell) for cell in raw_r]) for raw_r in raw_rows]
            affected = int(res.get("affected_row_count") or 0)
            lid_raw = res.get("last_insert_rowid")
            lid = int(lid_raw) if lid_raw is not None else None
            cursors.append(TursoCursor(rows, rowcount=affected, lastrowid=lid))
        return cursors

    def execute(self, sql: str, params: Sequence[Any] = ()) -> TursoCursor:
        stripped = sql.strip().upper()
        if stripped.startswith("PRAGMA "):
            return TursoCursor([])
        return self._pipeline([(sql, list(params))])[0]

    def executemany(self, sql: str, seq_of_params: Sequence[Sequence[Any]]) -> TursoCursor:
        items = list(seq_of_params)
        if not items:
            return TursoCursor([])
        total_affected = 0
        last_id: int | None = None
        chunk_size = 500
        for i in range(0, len(items), chunk_size):
            batch = [(sql, list(p)) for p in items[i : i + chunk_size]]
            cursors = self._pipeline(batch)
            for cur in cursors:
                total_affected += cur.rowcount
                if cur.lastrowid is not None:
                    last_id = cur.lastrowid
        return TursoCursor([], rowcount=total_affected, lastrowid=last_id)

    def executescript(self, script: str) -> None:
        stmts: list[tuple[str, Sequence[Any]]] = []
        for raw in script.split(";"):
            stmt = raw.strip()
            if not stmt:
                continue
            if stmt.upper().startswith("PRAGMA "):
                continue
            stmts.append((stmt, ()))
        if stmts:
            self._pipeline(stmts)

    def commit(self) -> None:
        # Each Hrana HTTP pipeline statement auto-commits cleanly.
        pass

    def rollback(self) -> None:
        pass

    def close(self) -> None:
        self._client.close()


def ensure_data_dir() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)


def get_connection() -> sqlite3.Connection | TursoConnection:
    turso = get_turso_config()
    if turso is not None:
        return TursoConnection(turso[0], turso[1])
    ensure_data_dir()
    conn = sqlite3.connect(str(DB_PATH), check_same_thread=False, timeout=15.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA synchronous=NORMAL;")
    conn.execute("PRAGMA foreign_keys=ON;")
    return conn


@contextmanager
def db_session() -> Iterator[sqlite3.Connection | TursoConnection]:
    conn = get_connection()
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db() -> None:
    with db_session() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS symbols (
                symbol TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                name_zh TEXT NOT NULL,
                region TEXT NOT NULL,
                asset_type TEXT NOT NULL,
                sector TEXT NOT NULL,
                exchange TEXT NOT NULL,
                currency TEXT NOT NULL DEFAULT 'USD',
                is_index INTEGER NOT NULL DEFAULT 0,
                is_watchlist INTEGER NOT NULL DEFAULT 1,
                market_cap_b REAL NOT NULL DEFAULT 0,
                pe_ratio REAL,
                pb_ratio REAL,
                dividend_yield REAL,
                sort_order INTEGER NOT NULL DEFAULT 100
            );

            CREATE TABLE IF NOT EXISTS quotes (
                symbol TEXT PRIMARY KEY,
                price REAL NOT NULL,
                prev_close REAL NOT NULL,
                open_price REAL NOT NULL,
                high REAL NOT NULL,
                low REAL NOT NULL,
                change REAL NOT NULL,
                change_pct REAL NOT NULL,
                volume REAL NOT NULL DEFAULT 0,
                week52_high REAL,
                week52_low REAL,
                source TEXT NOT NULL DEFAULT 'seed',
                updated_at TEXT NOT NULL,
                FOREIGN KEY (symbol) REFERENCES symbols(symbol) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS ohlcv (
                symbol TEXT NOT NULL,
                date TEXT NOT NULL,
                open REAL NOT NULL,
                high REAL NOT NULL,
                low REAL NOT NULL,
                close REAL NOT NULL,
                volume REAL NOT NULL DEFAULT 0,
                PRIMARY KEY (symbol, date),
                FOREIGN KEY (symbol) REFERENCES symbols(symbol) ON DELETE CASCADE
            );
            CREATE INDEX IF NOT EXISTS idx_ohlcv_symbol_date ON ohlcv(symbol, date DESC);

            CREATE TABLE IF NOT EXISTS news (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                uid TEXT UNIQUE NOT NULL,
                title TEXT NOT NULL,
                title_zh TEXT,
                summary TEXT NOT NULL DEFAULT '',
                url TEXT NOT NULL,
                source TEXT NOT NULL,
                region TEXT NOT NULL DEFAULT 'GLOBAL',
                category TEXT NOT NULL DEFAULT 'market',
                sentiment_label TEXT NOT NULL DEFAULT 'neutral',
                sentiment_score REAL NOT NULL DEFAULT 0.0,
                tickers TEXT NOT NULL DEFAULT '[]',
                tags TEXT NOT NULL DEFAULT '[]',
                published_at TEXT NOT NULL,
                fetched_at TEXT NOT NULL,
                is_bookmarked INTEGER NOT NULL DEFAULT 0,
                is_live INTEGER NOT NULL DEFAULT 0
            );
            CREATE INDEX IF NOT EXISTS idx_news_published ON news(published_at DESC);
            CREATE INDEX IF NOT EXISTS idx_news_sentiment ON news(sentiment_label);

            CREATE TABLE IF NOT EXISTS rss_sources (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                url TEXT UNIQUE NOT NULL,
                region TEXT NOT NULL DEFAULT 'GLOBAL',
                category TEXT NOT NULL DEFAULT 'market',
                enabled INTEGER NOT NULL DEFAULT 1,
                last_fetched_at TEXT,
                last_status TEXT DEFAULT 'idle',
                item_count INTEGER NOT NULL DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS archives (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                category TEXT NOT NULL DEFAULT 'thesis',
                tickers TEXT NOT NULL DEFAULT '[]',
                tags TEXT NOT NULL DEFAULT '[]',
                conviction TEXT NOT NULL DEFAULT 'medium',
                stance TEXT NOT NULL DEFAULT 'neutral',
                target_price REAL,
                entry_price REAL,
                summary TEXT NOT NULL DEFAULT '',
                content TEXT NOT NULL DEFAULT '',
                source_url TEXT,
                news_id INTEGER,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_archives_updated ON archives(updated_at DESC);

            CREATE TABLE IF NOT EXISTS macro_series (
                series_key TEXT NOT NULL,
                date TEXT NOT NULL,
                label TEXT NOT NULL,
                unit TEXT NOT NULL,
                region TEXT NOT NULL,
                value REAL NOT NULL,
                PRIMARY KEY (series_key, date)
            );
            CREATE INDEX IF NOT EXISTS idx_macro_key_date ON macro_series(series_key, date);

            CREATE TABLE IF NOT EXISTS economic_events (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                event_date TEXT NOT NULL,
                event_time TEXT NOT NULL,
                region TEXT NOT NULL,
                title TEXT NOT NULL,
                importance TEXT NOT NULL DEFAULT 'medium',
                actual TEXT,
                forecast TEXT,
                previous TEXT,
                notes TEXT
            );
            CREATE INDEX IF NOT EXISTS idx_events_date ON economic_events(event_date);

            CREATE TABLE IF NOT EXISTS alerts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                symbol TEXT NOT NULL,
                condition TEXT NOT NULL,
                threshold REAL NOT NULL,
                note TEXT NOT NULL DEFAULT '',
                enabled INTEGER NOT NULL DEFAULT 1,
                triggered_at TEXT,
                last_checked_at TEXT,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS alert_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                alert_id INTEGER,
                symbol TEXT NOT NULL,
                message TEXT NOT NULL,
                price REAL NOT NULL,
                change_pct REAL NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS collector_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                job_type TEXT NOT NULL,
                status TEXT NOT NULL,
                message TEXT NOT NULL,
                items_processed INTEGER NOT NULL DEFAULT 0,
                duration_ms INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS quote_extras (
                symbol TEXT PRIMARY KEY,
                turnover_rate REAL,
                amount_yi REAL,
                total_cap_yi REAL,
                float_cap_yi REAL,
                pe_ttm REAL,
                pb REAL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS portfolio_positions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                symbol TEXT NOT NULL,
                name_zh TEXT NOT NULL,
                shares REAL NOT NULL,
                avg_cost REAL NOT NULL,
                notes TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS watch_keywords (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                keyword TEXT UNIQUE NOT NULL,
                category TEXT NOT NULL DEFAULT '题材',
                enabled INTEGER NOT NULL DEFAULT 1,
                hit_count INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL
            );
            """
        )


def row_to_dict(row: Any | None) -> dict[str, Any] | None:
    if row is None:
        return None
    return dict(row)


def parse_json_list(val: Any) -> list[str]:
    if isinstance(val, list):
        return [str(x) for x in val]
    if not val:
        return []
    try:
        parsed = json.loads(val)
        return [str(x) for x in parsed] if isinstance(parsed, list) else []
    except Exception:
        return []


def get_setting(conn: Any, key: str, default: str = "") -> str:
    row = conn.execute("SELECT value FROM settings WHERE key = ?", (key,)).fetchone()
    return str(row["value"]) if row else default


def set_setting(conn: Any, key: str, value: str) -> None:
    conn.execute(
        "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        (key, value),
    )
