from __future__ import annotations

import math
from typing import Any


def sma(values: list[float], period: int) -> list[float | None]:
    result: list[float | None] = [None] * len(values)
    if period <= 0 or len(values) < period:
        return result
    window_sum = sum(values[:period])
    result[period - 1] = round(window_sum / period, 4)
    for i in range(period, len(values)):
        window_sum += values[i] - values[i - period]
        result[i] = round(window_sum / period, 4)
    return result


def ema(values: list[float], period: int) -> list[float | None]:
    result: list[float | None] = [None] * len(values)
    if period <= 0 or len(values) < period:
        return result
    k = 2.0 / (period + 1)
    prev = sum(values[:period]) / period
    result[period - 1] = round(prev, 4)
    for i in range(period, len(values)):
        prev = values[i] * k + prev * (1.0 - k)
        result[i] = round(prev, 4)
    return result


def rsi(closes: list[float], period: int = 14) -> list[float | None]:
    result: list[float | None] = [None] * len(closes)
    if len(closes) <= period:
        return result
    gains: list[float] = []
    losses: list[float] = []
    for i in range(1, period + 1):
        delta = closes[i] - closes[i - 1]
        gains.append(max(delta, 0.0))
        losses.append(max(-delta, 0.0))
    avg_gain = sum(gains) / period
    avg_loss = sum(losses) / period
    rs = avg_gain / avg_loss if avg_loss != 0 else 100.0
    result[period] = round(100.0 - (100.0 / (1.0 + rs)), 2)

    for i in range(period + 1, len(closes)):
        delta = closes[i] - closes[i - 1]
        gain = max(delta, 0.0)
        loss = max(-delta, 0.0)
        avg_gain = (avg_gain * (period - 1) + gain) / period
        avg_loss = (avg_loss * (period - 1) + loss) / period
        if avg_loss == 0:
            result[i] = 100.0
        else:
            rs = avg_gain / avg_loss
            result[i] = round(100.0 - (100.0 / (1.0 + rs)), 2)
    return result


def macd(
    closes: list[float], fast: int = 12, slow: int = 26, signal_period: int = 9
) -> tuple[list[float | None], list[float | None], list[float | None]]:
    n = len(closes)
    ema_fast = ema(closes, fast)
    ema_slow = ema(closes, slow)
    macd_line: list[float | None] = [None] * n
    for i in range(n):
        if ema_fast[i] is not None and ema_slow[i] is not None:
            macd_line[i] = round(ema_fast[i] - ema_slow[i], 4)

    valid_indices = [i for i, v in enumerate(macd_line) if v is not None]
    valid_vals = [macd_line[i] for i in valid_indices if macd_line[i] is not None]
    sig_vals = ema(valid_vals, signal_period)
    signal_line: list[float | None] = [None] * n
    histogram: list[float | None] = [None] * n
    for idx_pos, bar_idx in enumerate(valid_indices):
        sv = sig_vals[idx_pos]
        mv = macd_line[bar_idx]
        signal_line[bar_idx] = sv
        if sv is not None and mv is not None:
            histogram[bar_idx] = round(mv - sv, 4)
    return macd_line, signal_line, histogram


def bollinger_bands(
    closes: list[float], period: int = 20, num_std: float = 2.0
) -> tuple[list[float | None], list[float | None], list[float | None]]:
    n = len(closes)
    upper: list[float | None] = [None] * n
    middle: list[float | None] = [None] * n
    lower: list[float | None] = [None] * n
    if n < period:
        return upper, middle, lower
    for i in range(period - 1, n):
        window = closes[i - period + 1 : i + 1]
        mean = sum(window) / period
        variance = sum((x - mean) ** 2 for x in window) / period
        std = math.sqrt(variance)
        middle[i] = round(mean, 4)
        upper[i] = round(mean + num_std * std, 4)
        lower[i] = round(mean - num_std * std, 4)
    return upper, middle, lower


def compute_indicators(bars: list[dict[str, Any]]) -> dict[str, Any]:
    if not bars:
        return {"bars": [], "summary": None}

    closes = [float(b["close"]) for b in bars]
    highs = [float(b["high"]) for b in bars]
    lows = [float(b["low"]) for b in bars]

    ma5 = sma(closes, 5)
    ma20 = sma(closes, 20)
    ma60 = sma(closes, 60)
    rsi14 = rsi(closes, 14)
    macd_line, signal_line, macd_hist = macd(closes)
    bb_upper, bb_mid, bb_lower = bollinger_bands(closes, 20, 2.0)

    enriched: list[dict[str, Any]] = []
    for i, b in enumerate(bars):
        enriched.append(
            {
                "date": b["date"],
                "open": round(float(b["open"]), 4),
                "high": round(float(b["high"]), 4),
                "low": round(float(b["low"]), 4),
                "close": round(float(b["close"]), 4),
                "volume": float(b["volume"]),
                "ma5": ma5[i],
                "ma20": ma20[i],
                "ma60": ma60[i],
                "rsi14": rsi14[i],
                "macd": macd_line[i],
                "macd_signal": signal_line[i],
                "macd_hist": macd_hist[i],
                "bb_upper": bb_upper[i],
                "bb_mid": bb_mid[i],
                "bb_lower": bb_lower[i],
            }
        )

    last = closes[-1]
    last_ma5 = ma5[-1]
    last_ma20 = ma20[-1]
    last_ma60 = ma60[-1]
    last_rsi = rsi14[-1]
    last_macd = macd_line[-1]
    last_sig = signal_line[-1]
    last_hist = macd_hist[-1]
    last_bb_u = bb_upper[-1]
    last_bb_l = bb_lower[-1]

    # Volatility (annualized from daily log returns)
    log_rets: list[float] = []
    for i in range(1, len(closes)):
        if closes[i - 1] > 0 and closes[i] > 0:
            log_rets.append(math.log(closes[i] / closes[i - 1]))
    recent_rets = log_rets[-60:] if len(log_rets) >= 60 else log_rets
    if len(recent_rets) > 1:
        mean_r = sum(recent_rets) / len(recent_rets)
        var_r = sum((r - mean_r) ** 2 for r in recent_rets) / (len(recent_rets) - 1)
        ann_vol = round(math.sqrt(var_r * 252) * 100.0, 2)
    else:
        ann_vol = 0.0

    # Max drawdown
    peak = closes[0]
    max_dd = 0.0
    for c in closes:
        if c > peak:
            peak = c
        if peak > 0:
            dd = (c - peak) / peak * 100.0
            if dd < max_dd:
                max_dd = dd

    # Composite signal score (-100 to +100)
    score = 0
    signals: list[dict[str, str]] = []

    if last_ma20 is not None:
        if last > last_ma20:
            score += 20
            signals.append({"name": "MA20 趋势", "value": f"{last_ma20:.2f}", "stance": "bullish", "note": "价格位于20日均线上方"})
        else:
            score -= 20
            signals.append({"name": "MA20 趋势", "value": f"{last_ma20:.2f}", "stance": "bearish", "note": "价格位于20日均线下方"})

    if last_ma5 is not None and last_ma20 is not None:
        if last_ma5 > last_ma20:
            score += 18
            signals.append({"name": "短线均线", "value": f"MA5 {last_ma5:.2f}", "stance": "bullish", "note": "MA5 金叉位于 MA20 上方"})
        else:
            score -= 18
            signals.append({"name": "短线均线", "value": f"MA5 {last_ma5:.2f}", "stance": "bearish", "note": "MA5 死叉位于 MA20 下方"})

    if last_ma60 is not None:
        if last > last_ma60:
            score += 16
            signals.append({"name": "MA60 生命线", "value": f"{last_ma60:.2f}", "stance": "bullish", "note": "中期多头格局保持"})
        else:
            score -= 16
            signals.append({"name": "MA60 生命线", "value": f"{last_ma60:.2f}", "stance": "bearish", "note": "中期承压运行"})

    if last_rsi is not None:
        if last_rsi < 32:
            score += 20
            signals.append({"name": "RSI(14)", "value": f"{last_rsi:.1f}", "stance": "bullish", "note": "处于超卖区，关注反弹"})
        elif last_rsi > 72:
            score -= 15
            signals.append({"name": "RSI(14)", "value": f"{last_rsi:.1f}", "stance": "bearish", "note": "处于超买区，注意回调风险"})
        elif last_rsi >= 52:
            score += 12
            signals.append({"name": "RSI(14)", "value": f"{last_rsi:.1f}", "stance": "bullish", "note": "动能温和偏强"})
        elif last_rsi <= 48:
            score -= 10
            signals.append({"name": "RSI(14)", "value": f"{last_rsi:.1f}", "stance": "bearish", "note": "动能偏弱"})
        else:
            signals.append({"name": "RSI(14)", "value": f"{last_rsi:.1f}", "stance": "neutral", "note": "震荡均衡区"})

    if last_macd is not None and last_sig is not None:
        if last_macd > last_sig:
            score += 20
            signals.append({"name": "MACD 动能", "value": f"{last_hist:+.2f}" if last_hist is not None else "—", "stance": "bullish", "note": "快线在慢线上方"})
        else:
            score -= 20
            signals.append({"name": "MACD 动能", "value": f"{last_hist:+.2f}" if last_hist is not None else "—", "stance": "bearish", "note": "快线在慢线下方"})

    if last_bb_u is not None and last_bb_l is not None:
        bb_pos = (last - last_bb_l) / (last_bb_u - last_bb_l) if last_bb_u != last_bb_l else 0.5
        if bb_pos > 0.9:
            signals.append({"name": "布林带位置", "value": f"{bb_pos * 100:.0f}%", "stance": "bearish", "note": "触及上轨，短线偏热"})
        elif bb_pos < 0.12:
            signals.append({"name": "布林带位置", "value": f"{bb_pos * 100:.0f}%", "stance": "bullish", "note": "触及下轨，关注支撑"})
        else:
            signals.append({"name": "布林带位置", "value": f"{bb_pos * 100:.0f}%", "stance": "neutral", "note": "通道内正常运行"})

    score = max(-100, min(100, score))
    if score >= 50:
        rating = "强烈看多"
        rating_key = "strong_buy"
    elif score >= 18:
        rating = "偏多"
        rating_key = "buy"
    elif score <= -50:
        rating = "强烈看空"
        rating_key = "strong_sell"
    elif score <= -18:
        rating = "偏空"
        rating_key = "sell"
    else:
        rating = "中性"
        rating_key = "neutral"

    # Pivot support/resistance based on last 20 bars
    recent_h = max(highs[-20:])
    recent_l = min(lows[-20:])
    pivot = (recent_h + recent_l + last) / 3.0
    r1 = round(2 * pivot - recent_l, 4)
    s1 = round(2 * pivot - recent_h, 4)

    # Returns across horizons
    def ret(days: int) -> float | None:
        if len(closes) <= days or closes[-1 - days] == 0:
            return None
        return round((closes[-1] - closes[-1 - days]) / closes[-1 - days] * 100.0, 2)

    return {
        "bars": enriched,
        "summary": {
            "score": score,
            "rating": rating,
            "rating_key": rating_key,
            "rsi14": last_rsi,
            "ma5": last_ma5,
            "ma20": last_ma20,
            "ma60": last_ma60,
            "macd": last_macd,
            "macd_signal": last_sig,
            "macd_hist": last_hist,
            "annualized_vol": ann_vol,
            "max_drawdown": round(max_dd, 2),
            "support_s1": s1,
            "resistance_r1": r1,
            "range_high": round(recent_h, 4),
            "range_low": round(recent_l, 4),
            "ret_5d": ret(5),
            "ret_20d": ret(20),
            "ret_60d": ret(60),
            "ret_120d": ret(120),
            "ret_250d": ret(min(250, len(closes) - 1)),
            "signals": signals,
        },
    }
