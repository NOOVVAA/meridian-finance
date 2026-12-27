"""Standalone collector & initializer script for GitHub Actions and Turso cloud DB."""

from __future__ import annotations

import argparse
import asyncio
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.app.collector import sync_market_quotes, sync_rss_news  # noqa: E402
from backend.app.db import init_db, is_turso_mode  # noqa: E402
from backend.app.seed import seed_database_if_empty  # noqa: E402


async def run(seed_only: bool = False) -> None:
    backend_name = "Turso Cloud (libSQL HTTP)" if is_turso_mode() else "Local SQLite"
    print(f"[Meridian Collector] Database backend: {backend_name}")

    init_db()
    seed_database_if_empty()
    print("[Meridian Collector] Schema & seed check complete.")

    if seed_only:
        return

    q_res = await sync_market_quotes()
    print(f"[Meridian Collector] Quotes: {q_res['message']}")

    n_res = await sync_rss_news()
    print(f"[Meridian Collector] News:   {n_res['message']}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Run Meridian market & news collector.")
    parser.add_argument("--seed-only", action="store_true", help="Only initialize schema and seed defaults.")
    args = parser.parse_args()
    asyncio.run(run(seed_only=args.seed_only))
