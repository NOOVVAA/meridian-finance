from __future__ import annotations

import math
from typing import Any


def _log_returns(series: list[tuple[str, float]]) -> dict[str, float]:
    out: dict[str, float] = {}
    for i in range(1, len(series)):
        d_cur, v_cur = series[i]
        _, v_prev = series[i - 1]
        if v_prev > 0 and v_cur > 0:
            out[d_cur] = math.log(v_cur / v_prev)
    return out


def _pearson(xs: list[float], ys: list[float]) -> float | None:
    n = len(xs)
    if n < 5 or n != len(ys):
        return None
    mx = sum(xs) / n
    my = sum(ys) / n
    num = sum((x - mx) * (y - my) for x, y in zip(xs, ys))
    dx = math.sqrt(sum((x - mx) ** 2 for x in xs))
    dy = math.sqrt(sum((y - my) ** 2 for y in ys))
    if dx == 0 or dy == 0:
        return None
    return round(num / (dx * dy), 2)


def compute_comparison(
    symbols_meta: dict[str, dict[str, Any]],
    bars_by_sym: dict[str, list[tuple[str, float]]],
    benchmark_sym: str = "^GSPC",
) -> dict[str, Any]:
    """Compute normalized rebase=100 curves, risk-return metrics, and return correlation matrix."""
    active_syms = [s for s in symbols_meta.keys() if len(bars_by_sym.get(s, [])) >= 5]
    if not active_syms:
        return {"dates": [], "series": [], "metrics": [], "correlation": {"symbols": [], "matrix": []}}

    # Build aligned date union (only dates present in at least 1 active series)
    date_maps: dict[str, dict[str, float]] = {}
    all_dates_set: set[str] = set()
    for s in active_syms:
        dm = {d: c for d, c in bars_by_sym[s]}
        date_maps[s] = dm
        all_dates_set.update(dm.keys())

    # Prefer common dates if enough overlap, else forward-fill from union
    sorted_dates = sorted(all_dates_set)
    series_rows: list[dict[str, Any]] = []
    bases: dict[str, float] = {}
    last_seen: dict[str, float] = {}

    for d in sorted_dates:
        row: dict[str, Any] = {"date": d}
        for s in active_syms:
            val = date_maps[s].get(d)
            if val is not None:
                last_seen[s] = val
            else:
                val = last_seen.get(s)
            if val is not None:
                if s not in bases and val > 0:
                    bases[s] = val
                base = bases.get(s)
                if base and base > 0:
                    row[s] = round((val / base) * 100.0, 2)
        if len(row) > 1:
            series_rows.append(row)

    # Log returns map for correlation & beta
    rets_map: dict[str, dict[str, float]] = {s: _log_returns(bars_by_sym[s]) for s in active_syms}
    bench_rets = rets_map.get(benchmark_sym, {})

    metrics: list[dict[str, Any]] = []
    for s in active_syms:
        pts = bars_by_sym[s]
        closes = [c for _, c in pts]
        total_ret = round(((closes[-1] - closes[0]) / closes[0]) * 100.0, 2) if closes[0] > 0 else 0.0
        n_days = max(1, len(closes) - 1)
        ann_ret = round(((closes[-1] / closes[0]) ** (252.0 / n_days) - 1.0) * 100.0, 2) if closes[0] > 0 else 0.0

        r_vals = list(rets_map[s].values())
        if len(r_vals) > 1:
            mean_r = sum(r_vals) / len(r_vals)
            var_r = sum((r - mean_r) ** 2 for r in r_vals) / (len(r_vals) - 1)
            ann_vol = round(math.sqrt(var_r * 252.0) * 100.0, 2)
            win_rate = round(sum(1 for r in r_vals if r > 0) / len(r_vals) * 100.0, 1)
        else:
            ann_vol = 0.0
            win_rate = 0.0

        # Sharpe ratio assuming 3.5% risk-free rate
        sharpe = round((ann_ret - 3.5) / ann_vol, 2) if ann_vol > 0.1 else 0.0

        peak = closes[0]
        max_dd = 0.0
        for c in closes:
            if c > peak:
                peak = c
            if peak > 0:
                dd = (c - peak) / peak * 100.0
                if dd < max_dd:
                    max_dd = dd

        # Beta vs benchmark
        beta: float | None = None
        if s == benchmark_sym:
            beta = 1.0
        elif bench_rets:
            common = sorted(set(rets_map[s].keys()) & set(bench_rets.keys()))
            if len(common) >= 10:
                xs = [bench_rets[d] for d in common]
                ys = [rets_map[s][d] for d in common]
                mx = sum(xs) / len(xs)
                my = sum(ys) / len(ys)
                cov = sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / (len(xs) - 1)
                var_b = sum((x - mx) ** 2 for x in xs) / (len(xs) - 1)
                if var_b > 0:
                    beta = round(cov / var_b, 2)

        meta = symbols_meta[s]
        metrics.append({
            "symbol": s,
            "name_zh": meta["name_zh"],
            "region": meta["region"],
            "sector": meta["sector"],
            "total_return": total_ret,
            "annualized_return": ann_ret,
            "annualized_vol": ann_vol,
            "sharpe": sharpe,
            "max_drawdown": round(max_dd, 2),
            "win_rate": win_rate,
            "beta": beta,
            "last_price": round(closes[-1], 4),
            "days": len(closes),
        })

    # Correlation matrix across active_syms
    matrix: list[list[float | None]] = []
    for s1 in active_syms:
        row_corr: list[float | None] = []
        for s2 in active_syms:
            if s1 == s2:
                row_corr.append(1.0)
            else:
                common = sorted(set(rets_map[s1].keys()) & set(rets_map[s2].keys()))
                xs = [rets_map[s1][d] for d in common]
                ys = [rets_map[s2][d] for d in common]
                row_corr.append(_pearson(xs, ys))
        matrix.append(row_corr)

    return {
        "series": series_rows,
        "metrics": metrics,
        "correlation": {
            "symbols": [
                {"symbol": s, "name_zh": symbols_meta[s]["name_zh"]}
                for s in active_syms
            ],
            "matrix": matrix,
        },
    }
