from __future__ import annotations

import re

BULLISH_TERMS: dict[str, float] = {
    # English
    "surge": 0.65, "surges": 0.65, "rally": 0.6, "rallies": 0.6, "soar": 0.7, "soars": 0.7,
    "beat": 0.55, "beats": 0.55, "outperform": 0.55, "upgrade": 0.55, "upgraded": 0.55,
    "record high": 0.75, "all-time high": 0.75, "bullish": 0.7, "growth": 0.35, "boost": 0.45,
    "gain": 0.35, "gains": 0.35, "jump": 0.5, "jumps": 0.5, "optimism": 0.5, "rebound": 0.5,
    "rate cut": 0.55, "dovish": 0.5, "breakout": 0.55, "strong demand": 0.6, "profit rises": 0.6,
    "revenue climbs": 0.55, "buyback": 0.45, "expansion": 0.35, "recovery": 0.45,
    # Chinese
    "大涨": 0.7, "飙升": 0.75, "暴涨": 0.8, "创新高": 0.75, "利好": 0.65, "超预期": 0.7,
    "上调": 0.5, "增持": 0.5, "回购": 0.45, "反弹": 0.45, "走强": 0.5, "回暖": 0.45,
    "突破": 0.5, "降息": 0.55, "宽松": 0.45, "看多": 0.65, "复苏": 0.45, "盈利增长": 0.6,
    "业绩大增": 0.7, "净流入": 0.5, "领涨": 0.55, "提振": 0.45, "加速扩张": 0.5,
}

BEARISH_TERMS: dict[str, float] = {
    # English
    "plunge": -0.75, "plunges": -0.75, "crash": -0.85, "slump": -0.65, "slumps": -0.65,
    "drop": -0.4, "drops": -0.4, "fall": -0.35, "falls": -0.35, "miss": -0.55, "misses": -0.55,
    "downgrade": -0.6, "downgraded": -0.6, "bearish": -0.7, "recession": -0.75, "selloff": -0.7,
    "sell-off": -0.7, "tariff": -0.45, "tariffs": -0.45, "hawkish": -0.5, "rate hike": -0.6,
    "inflation fears": -0.6, "layoffs": -0.5, "warning": -0.45, "risk": -0.25, "tumble": -0.65,
    "tumbles": -0.65, "weak": -0.4, "decline": -0.35, "loss": -0.4, "losses": -0.4,
    "investigation": -0.45, "lawsuit": -0.4, "default": -0.7, "slowdown": -0.5,
    # Chinese
    "大跌": -0.7, "暴跌": -0.85, "重挫": -0.75, "跳水": -0.7, "利空": -0.65, "不及预期": -0.65,
    "下调": -0.5, "减持": -0.5, "承压": -0.45, "回调": -0.4, "走弱": -0.45, "下滑": -0.45,
    "加息": -0.55, "紧缩": -0.45, "看空": -0.65, "衰退": -0.75, "通胀反弹": -0.55, "制裁": -0.6,
    "关税": -0.45, "净流出": -0.5, "领跌": -0.55, "亏损": -0.55, "违约": -0.75, "警告": -0.45,
    "下行": -0.4, "跌破": -0.55,
}

TICKER_PATTERNS: dict[str, list[str]] = {
    "NVDA": ["nvidia", "nvda", "英伟达"],
    "AAPL": ["apple", "aapl", "苹果", "iphone"],
    "MSFT": ["microsoft", "msft", "微软", "azure"],
    "GOOGL": ["google", "alphabet", "googl", "谷歌", "gemini"],
    "AMZN": ["amazon", "amzn", "亚马逊", "aws"],
    "META": ["meta", "facebook", "扎克伯格"],
    "TSLA": ["tesla", "tsla", "特斯拉", "elon musk", "马斯克"],
    "TSM": ["tsmc", "tsm", "台积电"],
    "BABA": ["alibaba", "baba", "阿里巴巴", "阿里"],
    "0700.HK": ["tencent", "腾讯", "0700"],
    "9988.HK": ["9988", "阿里港股"],
    "600519.SS": ["茅台", "moutai", "600519"],
    "300750.SZ": ["宁德时代", "catl", "300750"],
    "^GSPC": ["s&p 500", "s&p500", "标普500", "标普"],
    "^IXIC": ["nasdaq", "纳斯达克", "纳指"],
    "^DJI": ["dow jones", "道琼斯", "道指"],
    "000001.SS": ["上证", "a股", "沪指", "shanghai composite"],
    "^HSI": ["hang seng", "恒生", "港股"],
    "GC=F": ["gold", "黄金", "金价"],
    "CL=F": ["crude", "oil", "原油", "油价", "brent", "wti"],
    "BTC-USD": ["bitcoin", "btc", "比特币", "加密"],
    "DX-Y.NYB": ["dollar index", "dxy", "美元指数", "美元走"],
    "^TNX": ["treasury", "10-year", "美债", "收益率"],
}

CATEGORY_RULES: list[tuple[str, list[str]]] = [
    ("macro", ["fed", "fomc", "cpi", "ppi", "gdp", "pmi", "inflation", "interest rate", "central bank", "央行", "美联储", "降息", "加息", "通胀", "非农", "利率", "宏观", "财政", "汇率"]),
    ("earnings", ["earnings", "revenue", "profit", "guidance", "quarter", "q1", "q2", "q3", "q4", "eps", "财报", "业绩", "营收", "利润", "指引", "季报"]),
    ("tech", ["ai", "chip", "semiconductor", "gpu", "llm", "cloud", "model", "机器人", "半导体", "芯片", "人工智能", "大模型", "算力", "科技"]),
    ("commodity", ["gold", "oil", "crude", "copper", "opec", "黄金", "原油", "白银", "有色", "铜", "大宗商品", "天然气"]),
    ("crypto", ["bitcoin", "btc", "ethereum", "eth", "crypto", "etf", "比特币", "以太坊", "加密货币"]),
    ("policy", ["tariff", "sanction", "regulation", "policy", "stimulus", "关税", "政策", "刺激", "监管", "法案", "制裁"]),
]


def analyze_news_item(title: str, summary: str = "") -> dict[str, object]:
    text = f"{title} {summary}".lower()

    score = 0.0
    hits = 0
    for term, weight in BULLISH_TERMS.items():
        if term in text:
            score += weight
            hits += 1
    for term, weight in BEARISH_TERMS.items():
        if term in text:
            score += weight
            hits += 1

    if hits > 0:
        # Soft clamp to [-1, 1]
        norm = max(-1.0, min(1.0, score / (1.0 + 0.35 * max(0, hits - 1))))
    else:
        norm = 0.0

    norm = round(norm, 2)
    if norm >= 0.18:
        label = "bullish"
    elif norm <= -0.18:
        label = "bearish"
    else:
        label = "neutral"

    tickers: list[str] = []
    for ticker, kws in TICKER_PATTERNS.items():
        if any(kw in text for kw in kws):
            tickers.append(ticker)

    tags: list[str] = []
    category = "market"
    for cat, kws in CATEGORY_RULES:
        if any(kw in text for kw in kws):
            if category == "market":
                category = cat
            tag_map = {
                "macro": "宏观政策",
                "earnings": "财报业绩",
                "tech": "AI科技",
                "commodity": "大宗商品",
                "crypto": "数字资产",
                "policy": "监管贸易",
            }
            tags.append(tag_map.get(cat, cat))

    if not tags:
        tags.append("市场动态")

    # Deduplicate preserve order
    tags = list(dict.fromkeys(tags))[:4]
    tickers = tickers[:5]

    return {
        "sentiment_label": label,
        "sentiment_score": norm,
        "tickers": tickers,
        "tags": tags,
        "category": category,
    }


def strip_html(raw: str) -> str:
    if not raw:
        return ""
    cleaned = re.sub(r"<[^>]+>", " ", raw)
    cleaned = re.sub(r"\s+", " ", cleaned)
    return cleaned.strip()
