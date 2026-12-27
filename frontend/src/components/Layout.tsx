import React, { useEffect, useMemo, useState } from 'react'
import {
  Activity,
  Archive,
  Bell,
  Box,
  Briefcase,
  CandlestickChart,
  ChevronLeft,
  ChevronRight,
  Filter,
  GitCompareArrows,
  Globe2,
  LayoutDashboard,
  Newspaper,
  RefreshCw,
  Search,
  Settings,
  X,
} from 'lucide-react'
import type { ColorScheme, NavTab, OverviewResponse, QuoteItem } from '../types/finance'
import { fmtPct, fmtPrice, getGlobalMarketSessions, relTimeZh } from '../utils/format'

interface LayoutProps {
  activeTab: NavTab
  onTabChange: (tab: NavTab) => void
  overview: OverviewResponse | null
  allQuotes: QuoteItem[]
  colorScheme: ColorScheme
  onToggleColorScheme: () => void
  syncing: boolean
  onSyncNow: () => void
  onJumpToSymbol: (symbol: string) => void
  children: React.ReactNode
}

const NAV_ITEMS: { id: NavTab; label: string; icon: React.ComponentType<{ className?: string }>; desc: string }[] = [
  { id: 'overview', label: 'A股总览', icon: LayoutDashboard, desc: '盘面全景' },
  { id: '3d', label: '三维全景', icon: Box, desc: 'WebGL 3D空间' },
  { id: 'markets', label: '个股研判', icon: CandlestickChart, desc: 'K线与技术信号' },
  { id: 'screener', label: '选股筛选', icon: Filter, desc: '多因子选股' },
  { id: 'compare', label: '量化对比', icon: GitCompareArrows, desc: '收益与相关性' },
  { id: 'portfolio', label: '持仓风控', icon: Briefcase, desc: '仓位与盈亏' },
  { id: 'news', label: '实时情报', icon: Newspaper, desc: '7×24与剪藏' },
  { id: 'archive', label: '长期档案', icon: Archive, desc: '研报与复盘' },
  { id: 'macro', label: '宏观预警', icon: Bell, desc: '周期与警报' },
  { id: 'settings', label: '控制台', icon: Settings, desc: '源与系统管理' },
]

export const Layout: React.FC<LayoutProps> = ({
  activeTab,
  onTabChange,
  overview,
  allQuotes,
  colorScheme,
  onToggleColorScheme,
  syncing,
  onSyncNow,
  onJumpToSymbol,
  children,
}) => {
  const [collapsed, setCollapsed] = useState(false)
  const [cmdOpen, setCmdOpen] = useState(false)
  const [cmdQuery, setCmdQuery] = useState('')
  const [clock, setClock] = useState(() => new Date())

  useEffect(() => {
    const timer = setInterval(() => setClock(new Date()), 30000)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setCmdOpen((v) => !v)
      }
      if (e.key === 'Escape') setCmdOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const sessions = useMemo(() => getGlobalMarketSessions(clock), [clock])

  const tickerItems = useMemo(() => {
    if (!overview) return []
    return [...overview.indices.slice(0, 8), ...overview.benchmarks.slice(0, 5)]
  }, [overview])

  const cmdMatches = useMemo(() => {
    const q = cmdQuery.trim().toLowerCase()
    if (!q) return allQuotes.slice(0, 10)
    return allQuotes
      .filter(
        (item) =>
          item.symbol.toLowerCase().includes(q) ||
          item.name_zh.toLowerCase().includes(q) ||
          item.name.toLowerCase().includes(q) ||
          item.sector.toLowerCase().includes(q)
      )
      .slice(0, 12)
  }, [cmdQuery, allQuotes])

  const dataMode = overview?.settings.data_mode ?? 'seed'
  const alertBadge = overview?.stats.triggered_alerts ?? 0

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#0B0E14] text-[#E6ECF5]">
      {/* Top Scrolling Ticker Tape */}
      <div className="flex h-8 shrink-0 items-center border-b border-[#1E2636] bg-[#0D1119] text-[11px]">
        <div className="flex h-full shrink-0 items-center gap-1.5 border-r border-[#1E2636] bg-[#111620] px-3 text-slate-300">
          <span className={`h-1.5 w-1.5 rounded-full ${dataMode === 'live' ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'}`} />
          <span className="font-semibold tracking-wider text-[10px]">
            {dataMode === 'live' ? 'LIVE FEED' : 'BENCHMARK'}
          </span>
        </div>
        <div className="relative flex-1 overflow-hidden">
          {tickerItems.length > 0 && (
            <div className="ticker-track">
              {[...tickerItems, ...tickerItems].map((it, i) => {
                const up = (it.change_pct ?? 0) >= 0
                return (
                  <button
                    key={`${it.symbol}-${i}`}
                    type="button"
                    onClick={() => onJumpToSymbol(it.symbol)}
                    className="flex shrink-0 items-center gap-2 border-r border-[#1a2232] px-4 py-1 hover:bg-[#161e2e] transition-colors"
                  >
                    <span className="font-medium text-slate-300">{it.name_zh}</span>
                    <span className="font-mono tabular text-slate-100">{fmtPrice(it.price)}</span>
                    <span className={`font-mono tabular font-semibold ${up ? 'text-up' : 'text-down'}`}>
                      {fmtPct(it.change_pct)}
                    </span>
                  </button>
                )
              })}
            </div>
          )}
        </div>
        <div className="hidden xl:flex h-full shrink-0 items-center gap-3 border-l border-[#1E2636] px-3 text-[10px]">
          {sessions.map((s) => (
            <div key={s.code} className="flex items-center gap-1 text-slate-400">
              <span className={`h-1.5 w-1.5 rounded-full ${s.open ? 'bg-emerald-400' : 'bg-slate-600'}`} />
              <span>{s.label}</span>
              <span className={s.open ? 'text-emerald-300' : 'text-slate-500'}>{s.status}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Main Shell */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Sidebar */}
        <aside
          className={`flex shrink-0 flex-col border-r border-[#1E2636] bg-[#0D121A] transition-all duration-200 ${
            collapsed ? 'w-[64px]' : 'w-[216px]'
          }`}
        >
          {/* Brand */}
          <div className="flex h-14 items-center justify-between border-b border-[#1E2636] px-3.5">
            <div className="flex items-center gap-2.5 overflow-hidden">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-blue-500 to-indigo-600 shadow-lg shadow-blue-500/20">
                <Globe2 className="h-4.5 w-4.5 text-white" />
              </div>
              {!collapsed && (
                <div className="min-w-0">
                  <div className="truncate text-sm font-bold tracking-tight text-white">MERIDIAN</div>
                  <div className="truncate text-[10px] text-rose-300/90">A股投研情报终端</div>
                </div>
              )}
            </div>
          </div>

          {/* Nav Links */}
          <nav className="flex-1 space-y-1 p-2.5 overflow-y-auto">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon
              const active = activeTab === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onTabChange(item.id)}
                  title={collapsed ? item.label : undefined}
                  className={`group relative flex w-full items-center gap-3 rounded-lg px-2.5 py-2.5 text-left transition-all ${
                    active
                      ? 'bg-blue-500/15 text-blue-300 border border-blue-500/30 shadow-sm'
                      : 'text-slate-400 border border-transparent hover:bg-[#141b28] hover:text-slate-200'
                  }`}
                >
                  <Icon className={`h-4.5 w-4.5 shrink-0 ${active ? 'text-blue-400' : 'text-slate-400 group-hover:text-slate-200'}`} />
                  {!collapsed && (
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between">
                        <span className="truncate text-[13px] font-medium">{item.label}</span>
                        {item.id === 'macro' && alertBadge > 0 && (
                          <span className="rounded-full bg-rose-500/20 px-1.5 py-0.2 text-[10px] font-semibold text-rose-300 tabular">
                            {alertBadge}
                          </span>
                        )}
                      </div>
                      <div className="truncate text-[10px] opacity-65">{item.desc}</div>
                    </div>
                  )}
                </button>
              )
            })}
          </nav>

          {/* Collapse Button + Status */}
          <div className="border-t border-[#1E2636] p-2.5">
            {!collapsed && (
              <div className="mb-2 rounded-lg bg-[#111620] border border-[#1E2636] p-2.5 text-[11px]">
                <div className="flex items-center justify-between text-slate-400">
                  <span className="flex items-center gap-1.5">
                    <Activity className="h-3 w-3 text-blue-400" />
                    数据采集器
                  </span>
                  <span className={overview?.settings.collector_enabled ? 'text-emerald-400' : 'text-slate-500'}>
                    {overview?.settings.collector_enabled ? '运行中' : '已暂停'}
                  </span>
                </div>
                <div className="mt-1 text-[10px] text-slate-500 tabular">
                  最近同步: {relTimeZh(overview?.settings.last_sync_at)}
                </div>
              </div>
            )}
            <button
              type="button"
              onClick={() => setCollapsed((v) => !v)}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#1E2636] bg-[#111620] py-1.5 text-xs text-slate-400 hover:bg-[#171f2e] hover:text-slate-200 transition-colors"
            >
              {collapsed ? <ChevronRight className="h-4 w-4" /> : <><ChevronLeft className="h-3.5 w-3.5" /><span>收起侧栏</span></>}
            </button>
          </div>
        </aside>

        {/* Right Content Area */}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          {/* Top Header Bar */}
          <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-[#1E2636] bg-[#0D121A]/90 px-5 backdrop-blur">
            <div className="flex items-center gap-3 min-w-0">
              <h1 className="text-sm font-semibold text-white tracking-wide whitespace-nowrap">
                {NAV_ITEMS.find((n) => n.id === activeTab)?.label}
              </h1>
              <span className="hidden sm:inline-flex items-center rounded-md border border-[#243045] bg-[#131926] px-2 py-0.5 text-[10px] text-slate-400">
                {dataMode === 'live' ? '实时联网行情' : '基准/缓存模式 · 可点击同步拉取实时数据'}
              </span>
            </div>

            <div className="flex items-center gap-2">
              {/* Quick Search Trigger */}
              <button
                type="button"
                onClick={() => setCmdOpen(true)}
                className="flex items-center gap-2 rounded-lg border border-[#1E2636] bg-[#121824] px-3 py-1.5 text-xs text-slate-400 hover:border-[#2e3c55] hover:text-slate-200 transition-colors"
              >
                <Search className="h-3.5 w-3.5" />
                <span className="hidden md:inline">搜索标的 / 指数...</span>
                <kbd className="hidden sm:inline rounded bg-[#1b2434] px-1.5 py-0.5 font-mono text-[10px] text-slate-400">Ctrl K</kbd>
              </button>

              {/* Color convention toggle */}
              <button
                type="button"
                onClick={onToggleColorScheme}
                title="切换涨跌配色习惯"
                className="flex items-center gap-1.5 rounded-lg border border-[#1E2636] bg-[#121824] px-2.5 py-1.5 text-xs text-slate-300 hover:border-[#2e3c55] transition-colors whitespace-nowrap"
              >
                <span className="h-2 w-2 rounded-full" style={{ background: colorScheme === 'intl' ? '#10b981' : '#ef4444' }} />
                <span>{colorScheme === 'intl' ? '绿涨红跌' : '红涨绿跌'}</span>
              </button>

              {/* Manual sync button */}
              <button
                type="button"
                onClick={onSyncNow}
                disabled={syncing}
                className="flex items-center gap-1.5 rounded-lg bg-blue-600/90 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-60 transition-colors whitespace-nowrap"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">{syncing ? '采集中...' : '同步实时数据'}</span>
              </button>
            </div>
          </header>

          {/* Main scrollable view */}
          <main className="flex-1 overflow-y-auto px-5 py-4">
            <div className="mx-auto max-w-[1480px]">{children}</div>
          </main>
        </div>
      </div>

      {/* Command Palette Modal (Ctrl+K) */}
      {cmdOpen && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/65 pt-20 backdrop-blur-sm"
          onClick={() => setCmdOpen(false)}
        >
          <div
            className="w-full max-w-lg overflow-hidden rounded-xl border border-[#2a364d] bg-[#111620] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2.5 border-b border-[#1E2636] px-4 py-3">
              <Search className="h-4 w-4 text-slate-400" />
              <input
                autoFocus
                value={cmdQuery}
                onChange={(e) => setCmdQuery(e.target.value)}
                placeholder="输入代码、中文名或板块（如 NVDA、茅台、黄金、^HSI）..."
                className="flex-1 bg-transparent text-sm text-white placeholder-slate-500 outline-none"
              />
              <button type="button" onClick={() => setCmdOpen(false)} className="text-slate-400 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="max-h-80 overflow-y-auto p-2">
              {cmdMatches.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500">未找到匹配标的</div>
              ) : (
                cmdMatches.map((it) => {
                  const up = (it.change_pct ?? 0) >= 0
                  return (
                    <button
                      key={it.symbol}
                      type="button"
                      onClick={() => {
                        onJumpToSymbol(it.symbol)
                        setCmdOpen(false)
                        setCmdQuery('')
                      }}
                      className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left hover:bg-[#1a2232] transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-blue-300">{it.symbol}</span>
                          <span className="truncate text-sm text-slate-100">{it.name_zh}</span>
                          <span className="rounded bg-[#1d2638] px-1.5 py-0.5 text-[10px] text-slate-400">{it.sector}</span>
                        </div>
                        <div className="text-[11px] text-slate-500">{it.name} · {it.exchange}</div>
                      </div>
                      <div className="text-right tabular font-mono">
                        <div className="text-xs font-medium text-slate-200">{fmtPrice(it.price, it.currency)}</div>
                        <div className={`text-[11px] font-semibold ${up ? 'text-up' : 'text-down'}`}>{fmtPct(it.change_pct)}</div>
                      </div>
                    </button>
                  )
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
