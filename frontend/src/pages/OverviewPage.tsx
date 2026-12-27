import React, { useEffect, useState } from 'react'
import {
  ArrowRight,
  Bookmark,
  CalendarClock,
  Flame,
  TrendingDown,
  TrendingUp,
} from 'lucide-react'
import { api } from '../services/api'
import type { ChartResponse, ColorScheme, NavTab, OverviewResponse } from '../types/finance'
import {
  fmtPct,
  fmtPrice,
  getTrendColors,
  regionLabel,
  relTimeZh,
  sentimentMeta,
} from '../utils/format'
import { FearGreedGauge } from '../components/FearGreedGauge'
import { SectorHeatmap } from '../components/SectorHeatmap'
import { Sparkline } from '../components/Sparkline'
import { TradingChart } from '../components/TradingChart'

interface OverviewPageProps {
  overview: OverviewResponse
  colorScheme: ColorScheme
  onJumpToSymbol: (symbol: string) => void
  onNavigate: (tab: NavTab) => void
  onToast: (msg: string, tone?: 'ok' | 'info' | 'err') => void
}

const FEATURED_SYMBOLS = [
  { symbol: '000001.SS', label: '上证指数' },
  { symbol: '399001.SZ', label: '深证成指' },
  { symbol: '399006.SZ', label: '创业板指' },
  { symbol: '000688.SS', label: '科创50' },
  { symbol: '000300.SS', label: '沪深300' },
  { symbol: '600519.SS', label: '贵州茅台' },
]

export const OverviewPage: React.FC<OverviewPageProps> = ({
  overview,
  colorScheme,
  onJumpToSymbol,
  onNavigate,
  onToast,
}) => {
  const [featuredSym, setFeaturedSym] = useState('000001.SS')
  const [rangeKey, setRangeKey] = useState('3M')
  const [chartData, setChartData] = useState<ChartResponse | null>(null)
  const [chartMode, setChartMode] = useState<'area' | 'candle'>('area')

  useEffect(() => {
    let active = true
    api
      .getChart(featuredSym, rangeKey)
      .then((res) => {
        if (active) setChartData(res)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [featuredSym, rangeKey])

  const trendColors = getTrendColors(colorScheme)
  const { indices, benchmarks, mood, sectors, top_gainers, top_losers, latest_news, upcoming_events, stats } = overview
  const breadthTotal = Math.max(1, mood.advancers + mood.decliners + mood.flat)

  const handleClip = async (newsId: number) => {
    try {
      const res = await api.clipNewsToArchive(newsId)
      onToast(res.already_exists ? '该资讯已在长期档案中' : '已剪藏至长期研究档案', 'ok')
    } catch {
      onToast('剪藏失败', 'err')
    }
  }

  const handleGenerateBriefing = async () => {
    try {
      const saved = await api.generateBriefing()
      onToast(`已生成「${saved.title}」并归档至长期档案`, 'ok')
      onNavigate('archive')
    } catch {
      onToast('生成简报失败', 'err')
    }
  }

  return (
    <div className="space-y-4">
      {/* Quick Executive Briefing Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#1E2636] bg-gradient-to-r from-[#111827] via-[#111620] to-[#131b2b] px-4 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-2 text-slate-300">
          <span className="h-2 w-2 rounded-full bg-emerald-400" />
          <span>
            已接入 <strong className="font-mono text-white tabular">{stats.live_quotes_count}</strong> / {stats.symbols_count} 个实时行情 ·
            累计 <strong className="font-mono text-white tabular">{stats.news_count}</strong> 条资讯 ·
            <strong className="font-mono text-amber-300 tabular"> {stats.archive_count}</strong> 份长期研究档案
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('compare')}
            className="rounded-md border border-[#243045] bg-[#141a26] px-2.5 py-1 text-[11px] text-slate-300 hover:border-blue-500/40 hover:text-blue-300 transition-colors"
          >
            量化对比与相关性
          </button>
          <button
            type="button"
            onClick={handleGenerateBriefing}
            className="rounded-md bg-amber-500/20 border border-amber-500/40 px-2.5 py-1 text-[11px] font-medium text-amber-200 hover:bg-amber-500/30 transition-colors"
          >
            一键生成今日复盘简报
          </button>
        </div>
      </div>

      {/* KPI / Global Indices Strip */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
        {indices.slice(0, 10).map((idx) => {
          const up = (idx.change_pct ?? 0) >= 0
          const lineCol = up ? trendColors.up : trendColors.down
          return (
            <button
              key={idx.symbol}
              type="button"
              onClick={() => setFeaturedSym(idx.symbol)}
              onDoubleClick={() => onJumpToSymbol(idx.symbol)}
              className={`term-card term-card-hover flex flex-col justify-between p-3.5 text-left ${
                featuredSym === idx.symbol ? 'ring-1 ring-blue-500/60 border-blue-500/50' : ''
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-xs font-semibold text-slate-200">{idx.name_zh}</span>
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] text-slate-500">
                    {idx.symbol} · {regionLabel(idx.region)}
                  </div>
                </div>
                <span
                  className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular ${
                    up ? 'bg-up-soft text-up' : 'bg-down-soft text-down'
                  }`}
                >
                  {fmtPct(idx.change_pct)}
                </span>
              </div>

              <div className="mt-3 flex items-end justify-between gap-2">
                <div>
                  <div className="font-mono text-lg font-bold tabular text-white leading-none">
                    {fmtPrice(idx.price)}
                  </div>
                  <div className={`mt-1 font-mono text-[10px] tabular ${up ? 'text-up' : 'text-down'}`}>
                    {(idx.change ?? 0) >= 0 ? '+' : ''}
                    {fmtPrice(idx.change)}
                  </div>
                </div>
                <Sparkline data={idx.sparkline ?? []} color={lineCol} width={72} height={28} />
              </div>
            </button>
          )
        })}
      </div>

      {/* Main Middle Grid: Featured Chart + Sentiment & Cross-Asset */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* Featured Interactive Chart */}
        <div className="term-card flex flex-col p-4 xl:col-span-8">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {FEATURED_SYMBOLS.map((fs) => (
                <button
                  key={fs.symbol}
                  type="button"
                  onClick={() => setFeaturedSym(fs.symbol)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    featuredSym === fs.symbol
                      ? 'bg-blue-500/20 text-blue-300 border border-blue-500/40'
                      : 'text-slate-400 hover:bg-[#192233] hover:text-slate-200 border border-transparent'
                  }`}
                >
                  {fs.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              <div className="flex rounded-md border border-[#1E2636] bg-[#0D121A] p-0.5 text-[11px]">
                {(['area', 'candle'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setChartMode(m)}
                    className={`rounded px-2 py-0.5 transition-colors ${
                      chartMode === m ? 'bg-[#212c42] text-white' : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {m === 'area' ? '分时线' : 'K线'}
                  </button>
                ))}
              </div>
              <div className="flex rounded-md border border-[#1E2636] bg-[#0D121A] p-0.5 text-[11px] font-mono">
                {['1M', '3M', '6M', '1Y'].map((rk) => (
                  <button
                    key={rk}
                    type="button"
                    onClick={() => setRangeKey(rk)}
                    className={`rounded px-2 py-0.5 transition-colors ${
                      rangeKey === rk ? 'bg-blue-600/80 text-white' : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {rk}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => onJumpToSymbol(featuredSym)}
                className="ml-1 inline-flex items-center gap-1 rounded-md border border-[#243045] px-2 py-1 text-[11px] text-blue-300 hover:bg-blue-500/10"
              >
                深度分析 <ArrowRight className="h-3 w-3" />
              </button>
            </div>
          </div>

          {chartData ? (
            <>
              <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2 border-b border-[#1A2232] pb-2.5">
                <div className="flex items-baseline gap-2.5">
                  <span className="text-base font-bold text-white">{chartData.symbol.name_zh}</span>
                  <span className="font-mono text-xs text-slate-400">{chartData.symbol.symbol}</span>
                  <span className="font-mono text-xl font-bold tabular text-white">
                    {fmtPrice(chartData.symbol.price)}
                  </span>
                  <span
                    className={`font-mono text-xs font-semibold tabular ${
                      (chartData.symbol.change_pct ?? 0) >= 0 ? 'text-up' : 'text-down'
                    }`}
                  >
                    {fmtPct(chartData.symbol.change_pct)}
                  </span>
                </div>
                {chartData.summary && (
                  <div className="flex items-center gap-3 text-[11px] text-slate-400">
                    <span>
                      技术评级:{' '}
                      <strong className={chartData.summary.score >= 18 ? 'text-emerald-400' : chartData.summary.score <= -18 ? 'text-rose-400' : 'text-amber-300'}>
                        {chartData.summary.rating}
                      </strong>
                    </span>
                    <span className="font-mono tabular">RSI(14): {chartData.summary.rsi14 ?? '—'}</span>
                    <span className="font-mono tabular">波动率: {chartData.summary.annualized_vol}%</span>
                  </div>
                )}
              </div>
              <TradingChart
                bars={chartData.bars}
                symbol={featuredSym}
                colorScheme={colorScheme}
                height={310}
                mode={chartMode}
                showMA={chartMode === 'candle'}
                showVolume
              />
            </>
          ) : (
            <div className="flex h-[340px] items-center justify-center text-xs text-slate-500">加载图表中...</div>
          )}
        </div>

        {/* Right Column: Mood Gauge + Cross-Asset Benchmarks */}
        <div className="flex flex-col gap-4 xl:col-span-4">
          <div className="term-card p-4">
            <div className="mb-1 flex items-center justify-between">
              <h2 className="text-xs font-semibold text-slate-200 tracking-wide">全球市场情绪与宽度</h2>
              <span className="font-mono text-[10px] text-slate-400 tabular">VIX {mood.vix}</span>
            </div>
            <FearGreedGauge score={mood.score} label={mood.label} />
            {/* Breadth Bar */}
            <div className="mt-3">
              <div className="mb-1 flex justify-between text-[10px] text-slate-400 tabular">
                <span className="text-up">上涨 {mood.advancers}</span>
                <span>平盘 {mood.flat}</span>
                <span className="text-down">下跌 {mood.decliners}</span>
              </div>
              <div className="flex h-2 w-full overflow-hidden rounded-full bg-[#1a2232]">
                <div style={{ width: `${(mood.advancers / breadthTotal) * 100}%`, background: trendColors.up }} />
                <div style={{ width: `${(mood.flat / breadthTotal) * 100}%`, background: '#475569' }} />
                <div style={{ width: `${(mood.decliners / breadthTotal) * 100}%`, background: trendColors.down }} />
              </div>
              <div className="mt-2.5 grid grid-cols-3 gap-2 text-center text-[10px]">
                <div className="rounded-lg bg-[#0d121a] border border-[#1a2232] py-1.5">
                  <div className="text-slate-500">监测标的</div>
                  <div className="mt-0.5 font-mono text-xs font-semibold text-white tabular">{stats.symbols_count}</div>
                </div>
                <div className="rounded-lg bg-[#0d121a] border border-[#1a2232] py-1.5">
                  <div className="text-slate-500">归档资讯</div>
                  <div className="mt-0.5 font-mono text-xs font-semibold text-white tabular">{stats.news_count}</div>
                </div>
                <div className="rounded-lg bg-[#0d121a] border border-[#1a2232] py-1.5">
                  <div className="text-slate-500">研究档案</div>
                  <div className="mt-0.5 font-mono text-xs font-semibold text-amber-300 tabular">{stats.archive_count}</div>
                </div>
              </div>
            </div>
          </div>

          {/* Cross-asset Benchmarks */}
          <div className="term-card flex-1 p-4">
            <h2 className="mb-2.5 text-xs font-semibold text-slate-200 tracking-wide">跨资产风向标</h2>
            <div className="divide-y divide-[#1a2232]">
              {benchmarks.map((b) => {
                const up = (b.change_pct ?? 0) >= 0
                return (
                  <button
                    key={b.symbol}
                    type="button"
                    onClick={() => onJumpToSymbol(b.symbol)}
                    className="flex w-full items-center justify-between py-2 text-left hover:bg-[#171f2f]/60 px-1.5 rounded transition-colors"
                  >
                    <div>
                      <div className="text-xs font-medium text-slate-200">{b.name_zh}</div>
                      <div className="font-mono text-[10px] text-slate-500">{b.symbol}</div>
                    </div>
                    <div className="flex items-center gap-3">
                      <Sparkline data={b.sparkline ?? []} color={up ? trendColors.up : trendColors.down} width={52} height={20} />
                      <div className="w-20 text-right font-mono tabular">
                        <div className="text-xs font-semibold text-slate-100">{fmtPrice(b.price)}</div>
                        <div className={`text-[10px] font-semibold ${up ? 'text-up' : 'text-down'}`}>{fmtPct(b.change_pct)}</div>
                      </div>
                    </div>
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Sector Heatmap + Movers */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="term-card p-4 xl:col-span-8">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Flame className="h-4 w-4 text-amber-400" />
              <h2 className="text-xs font-semibold text-slate-200 tracking-wide">主流行业板块热力图</h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('markets')}
              className="text-[11px] text-blue-400 hover:text-blue-300"
            >
              查看全部 →
            </button>
          </div>
          <SectorHeatmap sectors={sectors} colorScheme={colorScheme} onSelectSymbol={onJumpToSymbol} compact />
        </div>

        {/* Gainers / Losers */}
        <div className="term-card p-4 xl:col-span-4">
          <h2 className="mb-3 text-xs font-semibold text-slate-200 tracking-wide">领涨 / 领跌焦点</h2>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <div className="mb-1.5 flex items-center gap-1 text-[10px] font-semibold text-up">
                <TrendingUp className="h-3 w-3" /> 领涨前五
              </div>
              <div className="space-y-1.5">
                {top_gainers.map((g) => (
                  <button
                    key={g.symbol}
                    type="button"
                    onClick={() => onJumpToSymbol(g.symbol)}
                    className="flex w-full items-center justify-between rounded-md bg-[#0e131d] border border-[#1a2232] px-2 py-1.5 text-left hover:border-[#2c3a54]"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-[11px] font-medium text-slate-200">{g.name_zh}</div>
                      <div className="font-mono text-[9px] text-slate-500">{g.symbol}</div>
                    </div>
                    <span className="font-mono text-[11px] font-semibold tabular text-up">{fmtPct(g.change_pct)}</span>
                  </button>
                ))}
              </div>
            </div>
            <div>
              <div className="mb-1.5 flex items-center gap-1 text-[10px] font-semibold text-down">
                <TrendingDown className="h-3 w-3" /> 领跌前五
              </div>
              <div className="space-y-1.5">
                {top_losers.map((l) => (
                  <button
                    key={l.symbol}
                    type="button"
                    onClick={() => onJumpToSymbol(l.symbol)}
                    className="flex w-full items-center justify-between rounded-md bg-[#0e131d] border border-[#1a2232] px-2 py-1.5 text-left hover:border-[#2c3a54]"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-[11px] font-medium text-slate-200">{l.name_zh}</div>
                      <div className="font-mono text-[9px] text-slate-500">{l.symbol}</div>
                    </div>
                    <span className="font-mono text-[11px] font-semibold tabular text-down">{fmtPct(l.change_pct)}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Row: Live News Flash + Economic Catalysts */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="term-card p-4 xl:col-span-8">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-xs font-semibold text-slate-200 tracking-wide">实时市场快讯</h2>
            <button
              type="button"
              onClick={() => onNavigate('news')}
              className="text-[11px] text-blue-400 hover:text-blue-300"
            >
              进入新闻室 →
            </button>
          </div>
          <div className="divide-y divide-[#1a2232]">
            {latest_news.slice(0, 6).map((item) => {
              const sm = sentimentMeta(item.sentiment_label)
              return (
                <div key={item.id} className="group flex items-start justify-between gap-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 mb-1">
                      <span className={`inline-flex rounded border px-1.5 py-0.2 text-[10px] font-medium ${sm.cls}`}>
                        {sm.text}
                      </span>
                      <span className="text-[10px] text-slate-500">{item.source}</span>
                      <span className="text-[10px] text-slate-600">·</span>
                      <span className="text-[10px] text-slate-500 tabular">{relTimeZh(item.published_at)}</span>
                      {item.tickers.slice(0, 3).map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => onJumpToSymbol(t)}
                          className="rounded bg-blue-500/10 px-1.5 py-0.2 font-mono text-[10px] text-blue-300 hover:bg-blue-500/25"
                        >
                          {t}
                        </button>
                      ))}
                    </div>
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[13px] font-medium text-slate-100 hover:text-blue-300 transition-colors line-clamp-1"
                    >
                      {item.title}
                    </a>
                    <p className="mt-0.5 text-[11px] text-slate-400 line-clamp-1">{item.summary}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleClip(item.id)}
                    title="收藏至长期档案"
                    className="shrink-0 rounded-md border border-[#1e2636] p-1.5 text-slate-400 hover:border-amber-500/40 hover:text-amber-300 transition-colors"
                  >
                    <Bookmark className="h-3.5 w-3.5" />
                  </button>
                </div>
              )
            })}
          </div>
        </div>

        <div className="term-card p-4 xl:col-span-4">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <CalendarClock className="h-4 w-4 text-blue-400" />
              <h2 className="text-xs font-semibold text-slate-200 tracking-wide">近期宏观事件日历</h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('macro')}
              className="text-[11px] text-blue-400 hover:text-blue-300"
            >
              管理 →
            </button>
          </div>
          <div className="space-y-2">
            {upcoming_events.map((ev) => (
              <div
                key={ev.id}
                className="rounded-lg border border-[#1a2232] bg-[#0e131d] p-2.5"
              >
                <div className="flex items-center justify-between text-[10px]">
                  <span className="font-mono text-slate-400 tabular">
                    {ev.event_date} {ev.event_time}
                  </span>
                  <span
                    className={`rounded px-1.5 py-0.2 font-medium ${
                      ev.importance === 'high'
                        ? 'bg-rose-500/15 text-rose-300'
                        : 'bg-amber-500/15 text-amber-300'
                    }`}
                  >
                    {ev.importance === 'high' ? '高重要度' : '中等'} · {ev.region}
                  </span>
                </div>
                <div className="mt-1 text-xs font-medium text-slate-100">{ev.title}</div>
                <div className="mt-1 flex items-center gap-3 font-mono text-[10px] text-slate-400 tabular">
                  <span>预期 {ev.forecast ?? '—'}</span>
                  <span>前值 {ev.previous ?? '—'}</span>
                  {ev.actual && <span className="text-blue-300">公布 {ev.actual}</span>}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
