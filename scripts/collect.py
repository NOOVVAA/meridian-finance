"""Fast standalone collector for GitHub Actions and Turso cloud DB."""

from __future__ import annotations

import argparse
import asyncio
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.app.collector import sync_market_quotes, sync_rss_news  # noqa: E402
from backend.app.db import init_db, is_turso_mode  # noqa: E402
from backend.app.seed import seed_database_if_empty  # noqa: E402


async def run(seed_only: bool = False) -> None:
    t0 = time.monotonic()
    backend_name = "Turso Cloud (libSQL HTTP)" if is_turso_mode() else "Local SQLite"
    print(f"[Meridian A股终端] 数据库后端: {backend_name}", flush=True)

    init_db()
    print(f"[Meridian A股终端] 表结构检查完成 ({time.monotonic() - t0:.1f}s)", flush=True)

    seed_database_if_empty()
    print(f"[Meridian A股终端] 基准数据检查完成 ({time.monotonic() - t0:.1f}s)", flush=True)

    if seed_only:
        return

    q_res = await sync_market_quotes(include_klines=True)
    print(f"[Meridian A股终端] 行情: {q_res['message']} ({q_res['duration_ms']}ms)", flush=True)

    n_res = await sync_rss_news()
    print(f"[Meridian A股终端] 情报: {n_res['message']} ({n_res['duration_ms']}ms)", flush=True)
    print(f"[Meridian A股终端] 全部完成，总耗时 {time.monotonic() - t0:.1f}s", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Run Meridian A-share collector.")
    parser.add_argument("--seed-only", action="store_true", help="Only initialize schema and seed defaults.")
    args = parser.parse_args()
    asyncio.run(run(seed_only=args.seed_only))
