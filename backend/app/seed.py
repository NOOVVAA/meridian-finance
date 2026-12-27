from __future__ import annotations

import hashlib
import json
import math
import random
from datetime import datetime, timedelta, timezone

from .db import db_session, set_setting
from .sentiment import analyze_news_item

# ─── 100% A股核心宇宙（8大宽基指数 + 32只行业龙头）───────────────────────────
SYMBOLS_SEED = [
    # Major A-Share Indices
    ("000001.SS", "SSE Composite", "上证指数", "CN", "index", "宽基指数", "SSE", "CNY", 1, 1, 52000, 14.2, 1.34, 2.75, 1),
    ("399001.SZ", "SZSE Component", "深证成指", "CN", "index", "宽基指数", "SZSE", "CNY", 1, 1, 34000, 22.8, 2.18, 1.65, 2),
    ("399006.SZ", "ChiNext Index", "创业板指", "CN", "index", "成长指数", "SZSE", "CNY", 1, 1, 12800, 31.5, 3.65, 0.92, 3),
    ("000688.SS", "STAR 50", "科创50", "CN", "index", "硬科技指数", "SSE", "CNY", 1, 1, 6400, 48.2, 4.10, 0.58, 4),
    ("000300.SS", "CSI 300", "沪深300", "CN", "index", "蓝筹指数", "SSE", "CNY", 1, 1, 46000, 12.6, 1.31, 3.10, 5),
    ("000905.SS", "CSI 500", "中证500", "CN", "index", "中盘指数", "SSE", "CNY", 1, 1, 13200, 24.1, 1.72, 1.85, 6),
    ("000852.SS", "CSI 1000", "中证1000", "CN", "index", "小盘指数", "SSE", "CNY", 1, 1, 11800, 36.4, 2.08, 1.15, 7),
    ("000016.SS", "SSE 50", "上证50", "CN", "index", "核心资产", "SSE", "CNY", 1, 1, 21500, 10.9, 1.18, 3.92, 8),
    # 白酒消费
    ("600519.SS", "Kweichow Moutai", "贵州茅台", "CN", "equity", "白酒消费", "SSE", "CNY", 0, 1, 1920, 22.4, 8.2, 2.45, 11),
    ("000858.SZ", "Wuliangye", "五粮液", "CN", "equity", "白酒消费", "SZSE", "CNY", 0, 1, 560, 17.2, 4.1, 3.58, 12),
    ("000568.SZ", "Luzhou Laojiao", "泸州老窖", "CN", "equity", "白酒消费", "SZSE", "CNY", 0, 1, 210, 15.8, 4.6, 3.95, 13),
    ("603288.SS", "Haitian Flavouring", "海天味业", "CN", "equity", "白酒消费", "SSE", "CNY", 0, 1, 245, 36.5, 7.8, 1.62, 14),
    # 新能源与电池
    ("300750.SZ", "CATL", "宁德时代", "CN", "equity", "新能源", "SZSE", "CNY", 0, 1, 1180, 21.6, 4.7, 1.95, 15),
    ("002594.SZ", "BYD", "比亚迪", "CN", "equity", "新能源", "SZSE", "CNY", 0, 1, 860, 22.4, 5.1, 1.12, 16),
    ("601012.SS", "LONGi Green", "隆基绿能", "CN", "equity", "新能源", "SSE", "CNY", 0, 1, 145, 38.0, 2.2, 0.85, 17),
    ("300274.SZ", "Sungrow Power", "阳光电源", "CN", "equity", "新能源", "SZSE", "CNY", 0, 1, 185, 17.8, 4.9, 1.48, 18),
    # 银行金融
    ("600036.SS", "China Merchants Bank", "招商银行", "CN", "equity", "银行金融", "SSE", "CNY", 0, 1, 980, 6.8, 0.96, 5.12, 19),
    ("601398.SS", "ICBC", "工商银行", "CN", "equity", "银行金融", "SSE", "CNY", 0, 1, 2320, 6.2, 0.64, 5.38, 20),
    ("601318.SS", "Ping An Insurance", "中国平安", "CN", "equity", "银行金融", "SSE", "CNY", 0, 1, 960, 8.9, 1.02, 4.65, 21),
    # 券商财富
    ("300059.SZ", "Eastmoney", "东方财富", "CN", "equity", "券商财富", "SZSE", "CNY", 0, 1, 385, 39.2, 4.8, 0.28, 22),
    ("600030.SS", "CITIC Securities", "中信证券", "CN", "equity", "券商财富", "SSE", "CNY", 0, 1, 420, 19.5, 1.52, 1.92, 23),
    # 半导体芯片
    ("688981.SS", "SMIC", "中芯国际", "CN", "equity", "半导体", "SSE", "CNY", 0, 1, 720, 92.0, 4.8, None, 24),
    ("688256.SS", "Cambricon", "寒武纪", "CN", "equity", "半导体", "SSE", "CNY", 0, 1, 260, 180.0, 38.0, None, 25),
    ("688041.SS", "Hygon Info", "海光信息", "CN", "equity", "半导体", "SSE", "CNY", 0, 1, 310, 145.0, 14.5, 0.12, 26),
    ("603501.SS", "Will Semi", "韦尔股份", "CN", "equity", "半导体", "SSE", "CNY", 0, 1, 132, 34.8, 5.2, 0.26, 27),
    # AI算力与通信
    ("300308.SZ", "Innolight", "中际旭创", "CN", "equity", "AI算力", "SZSE", "CNY", 0, 1, 168, 29.4, 8.1, 0.35, 28),
    ("601138.SS", "Foxconn Industrial", "工业富联", "CN", "equity", "AI算力", "SSE", "CNY", 0, 1, 465, 18.9, 3.1, 2.42, 29),
    # 医药生物
    ("600276.SS", "Hengrui Pharma", "恒瑞医药", "CN", "equity", "医药生物", "SSE", "CNY", 0, 1, 315, 52.6, 6.9, 0.42, 30),
    ("300760.SZ", "Mindray", "迈瑞医疗", "CN", "equity", "医药生物", "SZSE", "CNY", 0, 1, 325, 26.8, 8.6, 2.15, 31),
    ("603259.SS", "WuXi AppTec", "药明康德", "CN", "equity", "医药生物", "SSE", "CNY", 0, 1, 165, 16.4, 2.8, 1.92, 32),
    # 电力红利与资源
    ("600900.SS", "Yangtze Power", "长江电力", "CN", "equity", "电力红利", "SSE", "CNY", 0, 1, 710, 21.8, 3.4, 3.28, 33),
    ("601088.SS", "China Shenhua", "中国神华", "CN", "equity", "资源能源", "SSE", "CNY", 0, 1, 820, 13.8, 1.95, 5.45, 34),
    ("600938.SS", "CNOOC", "中国海油", "CN", "equity", "资源能源", "SSE", "CNY", 0, 1, 1350, 9.4, 1.82, 4.82, 35),
    ("601899.SS", "Zijin Mining", "紫金矿业", "CN", "equity", "资源能源", "SSE", "CNY", 0, 1, 455, 14.6, 3.6, 1.95, 36),
    # 高端制造与消费电子
    ("000333.SZ", "Midea Group", "美的集团", "CN", "equity", "高端制造", "SZSE", "CNY", 0, 1, 560, 13.5, 2.9, 4.35, 37),
    ("002475.SZ", "Luxshare", "立讯精密", "CN", "equity", "高端制造", "SZSE", "CNY", 0, 1, 295, 22.8, 4.4, 0.78, 38),
    ("601127.SS", "Seres", "赛力斯", "CN", "equity", "高端制造", "SSE", "CNY", 0, 1, 210, 32.5, 13.2, None, 39),
    ("300124.SZ", "Inovance", "汇川技术", "CN", "equity", "高端制造", "SZSE", "CNY", 0, 1, 168, 30.2, 6.1, 0.76, 40),
]

BASE_PRICES: dict[str, tuple[float, float, float]] = {
    "000001.SS": (3557.74, 0.011, 0.08),
    "399001.SZ": (10895.2, 0.014, 0.09),
    "399006.SZ": (2248.6, 0.019, 0.14),
    "000688.SS": (1024.5, 0.022, 0.18),
    "000300.SS": (4012.8, 0.011, 0.09),
    "000905.SS": (5965.4, 0.015, 0.10),
    "000852.SS": (6280.3, 0.018, 0.12),
    "000016.SS": (2715.6, 0.010, 0.07),
    "600519.SS": (1531.49, 0.015, 0.04),
    "000858.SZ": (146.2, 0.017, 0.05),
    "000568.SZ": (142.8, 0.019, 0.06),
    "603288.SS": (44.6, 0.016, 0.03),
    "300750.SZ": (268.4, 0.023, 0.22),
    "002594.SZ": (294.2, 0.022, 0.24),
    "601012.SS": (18.6, 0.026, -0.05),
    "300274.SZ": (89.4, 0.028, 0.18),
    "600036.SS": (39.6, 0.014, 0.16),
    "601398.SS": (6.72, 0.011, 0.18),
    "601318.SS": (56.8, 0.016, 0.14),
    "300059.SZ": (25.4, 0.031, 0.26),
    "600030.SS": (29.8, 0.024, 0.18),
    "688981.SS": (96.5, 0.034, 0.32),
    "688256.SS": (612.0, 0.042, 0.48),
    "688041.SS": (134.5, 0.035, 0.36),
    "603501.SS": (108.6, 0.026, 0.16),
    "300308.SZ": (148.2, 0.036, 0.38),
    "601138.SS": (23.8, 0.028, 0.24),
    "600276.SS": (49.5, 0.019, 0.08),
    "300760.SZ": (268.0, 0.018, 0.09),
    "603259.SS": (58.2, 0.027, 0.12),
    "600900.SS": (29.4, 0.010, 0.14),
    "601088.SS": (41.2, 0.014, 0.16),
    "600938.SS": (28.6, 0.016, 0.18),
    "601899.SS": (17.2, 0.022, 0.20),
    "000333.SZ": (74.5, 0.015, 0.17),
    "002475.SZ": (41.2, 0.025, 0.18),
    "601127.SS": (132.6, 0.035, 0.26),
    "300124.SZ": (62.8, 0.023, 0.14),
}

DEFAULT_RSS_SOURCES = [
    ("东方财富 7×24 快讯（内置直连）", "builtin://eastmoney-7x24", "CN", "market", 1),
    ("新浪财经 7×24 直播（内置直连）", "builtin://sina-7x24", "CN", "macro", 1),
    ("BBC 中文财经/全球", "https://feeds.bbci.co.uk/news/business/rss.xml", "GLOBAL", "macro", 1),
    ("CNBC Markets", "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=20910258", "GLOBAL", "macro", 1),
    ("Investing.com 市场资讯", "https://www.investing.com/rss/news.rss", "GLOBAL", "market", 1),
]

DEFAULT_KEYWORDS = [
    ("降准降息", "宏观"),
    ("人工智能", "题材"),
    ("半导体", "行业"),
    ("回购", "公告"),
    ("分红", "红利"),
    ("业绩预增", "财报"),
    ("固态电池", "题材"),
    ("光模块", "AI算力"),
    ("北向资金", "资金"),
]

SEED_NEWS = [
    {
        "title": "国产算力与半导体产业链持续活跃，中芯国际、寒武纪获资金关注",
        "summary": "随着大模型推理需求快速增长与自主可控政策推进，科创50指数成交额显著放大，先进封装及AI芯片龙头成为市场核心主线。",
        "source": "A股盘面观察",
        "region": "CN",
        "url": "https://quote.eastmoney.com/",
        "hours_ago": 0.5,
    },
    {
        "title": "高股息红利资产配置价值凸显，长江电力、中国神华与国有大行走势稳健",
        "summary": "10年期国债收益率维持低位运行，保险资金与社保等长线机构持续增配股息率高于4%的优质红利龙头，上证50抗跌属性突出。",
        "source": "机构策略追踪",
        "region": "CN",
        "url": "https://www.sse.com.cn/",
        "hours_ago": 1.6,
    },
    {
        "title": "央行流动性投放保持充裕，市场聚焦明年财政发力与社融回升斜率",
        "summary": "宏观研究指出，制造业PMI连续运行于荣枯线上方，后续促消费与设备更新政策落地将对顺周期、白酒消费与高端制造形成盈利支撑。",
        "source": "宏观快讯",
        "region": "CN",
        "url": "https://www.pbc.gov.cn/",
        "hours_ago": 3.0,
    },
    {
        "title": "储能与动力电池排产回暖，宁德时代、阳光电源海外订单增速超预期",
        "summary": "国内新能源装机保持高景气叠加海外大储需求爆发，龙头电池厂产能利用率稳步回升，行业盈利中枢有望迎来拐点。",
        "source": "产业深度",
        "region": "CN",
        "url": "https://www.szse.cn/",
        "hours_ago": 4.8,
    },
]

SEED_ARCHIVES = [
    {
        "title": "A股核心主线：红利底仓 + 硬科技进攻的哑铃配置框架",
        "category": "thesis",
        "tickers": ["600900.SS", "600036.SS", "688981.SS", "300308.SZ"],
        "tags": ["资产配置", "哑铃策略", "A股主线"],
        "conviction": "high",
        "stance": "bullish",
        "entry_price": 29.0,
        "target_price": 34.0,
        "summary": "低利率周期下，用高股息红利资产锁定现金流安全垫，用半导体与AI算力龙头获取估值弹性。",
        "content": """## 策略逻辑
1. **防守端（红利底仓）**：配置 `长江电力`、`工商银行`、`中国神华`、`招商银行`，核心锚点是 **10Y 国债收益率 vs 股息率利差**。
2. **进攻端（新质生产力）**：聚焦 `中芯国际`、`海光信息`、`中际旭创` 等具备真实业绩兑现或国产替代壁垒的硬科技龙头。
3. **动态再平衡纪律**：
   - 当红利指数短期拥挤度过高、成交占比显著上升时，适当止盈切换至超跌成长；
   - 当科创50情绪狂热、RSI(14) > 75 且偏离 MA20 过大时，回归均衡仓位。""",
    },
    {
        "title": "A股每日盘后复盘检查清单模板",
        "category": "memo",
        "tickers": ["000001.SS", "399006.SZ", "000688.SS"],
        "tags": ["复盘模板", "纪律", "风控"],
        "conviction": "high",
        "stance": "neutral",
        "entry_price": None,
        "target_price": None,
        "summary": "每天收盘后花 5 分钟沉淀：看量能、看宽度、看主线持续性、看重大公告。",
        "content": """## 收盘五问
1. **两市总成交额** 是否放量站上关键阈值？
2. **市场风格**：今天是上证50/红利占优，还是创业板指/科创50小盘成长占优？
3. **主线板块**：领涨方向有无连续 3 日资金承接？
4. **持仓风控**：是否有个股跌破 MA20 或触发止盈/止损预警？
5. **明日催化**：有无重磅宏观数据（PMI/CPI/社融）或龙头财报公告？""",
    },
]

SEED_PORTFOLIO = [
    ("600519.SS", "贵州茅台", 100, 1480.0, "长期消费现金流底仓"),
    ("300750.SZ", "宁德时代", 300, 248.0, "新能源全球龙头跟踪"),
    ("600036.SS", "招商银行", 2000, 36.2, "高股息银行配置"),
    ("688981.SS", "中芯国际", 500, 88.5, "半导体自主可控核心"),
]


def _generate_trading_dates(n_days: int = 130) -> list[str]:
    dates: list[str] = []
    cur = datetime.now(timezone.utc).date()
    while len(dates) < n_days:
        if cur.weekday() < 5:
            dates.append(cur.isoformat())
        cur -= timedelta(days=1)
    dates.reverse()
    return dates


def _generate_ohlcv_series(symbol: str, anchor: float, daily_vol: float, annual_drift: float, dates: list[str]) -> list[tuple]:
    rng = random.Random(int(hashlib.md5(symbol.encode()).hexdigest()[:8], 16))
    n = len(dates)
    mu = annual_drift / 252.0
    path = [1.0]
    for i in range(1, n):
        wave = math.sin(i / 24.0) * daily_vol * 0.25
        shock = rng.gauss(mu + wave, daily_vol)
        path.append(path[-1] * math.exp(shock))
    scale = anchor / path[-1]
    closes = [p * scale for p in path]

    rows = []
    for i, d in enumerate(dates):
        c = closes[i]
        prev_c = closes[i - 1] if i > 0 else c * (1.0 - rng.gauss(0, daily_vol * 0.35))
        o = prev_c * (1.0 + rng.gauss(0, daily_vol * 0.2))
        spread = abs(rng.gauss(0, daily_vol * 0.6))
        h = max(o, c) * (1.0 + spread * 0.6)
        l = min(o, c) * (1.0 - spread * 0.6)
        base_vol = 280_000_000 if symbol.startswith(("000", "399")) else 18_000_000
        vol = round(base_vol * rng.uniform(0.65, 1.45), 0)
        rows.append((symbol, d, round(o, 2), round(h, 2), round(l, 2), round(c, 2), vol))
    return rows


def seed_database_if_empty() -> None:
    with db_session() as conn:
        existing_symbols = conn.execute("SELECT COUNT(*) AS c FROM symbols").fetchone()["c"]
        now_iso = datetime.now(timezone.utc).isoformat()

        if existing_symbols == 0:
            conn.executemany(
                """
                INSERT OR IGNORE INTO symbols
                (symbol, name, name_zh, region, asset_type, sector, exchange, currency,
                 is_index, is_watchlist, market_cap_b, pe_ratio, pb_ratio, dividend_yield, sort_order)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                SYMBOLS_SEED,
            )

            dates = _generate_trading_dates(120)
            all_bars: list[tuple] = []
            all_quotes: list[tuple] = []
            for sym_row in SYMBOLS_SEED:
                sym = sym_row[0]
                anchor, dvol, drift = BASE_PRICES.get(sym, (50.0, 0.02, 0.1))
                bars = _generate_ohlcv_series(sym, anchor, dvol, drift, dates)
                all_bars.extend(bars)
                last_bar = bars[-1]
                prev_bar = bars[-2]
                price = last_bar[5]
                prev_close = prev_bar[5]
                chg = round(price - prev_close, 2)
                chg_pct = round((chg / prev_close) * 100.0, 2) if prev_close else 0.0
                all_quotes.append((
                    sym, price, prev_close, last_bar[2], last_bar[3], last_bar[4],
                    chg, chg_pct, last_bar[6], max(b[3] for b in bars), min(b[4] for b in bars),
                    "seed", now_iso,
                ))

            # Single batched pipeline write (fast on Turso cloud!)
            conn.executemany(
                """
                INSERT OR REPLACE INTO quotes
                (symbol, price, prev_close, open_price, high, low, change, change_pct, volume,
                 week52_high, week52_low, source, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                all_quotes,
            )
            conn.executemany(
                "INSERT OR REPLACE INTO ohlcv (symbol, date, open, high, low, close, volume) VALUES (?, ?, ?, ?, ?, ?, ?)",
                all_bars,
            )

        if conn.execute("SELECT COUNT(*) AS c FROM rss_sources").fetchone()["c"] == 0:
            conn.executemany(
                "INSERT OR IGNORE INTO rss_sources (name, url, region, category, enabled) VALUES (?, ?, ?, ?, ?)",
                DEFAULT_RSS_SOURCES,
            )

        if conn.execute("SELECT COUNT(*) AS c FROM watch_keywords").fetchone()["c"] == 0:
            conn.executemany(
                "INSERT OR IGNORE INTO watch_keywords (keyword, category, enabled, hit_count, created_at) VALUES (?, ?, 1, 0, ?)",
                [(kw, cat, now_iso) for kw, cat in DEFAULT_KEYWORDS],
            )

        if conn.execute("SELECT COUNT(*) AS c FROM news").fetchone()["c"] == 0:
            now_dt = datetime.now(timezone.utc)
            news_rows = []
            for item in SEED_NEWS:
                uid = hashlib.sha256(f"{item['title']}|{item['source']}".encode()).hexdigest()[:24]
                analysis = analyze_news_item(item["title"], item["summary"])
                pub_dt = (now_dt - timedelta(hours=item["hours_ago"])).isoformat()
                news_rows.append((
                    uid, item["title"], item["title"], item["summary"], item["url"],
                    item["source"], item["region"], analysis["category"],
                    analysis["sentiment_label"], analysis["sentiment_score"],
                    json.dumps(analysis["tickers"], ensure_ascii=False),
                    json.dumps(analysis["tags"], ensure_ascii=False),
                    pub_dt, now_iso,
                ))
            conn.executemany(
                """
                INSERT OR IGNORE INTO news
                (uid, title, title_zh, summary, url, source, region, category,
                 sentiment_label, sentiment_score, tickers, tags, published_at, fetched_at, is_bookmarked, is_live)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0)
                """,
                news_rows,
            )

        if conn.execute("SELECT COUNT(*) AS c FROM archives").fetchone()["c"] == 0:
            arch_rows = []
            for idx, a in enumerate(SEED_ARCHIVES):
                ts = (datetime.now(timezone.utc) - timedelta(days=idx * 2 + 1)).isoformat()
                arch_rows.append((
                    a["title"], a["category"],
                    json.dumps(a["tickers"], ensure_ascii=False),
                    json.dumps(a["tags"], ensure_ascii=False),
                    a["conviction"], a["stance"],
                    a["target_price"], a["entry_price"],
                    a["summary"], a["content"], ts, ts,
                ))
            conn.executemany(
                """
                INSERT INTO archives
                (title, category, tickers, tags, conviction, stance, target_price, entry_price,
                 summary, content, source_url, news_id, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?)
                """,
                arch_rows,
            )

        if conn.execute("SELECT COUNT(*) AS c FROM portfolio_positions").fetchone()["c"] == 0:
            conn.executemany(
                """
                INSERT INTO portfolio_positions (symbol, name_zh, shares, avg_cost, notes, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                [(s, n, sh, cost, note, now_iso, now_iso) for s, n, sh, cost, note in SEED_PORTFOLIO],
            )

        if conn.execute("SELECT COUNT(*) AS c FROM macro_series").fetchone()["c"] == 0:
            _seed_macro_series(conn)

        if conn.execute("SELECT COUNT(*) AS c FROM economic_events").fetchone()["c"] == 0:
            _seed_economic_events(conn)

        if conn.execute("SELECT COUNT(*) AS c FROM alerts").fetchone()["c"] == 0:
            conn.executemany(
                "INSERT INTO alerts (symbol, condition, threshold, note, enabled, created_at) VALUES (?, ?, ?, ?, 1, ?)",
                [
                    ("000001.SS", "price_above", 3600.0, "上证突破3600整数关口观察量能", now_iso),
                    ("399006.SZ", "pct_above", 2.5, "创业板指单日放量大涨提示", now_iso),
                    ("600519.SS", "price_below", 1450.0, "茅台估值安全边际观察区", now_iso),
                    ("688981.SS", "price_above", 105.0, "中芯国际突破阶段前高", now_iso),
                ],
            )

        if conn.execute("SELECT COUNT(*) AS c FROM settings").fetchone()["c"] == 0:
            set_setting(conn, "collector_enabled", "true")
            set_setting(conn, "collector_interval_sec", "180")
            set_setting(conn, "color_scheme", "cn")  # Default A-share 红涨绿跌!
            set_setting(conn, "last_sync_at", now_iso)
            set_setting(conn, "data_mode", "hybrid")


def _seed_macro_series(conn) -> None:
    now = datetime.now(timezone.utc)
    months = []
    y, m = now.year, now.month
    for _ in range(24):
        months.append(f"{y:04d}-{m:02d}-01")
        m -= 1
        if m == 0:
            m = 12
            y -= 1
    months.reverse()

    series_defs = [
        ("CN_PMI", "中国官方制造业 PMI", "点", "CN",
         [49.2, 49.1, 50.8, 50.4, 49.5, 49.5, 49.4, 49.1, 49.8, 50.1, 50.3, 50.1, 49.9, 50.2, 50.5, 50.4, 50.1, 50.3, 50.6, 50.8, 50.4, 50.5, 50.7, 50.9]),
        ("CN_10Y", "10年中国国债收益率", "%", "CN",
         [2.48, 2.38, 2.30, 2.28, 2.31, 2.22, 2.18, 2.12, 2.08, 2.04, 1.98, 1.88, 1.82, 1.78, 1.80, 1.85, 1.82, 1.79, 1.76, 1.81, 1.84, 1.88, 1.85, 1.82]),
        ("CN_CPI", "中国 CPI 同比", "%", "CN",
         [-0.8, 0.7, 0.1, 0.3, 0.3, 0.2, 0.5, 0.6, 0.4, 0.3, 0.2, 0.1, 0.2, 0.3, 0.4, 0.5, 0.4, 0.6, 0.5, 0.7, 0.6, 0.8, 0.7, 0.8]),
        ("CN_PPI", "中国 PPI 同比", "%", "CN",
         [-2.5, -2.7, -2.8, -2.5, -1.4, -0.8, -0.8, -1.8, -2.8, -2.9, -2.5, -2.3, -2.1, -1.9, -1.6, -1.4, -1.2, -0.9, -0.8, -0.6, -0.4, -0.2, -0.1, 0.1]),
        ("CN_M2", "中国 M2 货币供应同比", "%", "CN",
         [8.7, 8.7, 8.3, 7.2, 7.0, 6.2, 6.3, 6.3, 6.8, 7.5, 7.1, 7.3, 7.4, 7.6, 7.8, 7.7, 7.9, 8.0, 8.1, 8.0, 8.2, 8.3, 8.2, 8.4]),
        ("CN_LPR_5Y", "5年期 LPR 利率", "%", "CN",
         [4.20, 3.95, 3.95, 3.95, 3.95, 3.95, 3.85, 3.85, 3.85, 3.60, 3.60, 3.60, 3.60, 3.50, 3.50, 3.50, 3.45, 3.45, 3.45, 3.45, 3.40, 3.40, 3.40, 3.40]),
    ]

    rows = []
    for key, label, unit, region, vals in series_defs:
        for d, v in zip(months, vals):
            rows.append((key, d, label, unit, region, v))
    conn.executemany(
        "INSERT OR REPLACE INTO macro_series (series_key, date, label, unit, region, value) VALUES (?, ?, ?, ?, ?, ?)",
        rows,
    )


def _seed_economic_events(conn) -> None:
    base = datetime.now(timezone.utc).date()
    events = [
        (base + timedelta(days=2), "09:30", "CN", "中国官方制造业 / 非制造业 PMI", "high", None, "50.8", "50.7", "关注新订单与新出口分项对顺周期板块的影响"),
        (base + timedelta(days=6), "09:30", "CN", "中国 CPI / PPI 物价指数", "high", None, "0.9%", "0.8%", "PPI 转正预期利好资源与中游制造"),
        (base + timedelta(days=10), "16:00", "CN", "中国社融规模与 M2 数据", "high", None, "2.1万亿", "1.8万亿", "A股流动性与信用扩张核心指标"),
        (base + timedelta(days=14), "09:00", "CN", "中国 LPR 贷款市场报价利率", "medium", None, "3.40%", "3.40%", "影响银行净息差与地产消费预期"),
        (base + timedelta(days=18), "10:00", "CN", "规模以上工业增加值与社零增速", "high", None, "5.6%", "5.4%", "验证内需复苏强度"),
        (base - timedelta(days=3), "09:30", "CN", "央行逆回购净投放操作", "medium", "1200亿", "—", "850亿", "维持跨节资金面合理充裕"),
    ]
    conn.executemany(
        """
        INSERT INTO economic_events (event_date, event_time, region, title, importance, actual, forecast, previous, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        [(d.isoformat(), t, r, ti, imp, a, f, p, n) for d, t, r, ti, imp, a, f, p, n in events],
    )
