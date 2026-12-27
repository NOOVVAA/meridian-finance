import React, { useEffect, useMemo, useState } from 'react'
import {
  Activity,
  BarChart3,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import {
  Bar,
  BarChart,
  Cell,
  ComposedChart,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { api } from '../services/api'
import type { ChartResponse, ColorScheme, QuoteItem, SectorItem } from '../types/finance'
import {
  fmtCapB,
  fmtNum,
  fmtPct,
  fmtPrice,
  fmtVolume,
  getTrendColors,
  regionLabel,
  relTimeZh,
  sourceMeta,
} from '../utils/format'
import { SectorHeatmap } from '../components/SectorHeatmap'
import { Sparkline } from '../components/Sparkline'
import { TradingChart } from '../components/TradingChart'

interface MarketsPageProps {
  quotes: QuoteItem[]
  sectors: SectorItem[]
  selectedSymbol: string
  onSelectSymbol: (sym: string) => void
  colorScheme: ColorScheme
  onRefreshQuotes: () => void
  onToast: (msg: string, tone?: 'ok' | 'info' | 'err') => void
}

export const MarketsPage: React.FC<MarketsPageProps> = ({
  quotes,
  sectors,
  selectedSymbol,
  onSelectSymbol,
  colorScheme,
  onRefreshQuotes,
  onToast,
}) => {
  const [regionFilter, setRegionFilter] = useState('ALL')
  const [search, setSearch] = useState('')
  const [sortBy, setSortBy] = useState<'sort' | 'change' | 'cap'>('sort')
  const [rangeKey, setRangeKey] = useState('6M')
  const [chartMode, setChartMode] = useState<'candle' | 'area'>('candle')
  const [showMA, setShowMA] = useState(true)
  const [showBB, setShowBB] = useState(false)
  const [subPane, setSubPane] = useState<'rsi' | 'macd'>('rsi')
  const [showHeatmap, setShowHeatmap] = useState(false)
  const [chartData, setChartData] = useState<ChartResponse | null>(null)
  const [addModalOpen, setAddModalOpen] = useState(false)
  const [newSym, setNewSym] = useState({
    symbol: '',
    name: '',
    name_zh: '',
    region: 'US',
    asset_type: 'equity',
    sector: '自定义',
    exchange: 'NASDAQ',
    currency: 'USD',
    market_cap_b: 120,
  })

  const trendColors = getTrendColors(colorScheme)

  useEffect(() => {
    let active = true
    api
      .getChart(selectedSymbol, rangeKey)
      .then((res) => {
        if (active) setChartData(res)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [selectedSymbol, rangeKey])

  const filteredQuotes = useMemo(() => {
    const q = search.trim().toLowerCase()
    const list = quotes.filter((item) => {
      if (regionFilter !== 'ALL' && item.region !== regionFilter) return false
      if (q && !`${item.symbol} ${item.name_zh} ${item.name} ${item.sector}`.toLowerCase().includes(q)) return false
      return true
    })
    if (sortBy === 'change') {
      return [...list].sort((a, b) => (b.change_pct ?? 0) - (a.change_pct ?? 0))
    }
    if (sortBy === 'cap') {
      return [...list].sort((a, b) => (b.market_cap_b ?? 0) - (a.market_cap_b ?? 0))
    }
    return list
  }, [quotes, regionFilter, search, sortBy])

  const handleAddSymbol = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newSym.symbol.trim() || !newSym.name_zh.trim()) {
      onToast('请填写代码与中文名称', 'err')
      return
    }
    try {
      await api.addWatchlist({
        ...newSym,
        name: newSym.name.trim() || newSym.symbol.trim().toUpperCase(),
      })
      onToast(`已添加自选标的 ${newSym.symbol.toUpperCase()}`, 'ok')
      setAddModalOpen(false)
      onSelectSymbol(newSym.symbol.toUpperCase())
      setNewSym({ ...newSym, symbol: '', name: '', name_zh: '' })
      onRefreshQuotes()
    } catch (err) {
      onToast(err instanceof Error ? err.message : '添加失败', 'err')
    }
  }

  const handleRemove = async (sym: string) => {
    try {
      await api.removeWatchlist(sym)
      onToast(`已移出 ${sym}`, 'info')
      onRefreshQuotes()
    } catch {
      onToast('操作失败', 'err')
    }
  }

  const summary = chartData?.summary
  const oscBars = chartData?.bars.slice(-90) ?? []

  return (
    <div className="space-y-4">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {['ALL', 'US', 'CN', 'HK', 'EU', 'JP', 'COMMODITY', 'FX', 'CRYPTO'].map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRegionFilter(r)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                regionFilter === r
                  ? 'bg-blue-600/25 text-blue-300 border border-blue-500/40'
                  : 'bg-[#111620] text-slate-400 border border-[#1e2636] hover:text-slate-200'
              }`}
            >
              {regionLabel(r)}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowHeatmap((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs transition-colors ${
              showHeatmap
                ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                : 'border-[#1e2636] bg-[#111620] text-slate-300 hover:border-[#2e3c55]'
            }`}
          >
            <BarChart3 className="h-3.5 w-3.5" />
            板块热力图
          </button>
          <button
            type="button"
            onClick={() => setAddModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600/90 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500"
          >
            <Plus className="h-3.5 w-3.5" />
            添加自选
          </button>
        </div>
      </div>

      {showHeatmap && (
        <div className="term-card p-4">
          <h3 className="mb-3 text-xs font-semibold text-slate-200">全球行业板块市值加权热力图（点击联动K线）</h3>
          <SectorHeatmap sectors={sectors} colorScheme={colorScheme} onSelectSymbol={onSelectSymbol} />
        </div>
      )}

      {/* Main Split: Chart + Technical Signal Panel */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="term-card p-4 xl:col-span-8">
          {chartData ? (
            <>
              <div className="mb-3 flex flex-wrap items-start justify-between gap-3 border-b border-[#1a2232] pb-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-lg font-bold text-white">{chartData.symbol.name_zh}</h2>
                    <span className="rounded bg-[#1a2232] px-2 py-0.5 font-mono text-xs text-blue-300">
                      {chartData.symbol.symbol}
                    </span>
                    <span className="rounded bg-[#151c29] border border-[#243045] px-1.5 py-0.5 text-[10px] text-slate-400">
                      {chartData.symbol.exchange} · {chartData.symbol.sector}
                    </span>
                    <span className={`rounded border px-1.5 py-0.5 text-[10px] ${sourceMeta(chartData.symbol.data_source).cls}`}>
                      {sourceMeta(chartData.symbol.data_source).label}
                    </span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-baseline gap-3">
                    <span className="font-mono text-2xl font-bold tabular text-white">
                      {fmtPrice(chartData.symbol.price, chartData.symbol.currency)}
                    </span>
                    <span className={`font-mono text-sm font-semibold tabular ${(chartData.symbol.change_pct ?? 0) >= 0 ? 'text-up' : 'text-down'}`}>
                      {(chartData.symbol.change ?? 0) >= 0 ? '+' : ''}
                      {fmtPrice(chartData.symbol.change)} ({fmtPct(chartData.symbol.change_pct)})
                    </span>
                    <span className="text-[11px] text-slate-500 tabular">更新于 {relTimeZh(chartData.symbol.updated_at)}</span>
                  </div>
                </div>

                {/* Chart Controls */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <div className="flex rounded-md border border-[#1E2636] bg-[#0D121A] p-0.5 text-[11px]">
                    {(['candle', 'area'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setChartMode(m)}
                        className={`rounded px-2 py-0.5 ${chartMode === m ? 'bg-[#212c42] text-white' : 'text-slate-400'}`}
                      >
                        {m === 'candle' ? '蜡烛K线' : '面积图'}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowMA((v) => !v)}
                    className={`rounded border px-2 py-1 text-[11px] ${showMA ? 'border-amber-500/40 bg-amber-500/15 text-amber-300' : 'border-[#1E2636] text-slate-400'}`}
                  >
                    均线
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowBB((v) => !v)}
                    className={`rounded border px-2 py-1 text-[11px] ${showBB ? 'border-slate-400/50 bg-slate-500/15 text-slate-200' : 'border-[#1E2636] text-slate-400'}`}
                  >
                    布林带
                  </button>
                  <div className="flex rounded-md border border-[#1E2636] bg-[#0D121A] p-0.5 text-[11px] font-mono">
                    {['1W', '1M', '3M', '6M', '1Y'].map((rk) => (
                      <button
                        key={rk}
                        type="button"
                        onClick={() => setRangeKey(rk)}
                        className={`rounded px-2 py-0.5 ${rangeKey === rk ? 'bg-blue-600/80 text-white' : 'text-slate-400'}`}
                      >
                        {rk}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <TradingChart
                bars={chartData.bars}
                symbol={selectedSymbol}
                colorScheme={colorScheme}
                height={350}
                mode={chartMode}
                showMA={showMA}
                showBB={showBB}
                showVolume
              />

              {/* Sub-pane Oscillator: RSI / MACD */}
              <div className="mt-4 border-t border-[#1a2232] pt-3">
                <div className="mb-2 flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs">
                    <Activity className="h-3.5 w-3.5 text-blue-400" />
                    <span className="font-semibold text-slate-300">副图指标</span>
                    <button
                      type="button"
                      onClick={() => setSubPane('rsi')}
                      className={`rounded px-2 py-0.5 text-[11px] ${subPane === 'rsi' ? 'bg-blue-500/20 text-blue-300' : 'text-slate-400 hover:text-slate-200'}`}
                    >
                      RSI(14)
                    </button>
                    <button
                      type="button"
                      onClick={() => setSubPane('macd')}
                      className={`rounded px-2 py-0.5 text-[11px] ${subPane === 'macd' ? 'bg-blue-500/20 text-blue-300' : 'text-slate-400 hover:text-slate-200'}`}
                    >
                      MACD(12,26,9)
                    </button>
                  </div>
                  <span className="font-mono text-[10px] text-slate-500 tabular">最近 {oscBars.length} 个交易日</span>
                </div>

                <div className="h-[125px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    {subPane === 'rsi' ? (
                      <LineChart data={oscBars} margin={{ top: 4, right: 8, left: -24, bottom: 0 }}>
                        <XAxis dataKey="date" hide />
                        <YAxis domain={[10, 90]} tick={{ fill: '#64748b', fontSize: 10 }} stroke="#1e2636" />
                        <ReferenceLine y={70} stroke="#ef4444" strokeDasharray="3 3" strokeOpacity={0.5} />
                        <ReferenceLine y={30} stroke="#10b981" strokeDasharray="3 3" strokeOpacity={0.5} />
                        <Tooltip
                          contentStyle={{ background: '#111620', border: '1px solid #2a364d', borderRadius: 8, fontSize: 11 }}
                          labelStyle={{ color: '#94a3b8' }}
                        />
                        <Line type="monotone" dataKey="rsi14" name="RSI(14)" stroke="#60a5fa" strokeWidth={1.8} dot={false} connectNulls />
                      </LineChart>
                    ) : (
                      <ComposedChart data={oscBars} margin={{ top: 4, right: 8, left: -24, bottom: 0 }}>
                        <XAxis dataKey="date" hide />
                        <YAxis tick={{ fill: '#64748b', fontSize: 10 }} stroke="#1e2636" />
                        <ReferenceLine y={0} stroke="#334155" />
                        <Tooltip
                          contentStyle={{ background: '#111620', border: '1px solid #2a364d', borderRadius: 8, fontSize: 11 }}
                          labelStyle={{ color: '#94a3b8' }}
                        />
                        <Bar dataKey="macd_hist" name="柱体">
                          {oscBars.map((entry, idx) => (
                            <Cell key={idx} fill={(entry.macd_hist ?? 0) >= 0 ? `${trendColors.up}aa` : `${trendColors.down}aa`} />
                          ))}
                        </Bar>
                        <Line type="monotone" dataKey="macd" name="DIF" stroke="#f59e0b" strokeWidth={1.4} dot={false} connectNulls />
                        <Line type="monotone" dataKey="macd_signal" name="DEA" stroke="#3b82f6" strokeWidth={1.4} dot={false} connectNulls />
                      </ComposedChart>
                    )}
                  </ResponsiveContainer>
                </div>
              </div>
            </>
          ) : (
            <div className="flex h-[500px] items-center justify-center text-xs text-slate-500">正在加载标的图表...</div>
          )}
        </div>

        {/* Right: Technical Signal Scorecard & Fundamentals */}
        <div className="flex flex-col gap-4 xl:col-span-4">
          {summary && chartData && (
            <>
              <div className="term-card p-4">
                <div className="mb-3 flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-slate-200">量化技术信号评分</h3>
                  <span
                    className={`rounded-md px-2 py-0.5 text-xs font-bold ${
                      summary.score >= 18
                        ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                        : summary.score <= -18
                        ? 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                        : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                    }`}
                  >
                    {summary.rating} ({summary.score > 0 ? `+${summary.score}` : summary.score})
                  </span>
                </div>

                {/* Score Meter */}
                <div className="relative h-2.5 w-full rounded-full bg-gradient-to-r from-rose-500/60 via-amber-400/50 to-emerald-500/60">
                  <div
                    className="absolute -top-1 h-4.5 w-2 -translate-x-1/2 rounded-sm bg-white shadow"
                    style={{ left: `${((summary.score + 100) / 200) * 100}%` }}
                  />
                </div>
                <div className="mt-1 flex justify-between text-[10px] text-slate-500">
                  <span>强烈看空</span>
                  <span>中性</span>
                  <span>强烈看多</span>
                </div>

                <div className="mt-3 space-y-1.5">
                  {summary.signals.map((sig) => (
                    <div
                      key={sig.name}
                      className="flex items-center justify-between rounded-lg border border-[#1a2232] bg-[#0e131d] px-2.5 py-1.5 text-[11px]"
                    >
                      <div>
                        <div className="font-medium text-slate-200">{sig.name}</div>
                        <div className="text-[10px] text-slate-500">{sig.note}</div>
                      </div>
                      <div className="text-right font-mono tabular">
                        <div className="text-slate-200">{sig.value}</div>
                        <div className={`text-[10px] ${sig.stance === 'bullish' ? 'text-emerald-400' : sig.stance === 'bearish' ? 'text-rose-400' : 'text-slate-400'}`}>
                          {sig.stance === 'bullish' ? '看多' : sig.stance === 'bearish' ? '看空' : '中性'}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="term-card p-4">
                <h3 className="mb-2.5 text-xs font-semibold text-slate-200">关键点位与估值风险</h3>
                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  {[
                    { k: '阻力位 R1', v: fmtPrice(summary.resistance_r1), cls: 'text-rose-300' },
                    { k: '支撑位 S1', v: fmtPrice(summary.support_s1), cls: 'text-emerald-300' },
                    { k: '年化波动率', v: `${summary.annualized_vol}%`, cls: 'text-slate-200' },
                    { k: '区间最大回撤', v: `${summary.max_drawdown}%`, cls: 'text-amber-300' },
                    { k: '52周最高', v: fmtPrice(chartData.symbol.week52_high), cls: 'text-slate-200' },
                    { k: '52周最低', v: fmtPrice(chartData.symbol.week52_low), cls: 'text-slate-200' },
                    { k: '市盈率 PE', v: chartData.symbol.pe_ratio ? fmtNum(chartData.symbol.pe_ratio, 1) : '—', cls: 'text-slate-200' },
                    { k: '股息率', v: chartData.symbol.dividend_yield ? `${chartData.symbol.dividend_yield}%` : '—', cls: 'text-slate-200' },
                  ].map((m) => (
                    <div key={m.k} className="rounded-lg border border-[#1a2232] bg-[#0e131d] px-2.5 py-2">
                      <div className="text-[10px] text-slate-500">{m.k}</div>
                      <div className={`mt-0.5 font-mono text-xs font-semibold tabular ${m.cls}`}>{m.v}</div>
                    </div>
                  ))}
                </div>

                {/* Horizon returns */}
                <div className="mt-3 grid grid-cols-5 gap-1.5 text-center text-[10px]">
                  {[
                    { k: '5日', v: summary.ret_5d },
                    { k: '20日', v: summary.ret_20d },
                    { k: '60日', v: summary.ret_60d },
                    { k: '120日', v: summary.ret_120d },
                    { k: '1年', v: summary.ret_250d },
                  ].map((hr) => (
                    <div key={hr.k} className="rounded bg-[#0d121a] border border-[#1a2232] py-1.5">
                      <div className="text-slate-500">{hr.k}</div>
                      <div className={`mt-0.5 font-mono font-semibold tabular ${(hr.v ?? 0) >= 0 ? 'text-up' : 'text-down'}`}>
                        {hr.v !== null ? fmtPct(hr.v) : '—'}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
          {chartData && chartData.related_news.length > 0 && (
            <div className="term-card p-4">
              <h3 className="mb-2 text-xs font-semibold text-slate-200">
                {chartData.symbol.name_zh} 相关资讯
              </h3>
              <div className="space-y-2">
                {chartData.related_news.slice(0, 4).map((n) => (
                  <a
                    key={n.id}
                    href={n.url}
                    target="_blank"
                    rel="noreferrer"
                    className="block rounded-lg border border-[#1a2232] bg-[#0e131d] p-2 hover:border-blue-500/40 transition-colors"
                  >
                    <div className="line-clamp-2 text-[11px] font-medium text-slate-200 leading-snug">{n.title}</div>
                    <div className="mt-1 flex items-center justify-between text-[10px] text-slate-500">
                      <span>{n.source}</span>
                      <span className="tabular">{relTimeZh(n.published_at)}</span>
                    </div>
                  </a>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Full Watchlist Table */}
      <div className="term-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1E2636] px-4 py-3">
          <div className="flex items-center gap-2">
            <h3 className="text-xs font-semibold text-slate-200">全球自选监控列表</h3>
            <span className="rounded bg-[#1a2232] px-1.5 py-0.5 font-mono text-[10px] text-slate-400 tabular">
              {filteredQuotes.length}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1.5 rounded-lg border border-[#1E2636] bg-[#0d121a] px-2.5 py-1">
              <Search className="h-3.5 w-3.5 text-slate-500" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="筛选代码/板块..."
                className="w-36 bg-transparent text-xs text-slate-100 placeholder-slate-500 outline-none"
              />
            </div>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'sort' | 'change' | 'cap')}
              className="rounded-lg border border-[#1E2636] bg-[#0d121a] px-2 py-1 text-xs text-slate-300 outline-none"
            >
              <option value="sort">默认排序</option>
              <option value="change">按涨跌幅排序</option>
              <option value="cap">按市值排序</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#0d121a] text-[10px] uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-2.5 font-medium">标的 / 代码</th>
                <th className="px-3 py-2.5 font-medium">市场/板块</th>
                <th className="px-3 py-2.5 font-medium text-right">最新价</th>
                <th className="px-3 py-2.5 font-medium text-right">涨跌幅</th>
                <th className="px-3 py-2.5 font-medium text-center">25日走势</th>
                <th className="px-3 py-2.5 font-medium text-right">成交量</th>
                <th className="px-3 py-2.5 font-medium text-right">估值(PE)</th>
                <th className="px-3 py-2.5 font-medium text-right">市值参考</th>
                <th className="px-3 py-2.5 font-medium text-right">来源</th>
                <th className="px-3 py-2.5 font-medium text-center">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#182030]">
              {filteredQuotes.map((q) => {
                const up = (q.change_pct ?? 0) >= 0
                const isSelected = q.symbol === selectedSymbol
                return (
                  <tr
                    key={q.symbol}
                    onClick={() => onSelectSymbol(q.symbol)}
                    className={`cursor-pointer transition-colors ${
                      isSelected ? 'bg-blue-500/10' : 'hover:bg-[#151d2c]'
                    }`}
                  >
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-slate-100">{q.name_zh}</div>
                      <div className="font-mono text-[10px] text-slate-500">{q.symbol} · {q.exchange}</div>
                    </td>
                    <td className="px-3 py-2.5">
                      <span className="rounded bg-[#1a2232] px-1.5 py-0.5 text-[10px] text-slate-300">
                        {regionLabel(q.region)} · {q.sector}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-semibold tabular text-slate-100">
                      {fmtPrice(q.price, q.currency)}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <span className={`inline-flex rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular ${up ? 'bg-up-soft text-up' : 'bg-down-soft text-down'}`}>
                        {fmtPct(q.change_pct)}
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex justify-center">
                        <Sparkline data={q.sparkline ?? []} color={up ? trendColors.up : trendColors.down} width={68} height={22} />
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular text-slate-400">{fmtVolume(q.volume)}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular text-slate-300">{q.pe_ratio ? fmtNum(q.pe_ratio, 1) : '—'}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular text-slate-400">{fmtCapB(q.market_cap_b)}</td>
                    <td className="px-3 py-2.5 text-right">
                      <span className={`inline-flex rounded border px-1.5 py-0.2 text-[10px] ${sourceMeta(q.data_source).cls}`}>
                        {sourceMeta(q.data_source).label}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-center">
                      {!q.is_index && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            handleRemove(q.symbol)
                          }}
                          title="移出自选"
                          className="rounded p-1 text-slate-500 hover:bg-rose-500/15 hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Watchlist Modal */}
      {addModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm" onClick={() => setAddModalOpen(false)}>
          <form
            onSubmit={handleAddSymbol}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-xl border border-[#2a364d] bg-[#111620] p-5 shadow-2xl space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">添加自选监控标的</h3>
              <button type="button" onClick={() => setAddModalOpen(false)} className="text-slate-400 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-[11px] text-slate-400">支持 Yahoo Finance 代码格式，例如 `AMD`、`AVGO`、`600000.SS`、`002594.SZ`、`1810.HK`。</p>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <label className="block">
                <span className="text-slate-400">标的代码 *</span>
                <input
                  required
                  value={newSym.symbol}
                  onChange={(e) => setNewSym({ ...newSym, symbol: e.target.value })}
                  placeholder="如 AMD"
                  className="mt-1 w-full rounded-lg border border-[#243045] bg-[#0b0e14] px-3 py-1.5 text-white outline-none focus:border-blue-500"
                />
              </label>
              <label className="block">
                <span className="text-slate-400">中文简称 *</span>
                <input
                  required
                  value={newSym.name_zh}
                  onChange={(e) => setNewSym({ ...newSym, name_zh: e.target.value })}
                  placeholder="如 超威半导体"
                  className="mt-1 w-full rounded-lg border border-[#243045] bg-[#0b0e14] px-3 py-1.5 text-white outline-none focus:border-blue-500"
                />
              </label>
              <label className="block">
                <span className="text-slate-400">所属市场</span>
                <select
                  value={newSym.region}
                  onChange={(e) => setNewSym({ ...newSym, region: e.target.value, currency: e.target.value === 'CN' ? 'CNY' : e.target.value === 'HK' ? 'HKD' : 'USD' })}
                  className="mt-1 w-full rounded-lg border border-[#243045] bg-[#0b0e14] px-2.5 py-1.5 text-white outline-none"
                >
                  <option value="US">美股</option>
                  <option value="CN">A股</option>
                  <option value="HK">港股</option>
                  <option value="EU">欧股</option>
                  <option value="JP">日股</option>
                  <option value="CRYPTO">数字资产</option>
                </select>
              </label>
              <label className="block">
                <span className="text-slate-400">行业板块</span>
                <input
                  value={newSym.sector}
                  onChange={(e) => setNewSym({ ...newSym, sector: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-[#243045] bg-[#0b0e14] px-3 py-1.5 text-white outline-none"
                />
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setAddModalOpen(false)} className="rounded-lg border border-[#243045] px-3 py-1.5 text-xs text-slate-300">
                取消
              </button>
              <button type="submit" className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-blue-500">
                确认添加
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
