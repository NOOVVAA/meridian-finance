import React, { useEffect, useState } from 'react'
import { GitCompareArrows, Plus, X } from 'lucide-react'
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { api } from '../services/api'
import type { CompareResponse, QuoteItem } from '../types/finance'
import { fmtPct } from '../utils/format'

interface ComparePageProps {
  quotes: QuoteItem[]
  onJumpToSymbol: (sym: string) => void
}

const LINE_COLORS = ['#3b82f6', '#10b981', '#f59e0b', '#a855f7', '#f43f5e', '#06b6d4', '#eab308', '#ec4899']

const PRESETS: { label: string; symbols: string[] }[] = [
  { label: 'A股宽基指数', symbols: ['000001.SS', '399001.SZ', '399006.SZ', '000688.SS', '000300.SS'] },
  { label: 'AI与半导体龙头', symbols: ['688981.SS', '688256.SS', '688041.SS', '300308.SZ', '601138.SS'] },
  { label: '红利防守组合', symbols: ['600900.SS', '601088.SS', '600938.SS', '600036.SS', '601398.SS'] },
  { label: '消费与新能源核心', symbols: ['600519.SS', '000858.SZ', '300750.SZ', '002594.SZ', '300274.SZ'] },
]

function corrColor(val: number | null): { bg: string; text: string } {
  if (val === null) return { bg: 'rgba(30,38,54,0.4)', text: '#64748b' }
  if (val >= 0.7) return { bg: 'rgba(16, 185, 129, 0.55)', text: '#ecfdf5' }
  if (val >= 0.35) return { bg: 'rgba(16, 185, 129, 0.25)', text: '#d1fae5' }
  if (val > -0.2) return { bg: 'rgba(51, 65, 85, 0.35)', text: '#cbd5e1' }
  if (val > -0.5) return { bg: 'rgba(239, 68, 68, 0.25)', text: '#fee2e2' }
  return { bg: 'rgba(239, 68, 68, 0.5)', text: '#fef2f2' }
}

export const ComparePage: React.FC<ComparePageProps> = ({ quotes, onJumpToSymbol }) => {
  const [selected, setSelected] = useState<string[]>(PRESETS[0].symbols)
  const [rangeKey, setRangeKey] = useState('6M')
  const [data, setData] = useState<CompareResponse | null>(null)
  const [pickSym, setPickSym] = useState('')
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (selected.length === 0) return
    let active = true
    setLoading(true)
    api
      .compareAssets(selected, rangeKey)
      .then((res) => {
        if (active) setData(res)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [selected, rangeKey])

  const addSymbol = () => {
    if (!pickSym || selected.includes(pickSym) || selected.length >= 8) return
    setSelected([...selected, pickSym])
    setPickSym('')
  }

  const removeSymbol = (sym: string) => {
    if (selected.length <= 1) return
    setSelected(selected.filter((s) => s !== sym))
  }

  const nameOf = (sym: string) => quotes.find((q) => q.symbol === sym)?.name_zh ?? sym

  return (
    <div className="space-y-4">
      {/* Control Strip */}
      <div className="term-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs font-semibold text-slate-300 inline-flex items-center gap-1.5">
              <GitCompareArrows className="h-4 w-4 text-blue-400" /> 预设组合：
            </span>
            {PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => setSelected(p.symbols)}
                className="rounded-md border border-[#243045] bg-[#141a26] px-2.5 py-1 text-xs text-slate-300 hover:border-blue-500/50 hover:text-blue-300 transition-colors"
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1">
              <select
                value={pickSym}
                onChange={(e) => setPickSym(e.target.value)}
                className="rounded-lg border border-[#243045] bg-[#0b0e14] px-2.5 py-1 text-xs text-slate-200 outline-none"
              >
                <option value="">+ 添加对比标的...</option>
                {quotes
                  .filter((q) => !selected.includes(q.symbol))
                  .map((q) => (
                    <option key={q.symbol} value={q.symbol}>
                      {q.symbol} {q.name_zh}
                    </option>
                  ))}
              </select>
              <button
                type="button"
                onClick={addSymbol}
                disabled={!pickSym || selected.length >= 8}
                className="rounded-lg bg-blue-600/80 p-1.5 text-white hover:bg-blue-500 disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="flex rounded-md border border-[#1E2636] bg-[#0D121A] p-0.5 text-[11px] font-mono">
              {['1M', '3M', '6M', '1Y'].map((rk) => (
                <button
                  key={rk}
                  type="button"
                  onClick={() => setRangeKey(rk)}
                  className={`rounded px-2 py-0.5 ${rangeKey === rk ? 'bg-blue-600/80 text-white' : 'text-slate-400 hover:text-slate-200'}`}
                >
                  {rk}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Selected Chips */}
        <div className="flex flex-wrap items-center gap-2">
          {selected.map((sym, i) => (
            <span
              key={sym}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#243045] bg-[#0e131d] px-2.5 py-1 text-[11px] text-slate-200"
            >
              <span className="h-2 w-2 rounded-full" style={{ background: LINE_COLORS[i % LINE_COLORS.length] }} />
              <span className="font-medium">{nameOf(sym)}</span>
              <span className="font-mono text-[10px] text-slate-500">{sym}</span>
              {selected.length > 1 && (
                <button
                  type="button"
                  onClick={() => removeSymbol(sym)}
                  className="ml-0.5 text-slate-500 hover:text-rose-400"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </span>
          ))}
          <span className="text-[10px] text-slate-500">最多支持同时对比 8 个标的</span>
        </div>
      </div>

      {/* Normalized Rebased Performance Chart */}
      <div className="term-card p-4">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h2 className="text-xs font-semibold text-slate-200 tracking-wide">归一化相对收益曲线（期初基准 = 100）</h2>
            <p className="mt-0.5 text-[11px] text-slate-500">消除价格量级差异，直观对比不同市场、行业与资产类别的阶段强弱</p>
          </div>
          {loading && <span className="text-[11px] text-blue-400">计算中...</span>}
        </div>
        <div className="h-[340px] w-full">
          {data && data.series.length > 0 ? (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data.series} margin={{ top: 10, right: 16, left: -10, bottom: 0 }}>
                <CartesianGrid stroke="#1e2636" strokeDasharray="3 3" strokeOpacity={0.6} />
                <XAxis dataKey="date" tick={{ fill: '#64748b', fontSize: 10 }} minTickGap={36} stroke="#1e2636" />
                <YAxis domain={['auto', 'auto']} tick={{ fill: '#64748b', fontSize: 10 }} stroke="#1e2636" />
                <ReferenceLine y={100} stroke="#475569" strokeDasharray="4 4" />
                <Tooltip
                  contentStyle={{ background: '#0f141e', border: '1px solid #2a364d', borderRadius: 10, fontSize: 11 }}
                  labelStyle={{ color: '#94a3b8', marginBottom: 4 }}
                  formatter={(value: unknown, name: string) => [`${Number(value).toFixed(2)} (${Number(value) >= 100 ? '+' : ''}${(Number(value) - 100).toFixed(2)}%)`, nameOf(name)]}
                />
                {selected.map((sym, i) => (
                  <Line
                    key={sym}
                    type="monotone"
                    dataKey={sym}
                    name={sym}
                    stroke={LINE_COLORS[i % LINE_COLORS.length]}
                    strokeWidth={2}
                    dot={false}
                    connectNulls
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          ) : (
            <div className="flex h-full items-center justify-center text-xs text-slate-500">暂无足够历史数据进行对比</div>
          )}
        </div>
      </div>

      {/* Bottom Split: Risk-Return Table + Correlation Heatmap */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="term-card overflow-hidden xl:col-span-7">
          <div className="border-b border-[#1E2636] px-4 py-3">
            <h3 className="text-xs font-semibold text-slate-200">量化风险收益对比表（无风险利率基准 3.5%）</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0d121a] text-[10px] uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">标的</th>
                  <th className="px-3 py-2.5 text-right">区间收益</th>
                  <th className="px-3 py-2.5 text-right">年化收益</th>
                  <th className="px-3 py-2.5 text-right">年化波动</th>
                  <th className="px-3 py-2.5 text-right">夏普比率</th>
                  <th className="px-3 py-2.5 text-right">最大回撤</th>
                  <th className="px-3 py-2.5 text-right">Beta(标普)</th>
                  <th className="px-3 py-2.5 text-right">日胜率</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#182030]">
                {(data?.metrics ?? []).map((m, i) => (
                  <tr
                    key={m.symbol}
                    onClick={() => onJumpToSymbol(m.symbol)}
                    className="cursor-pointer hover:bg-[#151d2c] transition-colors"
                  >
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-2">
                        <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ background: LINE_COLORS[i % LINE_COLORS.length] }} />
                        <div>
                          <div className="font-medium text-slate-100">{m.name_zh}</div>
                          <div className="font-mono text-[10px] text-slate-500">{m.symbol}</div>
                        </div>
                      </div>
                    </td>
                    <td className={`px-3 py-2.5 text-right font-mono font-semibold tabular ${m.total_return >= 0 ? 'text-up' : 'text-down'}`}>
                      {fmtPct(m.total_return)}
                    </td>
                    <td className={`px-3 py-2.5 text-right font-mono tabular ${m.annualized_return >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
                      {fmtPct(m.annualized_return)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular text-slate-300">{m.annualized_vol.toFixed(1)}%</td>
                    <td className={`px-3 py-2.5 text-right font-mono font-semibold tabular ${m.sharpe >= 1 ? 'text-emerald-400' : m.sharpe >= 0 ? 'text-amber-300' : 'text-rose-400'}`}>
                      {m.sharpe.toFixed(2)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular text-rose-300">{m.max_drawdown.toFixed(1)}%</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular text-slate-300">{m.beta !== null ? m.beta.toFixed(2) : '—'}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular text-slate-400">{m.win_rate.toFixed(1)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Correlation Matrix */}
        <div className="term-card p-4 xl:col-span-5">
          <div className="mb-3">
            <h3 className="text-xs font-semibold text-slate-200">日对数收益率相关性矩阵</h3>
            <p className="mt-0.5 text-[10px] text-slate-500">+1 同涨同跌（绿色）· 0 独立不相关 · -1 负相关对冲（红色）</p>
          </div>
          {data && data.correlation.symbols.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full border-separate border-spacing-1 text-[10px]">
                <thead>
                  <tr>
                    <th className="w-16" />
                    {data.correlation.symbols.map((s) => (
                      <th key={s.symbol} className="truncate px-1 py-1 text-center font-medium text-slate-400 max-w-[54px]" title={s.name_zh}>
                        {s.name_zh.slice(0, 4)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.correlation.symbols.map((rowSym, rIdx) => (
                    <tr key={rowSym.symbol}>
                      <td className="pr-1 text-right font-medium text-slate-300 truncate max-w-[66px]" title={rowSym.name_zh}>
                        {rowSym.name_zh.slice(0, 4)}
                      </td>
                      {data.correlation.matrix[rIdx].map((val, cIdx) => {
                        const st = corrColor(val)
                        return (
                          <td
                            key={cIdx}
                            style={{ backgroundColor: st.bg, color: st.text }}
                            className="rounded py-2 text-center font-mono font-semibold tabular"
                          >
                            {val !== null ? val.toFixed(2) : '—'}
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="py-12 text-center text-xs text-slate-500">暂无相关性数据</div>
          )}
        </div>
      </div>
    </div>
  )
}
