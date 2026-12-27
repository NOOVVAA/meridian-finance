from __future__ import annotations

import hashlib
import json
import math
import random
from datetime import datetime, timedelta, timezone

from .db import db_session, set_setting
from .sentiment import analyze_news_item

SYMBOLS_SEED = [
    # Indices
    ("^GSPC", "S&P 500", "标普500指数", "US", "index", "宽基指数", "SPX", "USD", 1, 1, 48000, 22.8, 4.9, 1.32, 1),
    ("^IXIC", "NASDAQ Composite", "纳斯达克综合", "US", "index", "科技指数", "IXIC", "USD", 1, 1, 29000, 31.4, 6.2, 0.78, 2),
    ("^DJI", "Dow Jones", "道琼斯工业", "US", "index", "蓝筹指数", "DJI", "USD", 1, 1, 16500, 20.1, 4.4, 1.85, 3),
    ("^RUT", "Russell 2000", "罗素2000小盘", "US", "index", "小盘指数", "RUT", "USD", 1, 1, 3200, 17.5, 2.1, 1.48, 4),
    ("000001.SS", "SSE Composite", "上证指数", "CN", "index", "宽基指数", "SSE", "CNY", 1, 1, 7200, 13.8, 1.32, 2.75, 5),
    ("399001.SZ", "SZSE Component", "深证成指", "CN", "index", "宽基指数", "SZSE", "CNY", 1, 1, 4900, 21.4, 2.15, 1.62, 6),
    ("^HSI", "Hang Seng Index", "恒生指数", "HK", "index", "宽基指数", "HKEX", "HKD", 1, 1, 4600, 9.8, 1.08, 3.85, 7),
    ("^N225", "Nikkei 225", "日经225指数", "JP", "index", "宽基指数", "TSE", "JPY", 1, 1, 6100, 19.6, 1.92, 1.72, 8),
    ("^GDAXI", "DAX 40", "德国DAX指数", "EU", "index", "宽基指数", "XETRA", "EUR", 1, 1, 2400, 14.5, 1.68, 2.95, 9),
    ("^FTSE", "FTSE 100", "英国富时100", "EU", "index", "宽基指数", "LSE", "GBP", 1, 1, 2900, 12.1, 1.75, 3.65, 10),
    ("^VIX", "CBOE Volatility", "VIX恐慌指数", "US", "index", "波动率", "CBOE", "USD", 1, 1, 0, None, None, None, 11),
    # Benchmarks / Commodities / FX / Crypto
    ("GC=F", "Gold Futures", "COMEX黄金", "COMMODITY", "commodity", "贵金属", "COMEX", "USD", 0, 1, 0, None, None, None, 12),
    ("CL=F", "WTI Crude Oil", "WTI原油", "COMMODITY", "commodity", "能源", "NYMEX", "USD", 0, 1, 0, None, None, None, 13),
    ("DX-Y.NYB", "US Dollar Index", "美元指数", "FX", "fx", "外汇", "ICE", "USD", 0, 1, 0, None, None, None, 14),
    ("^TNX", "US 10Y Yield", "10年美债收益率", "FX", "fx", "利率债", "CBOE", "USD", 0, 1, 0, None, None, None, 15),
    ("BTC-USD", "Bitcoin", "比特币 BTC", "CRYPTO", "crypto", "数字资产", "CRYPTO", "USD", 0, 1, 1950, None, None, None, 16),
    # Core Equities - US
    ("NVDA", "NVIDIA Corp.", "英伟达", "US", "equity", "半导体", "NASDAQ", "USD", 0, 1, 3420, 48.2, 41.5, 0.03, 20),
    ("AAPL", "Apple Inc.", "苹果", "US", "equity", "消费电子", "NASDAQ", "USD", 0, 1, 3680, 33.1, 48.2, 0.42, 21),
    ("MSFT", "Microsoft Corp.", "微软", "US", "equity", "云与软件", "NASDAQ", "USD", 0, 1, 3310, 34.5, 11.4, 0.72, 22),
    ("GOOGL", "Alphabet Inc.", "谷歌", "US", "equity", "互联网与AI", "NASDAQ", "USD", 0, 1, 2280, 23.4, 6.8, 0.44, 23),
    ("AMZN", "Amazon.com Inc.", "亚马逊", "US", "equity", "云与电商", "NASDAQ", "USD", 0, 1, 2360, 41.2, 8.9, None, 24),
    ("META", "Meta Platforms", "Meta平台", "US", "equity", "互联网与AI", "NASDAQ", "USD", 0, 1, 1620, 27.6, 9.1, 0.31, 25),
    ("TSLA", "Tesla Inc.", "特斯拉", "US", "equity", "新能源车", "NASDAQ", "USD", 0, 1, 1180, 82.4, 15.2, None, 26),
    ("TSM", "TSMC ADR", "台积电", "US", "equity", "半导体", "NYSE", "USD", 0, 1, 1020, 26.8, 7.6, 1.38, 27),
    ("JPM", "JPMorgan Chase", "摩根大通", "US", "equity", "金融银行", "NYSE", "USD", 0, 1, 710, 13.6, 2.05, 2.08, 28),
    ("LLY", "Eli Lilly", "礼来制药", "US", "equity", "医药生物", "NYSE", "USD", 0, 1, 790, 58.2, 46.0, 0.65, 29),
    ("XOM", "Exxon Mobil", "埃克森美孚", "US", "equity", "能源", "NYSE", "USD", 0, 1, 515, 14.2, 1.92, 3.25, 30),
    ("BABA", "Alibaba ADR", "阿里巴巴", "US", "equity", "互联网与AI", "NYSE", "USD", 0, 1, 245, 14.8, 1.65, 1.15, 31),
    # Core Equities - China A-Shares & HK
    ("600519.SS", "Kweichow Moutai", "贵州茅台", "CN", "equity", "消费白酒", "SSE", "CNY", 0, 1, 272, 22.4, 8.4, 2.15, 40),
    ("300750.SZ", "CATL", "宁德时代", "CN", "equity", "新能源车", "SZSE", "CNY", 0, 1, 165, 23.8, 4.9, 1.42, 41),
    ("601318.SS", "Ping An Insurance", "中国平安", "CN", "equity", "金融银行", "SSE", "CNY", 0, 1, 138, 8.9, 1.05, 4.55, 42),
    ("600036.SS", "China Merchants Bank", "招商银行", "CN", "equity", "金融银行", "SSE", "CNY", 0, 1, 142, 6.8, 0.98, 5.12, 43),
    ("0700.HK", "Tencent Holdings", "腾讯控股", "HK", "equity", "互联网与AI", "HKEX", "HKD", 0, 1, 520, 18.6, 4.1, 0.85, 44),
    ("9988.HK", "Alibaba HK", "阿里巴巴-W", "HK", "equity", "互联网与AI", "HKEX", "HKD", 0, 1, 248, 14.2, 1.58, 1.12, 45),
    ("3690.HK", "Meituan", "美团-W", "HK", "equity", "本地消费", "HKEX", "HKD", 0, 1, 145, 21.5, 5.2, None, 46),
    ("1211.HK", "BYD Company", "比亚迪股份", "HK", "equity", "新能源车", "HKEX", "HKD", 0, 1, 118, 22.1, 4.8, 1.25, 47),
]

BASE_PRICES: dict[str, tuple[float, float, float]] = {
    # symbol: (current_price_anchor, daily_vol, annual_drift)
    "^GSPC": (6125.4, 0.0095, 0.14),
    "^IXIC": (20185.6, 0.0125, 0.18),
    "^DJI": (44280.3, 0.0082, 0.10),
    "^RUT": (2318.5, 0.0135, 0.08),
    "000001.SS": (3462.8, 0.0105, 0.07),
    "399001.SZ": (10895.2, 0.0135, 0.06),
    "^HSI": (21420.5, 0.0145, 0.12),
    "^N225": (39680.0, 0.0125, 0.13),
    "^GDAXI": (20845.2, 0.0102, 0.11),
    "^FTSE": (8412.6, 0.0080, 0.06),
    "^VIX": (14.85, 0.045, -0.05),
    "GC=F": (2786.4, 0.0095, 0.19),
    "CL=F": (72.35, 0.0185, -0.03),
    "DX-Y.NYB": (105.62, 0.0042, 0.02),
    "^TNX": (4.24, 0.014, 0.01),
    "BTC-USD": (98450.0, 0.028, 0.42),
    "NVDA": (148.6, 0.026, 0.45),
    "AAPL": (246.8, 0.014, 0.18),
    "MSFT": (448.2, 0.014, 0.16),
    "GOOGL": (196.4, 0.016, 0.20),
    "AMZN": (224.8, 0.017, 0.22),
    "META": (638.5, 0.019, 0.28),
    "TSLA": (382.4, 0.032, 0.24),
    "TSM": (208.9, 0.021, 0.30),
    "JPM": (254.6, 0.013, 0.19),
    "LLY": (868.4, 0.018, 0.24),
    "XOM": (118.2, 0.014, 0.06),
    "BABA": (106.4, 0.024, 0.14),
    "600519.SS": (1568.5, 0.015, 0.04),
    "300750.SZ": (268.4, 0.022, 0.18),
    "601318.SS": (56.8, 0.016, 0.14),
    "600036.SS": (39.6, 0.014, 0.16),
    "0700.HK": (456.2, 0.019, 0.22),
    "9988.HK": (104.8, 0.023, 0.15),
    "3690.HK": (168.4, 0.027, 0.21),
    "1211.HK": (296.8, 0.022, 0.24),
}

DEFAULT_RSS_SOURCES = [
    ("Yahoo Finance Headlines", "https://feeds.finance.yahoo.com/rss/2.0/headline?s=%5EGSPC,%5EIXIC,NVDA,AAPL,MSFT&region=US&lang=en-US", "US", "market", 1),
    ("MarketWatch Top Stories", "https://feeds.content.dowjones.io/public/rss/mw_topstories", "US", "market", 1),
    ("CNBC Markets", "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=20910258", "US", "macro", 1),
    ("CNBC Technology", "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=19854910", "US", "tech", 1),
    ("BBC Business", "https://feeds.bbci.co.uk/news/business/rss.xml", "GLOBAL", "macro", 1),
    ("Investing.com News", "https://www.investing.com/rss/news.rss", "GLOBAL", "market", 1),
]

SEED_NEWS = [
    {
        "title": "AI算力基础设施资本开支超预期，英伟达与台积电领涨全球半导体板块",
        "summary": "四大云厂商最新指引显示2027财年数据中心资本开支同比仍将保持两位数增长，高带宽内存与先进封装产能维持紧平衡，NVDA、TSM 股价双双走强。",
        "source": "Meridian 市场观察",
        "region": "US",
        "url": "https://finance.yahoo.com/quote/NVDA",
        "hours_ago": 0.4,
    },
    {
        "title": "美联储会议纪要偏鸽派，市场对明年上半年降息预期升温",
        "summary": "纪要指出核心通胀粘性较此前明显缓解，劳动力市场逐步回归均衡区间，10年期美债收益率回落至4.24%附近，黄金与成长股获得提振。",
        "source": "宏观快讯",
        "region": "US",
        "url": "https://www.federalreserve.gov/",
        "hours_ago": 1.1,
    },
    {
        "title": "港股科技龙头资金净流入显著扩大，腾讯与恒生指数放量反弹",
        "summary": "南向资金连续多个交易日净买入互联网核心资产，市场聚焦游戏流水回暖、广告AI提效以及回购注销节奏对ROE的长期拉动。",
        "source": "亚太市场追踪",
        "region": "HK",
        "url": "https://www.hkex.com.hk/",
        "hours_ago": 2.0,
    },
    {
        "title": "COMEX黄金高位震荡走强，央行购金与避险需求构成长期支撑",
        "summary": "尽管美元指数在105附近维持韧性，但全球多国央行持续增持黄金储备及财政赤字担忧推动金价站稳2780美元关口上方。",
        "source": "大宗商品日报",
        "region": "GLOBAL",
        "url": "https://finance.yahoo.com/quote/GC=F",
        "hours_ago": 3.2,
    },
    {
        "title": "A股高股息金融板块走势稳健，招商银行与中国平安获长线资金关注",
        "summary": "低利率环境下保险与银行板块的股息率优势突出，上证指数围绕3460点区间蓄势，机构配置向盈利确定性较高的资产集中。",
        "source": "中国市场观察",
        "region": "CN",
        "url": "https://www.sse.com.cn/",
        "hours_ago": 4.5,
    },
    {
        "title": "WTI原油承压回落，OPEC+供应预期与需求放缓博弈加剧",
        "summary": "最新库存报告显示商业原油库存超预期累库，市场评估明年全球制造业复苏斜率与非OPEC产油国增量对油价中枢的影响。",
        "source": "能源与宏观",
        "region": "GLOBAL",
        "url": "https://finance.yahoo.com/quote/CL=F",
        "hours_ago": 5.8,
    },
    {
        "title": "Nvidia, Microsoft Lead Nasdaq Rally as Cloud AI Demand Beats Forecasts",
        "summary": "Institutional inflows accelerated into large-cap technology stocks after enterprise software and semiconductor checks signaled strong demand for inference clusters heading into next quarter.",
        "source": "Yahoo Finance",
        "region": "US",
        "url": "https://finance.yahoo.com/quote/%5EIXIC",
        "hours_ago": 7.1,
    },
    {
        "title": "European Equities Mixed Amid Tariff Uncertainty and Industrial Slowdown",
        "summary": "DAX and FTSE 100 traded in narrow ranges as investors weighed global trade tariff risks against improving consumer sentiment and easing energy input costs.",
        "source": "BBC Business",
        "region": "EU",
        "url": "https://www.bbc.com/news/business",
        "hours_ago": 9.4,
    },
    {
        "title": "新能源产业链库存去化接近尾声，宁德时代与比亚迪海外订单增长",
        "summary": "储能电芯需求维持高景气，头部电池厂商产能利用率回升带动盈利能力修复，海外本地化产能逐步释放。",
        "source": "产业深度",
        "region": "CN",
        "url": "https://www.szse.cn/",
        "hours_ago": 11.2,
    },
    {
        "title": "Bitcoin Consolidates Near $98,000 as Institutional ETF Flows Stay Resilient",
        "summary": "Digital asset markets showed constructive accumulation despite short-term volatility spikes, with spot ETF net inflows providing a steady structural bid.",
        "source": "Global Markets Desk",
        "region": "GLOBAL",
        "url": "https://finance.yahoo.com/quote/BTC-USD",
        "hours_ago": 13.6,
    },
    {
        "title": "日经225指数受益日元偏弱及企业治理改革，外资持续关注日本制造业",
        "summary": "东证推动的PBR改善计划持续发酵，回购与分红提升叠加半导体设备出口增长，为日股中期表现提供基本面支撑。",
        "source": "亚太市场追踪",
        "region": "JP",
        "url": "https://finance.yahoo.com/quote/%5EN225",
        "hours_ago": 16.0,
    },
    {
        "title": "消费板块估值回归历史均值下沿，茅台等核心资产批价企稳引发关注",
        "summary": "随着渠道库存消化与旺季动销临近，市场关注白酒与可选消费龙头在宏观政策发力后的盈利预测上修空间。",
        "source": "中国市场观察",
        "region": "CN",
        "url": "https://finance.yahoo.com/quote/600519.SS",
        "hours_ago": 20.5,
    },
]

SEED_ARCHIVES = [
    {
        "title": "2026-2027 全球AI算力基础设施长期投资框架",
        "category": "thesis",
        "tickers": ["NVDA", "TSM", "MSFT", "AMZN"],
        "tags": ["AI科技", "长期主线", "半导体", "资本开支"],
        "conviction": "high",
        "stance": "bullish",
        "entry_price": 122.0,
        "target_price": 175.0,
        "summary": "从训练集群向推理集群切换阶段，先进封装 CoWoS、HBM4 与电力散热仍是决定龙头定价权的核心瓶颈。",
        "content": """## 核心逻辑
1. **需求侧结构变化**：大厂 AI Capex 从早期的军备竞赛转向可量化 ROI 的云推理与 Agent 工作流，生命周期更长。
2. **供给侧护城河**：`TSM` 先进制程与封装产能、`NVDA` CUDA 软件生态与互联架构共同维持高毛利中枢。
3. **关键跟踪指标**：
   - 北美四大云厂商季度 Capex 增速是否维持 >20%
   - 推理算力占总营收比重变化
   - 数据中心电力瓶颈与液冷渗透率

## 主要风险
- 下游 AI 应用商业化节奏慢于硬件折旧周期
- 出口管制升级与定制 ASIC 份额蚕食
- 估值高位对无风险利率（10Y 美债）上行的敏感度

## 操作纪律
维持核心仓位底仓跟踪，若出现宏观流动性冲击导致 `NVDA` 回调至 20 周均线附近且基本面未变，作为分批加仓观察区。""",
    },
    {
        "title": "全球利率中枢与黄金长期配置备忘录",
        "category": "macro",
        "tickers": ["GC=F", "^TNX", "DX-Y.NYB"],
        "tags": ["宏观政策", "黄金", "资产配置", "美债"],
        "conviction": "high",
        "stance": "bullish",
        "entry_price": 2380.0,
        "target_price": 3000.0,
        "summary": "黄金定价框架已从单一“实际利率反向指标”演变为“主权信用对冲 + 央行储备多元化 + 实际利率”三因子共振。",
        "content": """## 宏观观察
传统上黄金与 10Y 美债实际利率高度负相关，但 2023 年以来出现显著背离：
- **央行购金**：新兴市场央行持续提升黄金外汇储备占比，提供长期低波动买盘。
- **财政赤字扩张**：美国高赤字率抬升长端美债期限溢价，削弱单一法币储备吸引力。
- **组合对冲价值**：在股债双杀或地缘风险脉冲时，黄金能有效降低组合最大回撤。

## 跟踪清单
- [ ] 月度世界黄金协会央行净购金数据
- [ ] 美国财政部季度再融资公告 (QRA)
- [ ] 美联储资产负债表 QT 缩表节奏""",
    },
    {
        "title": "港股互联网龙头回购回报率与现金流折价复盘",
        "category": "earnings",
        "tickers": ["0700.HK", "9988.HK", "^HSI"],
        "tags": ["港股", "股东回报", "回购", "互联网"],
        "conviction": "medium",
        "stance": "bullish",
        "entry_price": 388.0,
        "target_price": 520.0,
        "summary": "当成长型互联网企业进入成熟现金牛阶段，持续注销式回购+分红将显著抬升 EPS 复合增速与估值底。",
        "content": """## 财务对比要点
- `0700.HK`：视频号商业化与长青游戏稳定高毛利现金流，回购金额持续覆盖大股东减持压力。
- `9988.HK`：估值处于历史低位区间，云计算与国际电商改善度决定估值修复斜率。

## 估值锚
| 标的 | 当前关注点 | 风险因素 |
| --- | --- | --- |
| 0700.HK | AI广告转化率、游戏版号与流水 | 宏观消费增速 |
| 9988.HK | GMV份额企稳、云利润率 | 电商竞争加剧 |""",
    },
    {
        "title": "跨市场每周复盘模板：流动性、宽度与情绪监测",
        "category": "memo",
        "tickers": ["^GSPC", "000001.SS", "^VIX"],
        "tags": ["方法论", "复盘模板", "风控"],
        "conviction": "medium",
        "stance": "neutral",
        "entry_price": None,
        "target_price": None,
        "summary": "建立长期信息沉淀习惯：每周末记录三大市场宽度、利率汇率拐点与重大事件催化，避免被日内噪音干扰。",
        "content": """## 周度检查表
1. **利率与汇率**：10Y美债是否突破关键区间？DXY 趋势方向如何？
2. **市场宽度**：标普500与纳指是否出现权重股独涨、小盘股掉队？
3. **情绪指标**：VIX 是否高于 20？新闻情感分数是否极端乐观或恐慌？
4. **核心持仓验证**：本周是否有改变长期逻辑的新闻或财报？如果没有，保持耐心。""",
    },
]


def _generate_trading_dates(n_days: int = 260) -> list[str]:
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
    # Generate log path forward, then scale so final close equals anchor
    path = [1.0]
    for i in range(1, n):
        # slight regime waves
        wave = math.sin(i / 28.0) * daily_vol * 0.28
        shock = rng.gauss(mu + wave, daily_vol)
        path.append(path[-1] * math.exp(shock))
    scale = anchor / path[-1]
    closes = [p * scale for p in path]

    rows = []
    for i, d in enumerate(dates):
        c = closes[i]
        prev_c = closes[i - 1] if i > 0 else c * (1.0 - rng.gauss(0, daily_vol * 0.4))
        gap = rng.gauss(0, daily_vol * 0.22)
        o = prev_c * (1.0 + gap)
        spread = abs(rng.gauss(0, daily_vol * 0.65))
        h = max(o, c) * (1.0 + spread * 0.6)
        l = min(o, c) * (1.0 - spread * 0.6)
        if symbol == "^VIX":
            o, h, l, c = max(9.5, o), max(10.0, h), max(9.0, l), max(9.5, c)
        base_vol = 2_500_000 if "^" in symbol or "=" in symbol else 18_000_000
        vol_mult = 1.0 + abs(c - prev_c) / max(prev_c, 1e-6) * 28.0
        vol = round(base_vol * vol_mult * rng.uniform(0.65, 1.45), 0)
        prec = 2 if anchor >= 10 else 4
        rows.append((symbol, d, round(o, prec), round(h, prec), round(l, prec), round(c, prec), vol))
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

            dates = _generate_trading_dates(260)
            for sym_row in SYMBOLS_SEED:
                sym = sym_row[0]
                anchor, dvol, drift = BASE_PRICES.get(sym, (100.0, 0.015, 0.1))
                bars = _generate_ohlcv_series(sym, anchor, dvol, drift, dates)
                conn.executemany(
                    "INSERT OR REPLACE INTO ohlcv (symbol, date, open, high, low, close, volume) VALUES (?, ?, ?, ?, ?, ?, ?)",
                    bars,
                )
                last_bar = bars[-1]
                prev_bar = bars[-2]
                price = last_bar[5]
                prev_close = prev_bar[5]
                chg = round(price - prev_close, 4)
                chg_pct = round((chg / prev_close) * 100.0, 2) if prev_close else 0.0
                w52_high = max(b[3] for b in bars)
                w52_low = min(b[4] for b in bars)
                conn.execute(
                    """
                    INSERT OR REPLACE INTO quotes
                    (symbol, price, prev_close, open_price, high, low, change, change_pct, volume,
                     week52_high, week52_low, source, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'seed', ?)
                    """,
                    (
                        sym, price, prev_close, last_bar[2], last_bar[3], last_bar[4],
                        chg, chg_pct, last_bar[6], w52_high, w52_low, now_iso,
                    ),
                )

        if conn.execute("SELECT COUNT(*) AS c FROM rss_sources").fetchone()["c"] == 0:
            conn.executemany(
                "INSERT OR IGNORE INTO rss_sources (name, url, region, category, enabled) VALUES (?, ?, ?, ?, ?)",
                DEFAULT_RSS_SOURCES,
            )

        if conn.execute("SELECT COUNT(*) AS c FROM news").fetchone()["c"] == 0:
            now_dt = datetime.now(timezone.utc)
            for item in SEED_NEWS:
                uid = hashlib.sha256(f"{item['title']}|{item['source']}".encode()).hexdigest()[:24]
                analysis = analyze_news_item(item["title"], item["summary"])
                pub_dt = (now_dt - timedelta(hours=item["hours_ago"])).isoformat()
                conn.execute(
                    """
                    INSERT OR IGNORE INTO news
                    (uid, title, title_zh, summary, url, source, region, category,
                     sentiment_label, sentiment_score, tickers, tags, published_at, fetched_at, is_bookmarked, is_live)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0)
                    """,
                    (
                        uid,
                        item["title"],
                        item["title"],
                        item["summary"],
                        item["url"],
                        item["source"],
                        item["region"],
                        analysis["category"],
                        analysis["sentiment_label"],
                        analysis["sentiment_score"],
                        json.dumps(analysis["tickers"], ensure_ascii=False),
                        json.dumps(analysis["tags"], ensure_ascii=False),
                        pub_dt,
                        now_iso,
                    ),
                )

        if conn.execute("SELECT COUNT(*) AS c FROM archives").fetchone()["c"] == 0:
            for idx, a in enumerate(SEED_ARCHIVES):
                ts = (datetime.now(timezone.utc) - timedelta(days=idx * 3 + 1)).isoformat()
                conn.execute(
                    """
                    INSERT INTO archives
                    (title, category, tickers, tags, conviction, stance, target_price, entry_price,
                     summary, content, source_url, news_id, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?)
                    """,
                    (
                        a["title"], a["category"],
                        json.dumps(a["tickers"], ensure_ascii=False),
                        json.dumps(a["tags"], ensure_ascii=False),
                        a["conviction"], a["stance"],
                        a["target_price"], a["entry_price"],
                        a["summary"], a["content"], ts, ts,
                    ),
                )

        if conn.execute("SELECT COUNT(*) AS c FROM macro_series").fetchone()["c"] == 0:
            _seed_macro_series(conn)

        if conn.execute("SELECT COUNT(*) AS c FROM economic_events").fetchone()["c"] == 0:
            _seed_economic_events(conn)

        if conn.execute("SELECT COUNT(*) AS c FROM alerts").fetchone()["c"] == 0:
            conn.executemany(
                """
                INSERT INTO alerts (symbol, condition, threshold, note, enabled, created_at)
                VALUES (?, ?, ?, ?, 1, ?)
                """,
                [
                    ("NVDA", "price_above", 155.0, "突破前高阻力位关注放量情况", now_iso),
                    ("^GSPC", "pct_below", -1.5, "标普单日急跌风控预警", now_iso),
                    ("GC=F", "price_above", 2820.0, "黄金再创阶段新高观察", now_iso),
                    ("000001.SS", "price_below", 3350.0, "上证回踩关键支撑位", now_iso),
                ],
            )

        if conn.execute("SELECT COUNT(*) AS c FROM settings").fetchone()["c"] == 0:
            set_setting(conn, "collector_enabled", "true")
            set_setting(conn, "collector_interval_sec", "180")
            set_setting(conn, "color_scheme", "intl")  # intl: green up / red down; cn: red up / green down
            set_setting(conn, "last_sync_at", now_iso)
            set_setting(conn, "data_mode", "hybrid")

        if conn.execute("SELECT COUNT(*) AS c FROM collector_logs").fetchone()["c"] == 0:
            conn.execute(
                """
                INSERT INTO collector_logs (job_type, status, message, items_processed, duration_ms, created_at)
                VALUES ('bootstrap', 'ok', '已初始化基准行情、历史K线、宏观曲线与初始资讯档案（联网后可自动切换为实时源）', ?, 120, ?)
                """,
                (len(SYMBOLS_SEED) + len(SEED_NEWS), now_iso),
            )


def _seed_macro_series(conn) -> None:
    # Monthly macro data over 24 months ending current month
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
        ("US_CPI_YOY", "美国 CPI 同比", "%", "US",
         [3.4, 3.2, 3.5, 3.4, 3.3, 3.0, 2.9, 2.6, 2.5, 2.6, 2.7, 2.8, 2.7, 2.6, 2.5, 2.4, 2.5, 2.4, 2.3, 2.4, 2.3, 2.2, 2.3, 2.2]),
        ("FED_FUNDS", "联邦基金利率", "%", "US",
         [5.33, 5.33, 5.33, 5.33, 5.33, 5.33, 5.08, 4.83, 4.58, 4.58, 4.33, 4.33, 4.33, 4.08, 4.08, 3.83, 3.83, 3.83, 3.58, 3.58, 3.58, 3.33, 3.33, 3.33]),
        ("US_10Y", "10年美债收益率", "%", "US",
         [4.12, 4.25, 4.48, 4.52, 4.36, 4.21, 3.92, 3.78, 4.08, 4.35, 4.42, 4.56, 4.48, 4.38, 4.29, 4.22, 4.34, 4.41, 4.32, 4.28, 4.19, 4.26, 4.31, 4.24]),
        ("CN_PMI", "中国制造业 PMI", "点", "CN",
         [49.2, 49.1, 50.8, 50.4, 49.5, 49.5, 49.4, 49.1, 49.8, 50.1, 50.3, 50.1, 49.9, 50.2, 50.5, 50.4, 50.1, 50.3, 50.6, 50.8, 50.4, 50.5, 50.7, 50.9]),
        ("CN_10Y", "10年中国国债收益率", "%", "CN",
         [2.48, 2.38, 2.30, 2.28, 2.31, 2.22, 2.18, 2.12, 2.08, 2.04, 1.98, 1.88, 1.82, 1.78, 1.80, 1.85, 1.82, 1.79, 1.76, 1.81, 1.84, 1.88, 1.85, 1.82]),
        ("GOLD_OIL_RATIO", "金油比 (Gold/WTI)", "x", "GLOBAL",
         [27.5, 26.8, 28.1, 28.9, 30.2, 29.8, 31.4, 33.6, 35.1, 36.8, 36.2, 37.0, 38.4, 37.9, 36.5, 37.8, 38.9, 39.2, 38.1, 37.4, 38.0, 38.6, 38.2, 38.5]),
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
        (base + timedelta(days=1), "21:30", "US", "美国初请失业金人数", "medium", None, "21.8万", "22.1万", "关注就业边际走弱风险"),
        (base + timedelta(days=3), "09:30", "CN", "中国官方制造业 PMI", "high", None, "50.8", "50.7", "观察新订单与出口分项"),
        (base + timedelta(days=5), "23:00", "US", "ISM 制造业采购经理人指数", "high", None, "50.2", "49.8", "荣枯线突破影响周期股情绪"),
        (base + timedelta(days=7), "21:30", "US", "美国非农就业报告 (NFP)", "high", None, "18.5万", "17.2万", "美联储政策路径核心锚"),
        (base + timedelta(days=10), "21:30", "US", "美国 CPI / 核心 CPI 同比", "high", None, "2.2%", "2.3%", "关注住房与服务项粘性"),
        (base + timedelta(days=14), "03:00", "US", "FOMC 利率决议与新闻发布会", "high", None, "3.25%", "3.50%", "重点关注点阵图与措辞变化"),
        (base - timedelta(days=2), "09:30", "CN", "中国 LPR 贷款市场报价利率", "medium", "3.00%", "3.00%", "3.00%", "维持不变，符合市场预期"),
        (base - timedelta(days=5), "21:30", "US", "美国核心 PCE 物价指数", "high", "2.4%", "2.5%", "2.5%", "通胀回落略超预期，风险资产偏暖"),
    ]
    conn.executemany(
        """
        INSERT INTO economic_events (event_date, event_time, region, title, importance, actual, forecast, previous, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        [(d.isoformat(), t, r, ti, imp, a, f, p, n) for d, t, r, ti, imp, a, f, p, n in events],
    )
