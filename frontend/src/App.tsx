import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react'
import { Layout } from './components/Layout'
import { api } from './services/api'
import type { ColorScheme, NavTab, OverviewResponse, QuoteItem } from './types/finance'
import { OverviewPage } from './pages/OverviewPage'

// Route-level code splitting: initial load stays razor-fast; Three.js / Recharts / Markdown load on demand
const Market3DPage = lazy(() => import('./pages/Market3DPage').then((m) => ({ default: m.Market3DPage })))
const MarketsPage = lazy(() => import('./pages/MarketsPage').then((m) => ({ default: m.MarketsPage })))
const ScreenerPage = lazy(() => import('./pages/ScreenerPage').then((m) => ({ default: m.ScreenerPage })))
const ComparePage = lazy(() => import('./pages/ComparePage').then((m) => ({ default: m.ComparePage })))
const PortfolioPage = lazy(() => import('./pages/PortfolioPage').then((m) => ({ default: m.PortfolioPage })))
const NewsPage = lazy(() => import('./pages/NewsPage').then((m) => ({ default: m.NewsPage })))
const ArchivePage = lazy(() => import('./pages/ArchivePage').then((m) => ({ default: m.ArchivePage })))
const MacroAlertsPage = lazy(() => import('./pages/MacroAlertsPage').then((m) => ({ default: m.MacroAlertsPage })))
const SettingsPage = lazy(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })))

interface Toast {
  id: number
  msg: string
  tone: 'ok' | 'info' | 'err'
}

const PageFallback: React.FC = () => (
  <div className="space-y-3 py-2">
    <div className="skeleton h-14 w-full" />
    <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
      <div className="skeleton h-40" />
      <div className="skeleton h-40" />
      <div className="skeleton h-40" />
    </div>
    <div className="skeleton h-80 w-full" />
  </div>
)

function isAShareTradingHours(): boolean {
  const now = new Date()
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Shanghai',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now)
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
  const wd = get('weekday')
  if (wd === 'Sat' || wd === 'Sun') return false
  const mins = Number(get('hour')) * 60 + Number(get('minute'))
  return (mins >= 9 * 60 + 25 && mins <= 11 * 60 + 35) || (mins >= 12 * 60 + 55 && mins <= 15 * 60 + 5)
}

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('overview')
  const [overview, setOverview] = useState<OverviewResponse | null>(null)
  const [quotes, setQuotes] = useState<QuoteItem[]>([])
  const [selectedSymbol, setSelectedSymbol] = useState('000001.SS')
  const [colorScheme, setColorScheme] = useState<ColorScheme>('cn')
  const [syncing, setSyncing] = useState(false)
  const [newsRefreshSignal, setNewsRefreshSignal] = useState(0)
  const [toasts, setToasts] = useState<Toast[]>([])
  const [error, setError] = useState<string | null>(null)

  const pushToast = useCallback((msg: string, tone: 'ok' | 'info' | 'err' = 'info') => {
    const id = Date.now() + Math.floor(Math.random() * 1000)
    setToasts((prev) => [...prev.slice(-3), { id, msg, tone }])
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id))
    }, 3400)
  }, [])

  const loadCoreData = useCallback(async () => {
    try {
      const [ov, qt] = await Promise.all([api.getOverview(), api.getQuotes()])
      setOverview(ov)
      setQuotes(qt.items)
      setColorScheme(ov.settings.color_scheme === 'intl' ? 'intl' : 'cn')
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : '无法连接后端 API 服务')
    }
  }, [])

  useEffect(() => {
    loadCoreData()
  }, [loadCoreData])

  useEffect(() => {
    document.documentElement.setAttribute('data-color-scheme', colorScheme)
  }, [colorScheme])

  // Real-time live pulse engine (15s during A-share trading hours, 45s off-hours)
  // Works on BOTH local SQLite AND Vercel Serverless + Turso!
  useEffect(() => {
    let cancelled = false
    let tick = 0
    const intervalMs = isAShareTradingHours() ? 15000 : 45000

    const timer = setInterval(async () => {
      if (cancelled || document.hidden) return
      tick += 1
      try {
        // Pull fresh 7x24 flash news every 2nd pulse
        const pulse = await api.livePulse(tick % 2 === 0)
        if (cancelled) return
        if (pulse.updated_quotes > 0) {
          setQuotes((prev) =>
            prev.map((item) => {
              const live = pulse.quotes[item.symbol]
              if (!live) return item
              return {
                ...item,
                price: live.price,
                change: live.change,
                change_pct: live.change_pct,
                volume: live.volume,
                data_source: 'tencent',
                updated_at: pulse.ts,
              }
            })
          )
        }
        if (pulse.news_inserted > 0) {
          setNewsRefreshSignal((n) => n + 1)
          loadCoreData()
        }
      } catch {
        // ignore transient network blip
      }
    }, intervalMs)

    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [loadCoreData])

  // Subscribe to SSE live events on local server
  useEffect(() => {
    const es = new EventSource('/api/stream')
    es.onmessage = (ev) => {
      try {
        const parsed = JSON.parse(ev.data)
        if (parsed?.type === 'serverless') {
          es.close()
        } else if (parsed?.type === 'quotes_updated') {
          loadCoreData()
        } else if (parsed?.type === 'news_updated') {
          setNewsRefreshSignal((n) => n + 1)
          loadCoreData()
        }
      } catch {
        // ignore keepalive
      }
    }
    es.onerror = () => es.close()
    return () => es.close()
  }, [loadCoreData])

  const handleToggleColorScheme = async () => {
    const next: ColorScheme = colorScheme === 'intl' ? 'cn' : 'intl'
    setColorScheme(next)
    try {
      await api.updateSettings({ color_scheme: next })
      pushToast(next === 'cn' ? '已切换为 A股习惯：红涨绿跌' : '已切换为国际标准：绿涨红跌', 'info')
    } catch {
      // keep responsive
    }
  }

  const handleSyncNow = async () => {
    if (syncing) return
    setSyncing(true)
    try {
      const pulse = await api.livePulse(true)
      await loadCoreData()
      setNewsRefreshSignal((n) => n + 1)
      pushToast(
        `实时同步完成：${pulse.updated_quotes} 只行情 · 新增 ${pulse.news_inserted} 条 7×24 快讯 (${pulse.duration_ms}ms)`,
        'ok'
      )
    } catch {
      pushToast('实时数据同步失败，已保持本地缓存', 'err')
    } finally {
      setSyncing(false)
    }
  }

  const handleJumpToSymbol = useCallback((symbol: string) => {
    setSelectedSymbol(symbol)
    setActiveTab('markets')
  }, [])

  return (
    <>
      <Layout
        activeTab={activeTab}
        onTabChange={setActiveTab}
        overview={overview}
        allQuotes={quotes}
        colorScheme={colorScheme}
        onToggleColorScheme={handleToggleColorScheme}
        syncing={syncing}
        onSyncNow={handleSyncNow}
        onJumpToSymbol={handleJumpToSymbol}
      >
        {error ? (
          <div className="term-card mx-auto mt-12 max-w-lg p-8 text-center">
            <div className="text-sm font-semibold text-rose-400">后端服务连接异常</div>
            <p className="mt-2 text-xs text-slate-400">{error}</p>
            <button
              type="button"
              onClick={loadCoreData}
              className="mt-4 rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-blue-500"
            >
              重新连接
            </button>
          </div>
        ) : !overview ? (
          <PageFallback />
        ) : (
          <div key={activeTab} className="page-enter">
            <Suspense fallback={<PageFallback />}>
              {activeTab === 'overview' ? (
                <OverviewPage
                  overview={overview}
                  colorScheme={colorScheme}
                  onJumpToSymbol={handleJumpToSymbol}
                  onNavigate={setActiveTab}
                  onToast={pushToast}
                />
              ) : activeTab === '3d' ? (
                <Market3DPage colorScheme={colorScheme} overview={overview} onJumpToSymbol={handleJumpToSymbol} />
              ) : activeTab === 'markets' ? (
                <MarketsPage
                  quotes={quotes}
                  sectors={overview.sectors}
                  selectedSymbol={selectedSymbol}
                  onSelectSymbol={setSelectedSymbol}
                  colorScheme={colorScheme}
                  onRefreshQuotes={loadCoreData}
                  onToast={pushToast}
                />
              ) : activeTab === 'screener' ? (
                <ScreenerPage onJumpToSymbol={handleJumpToSymbol} />
              ) : activeTab === 'compare' ? (
                <ComparePage quotes={quotes} onJumpToSymbol={handleJumpToSymbol} />
              ) : activeTab === 'portfolio' ? (
                <PortfolioPage quotes={quotes} onJumpToSymbol={handleJumpToSymbol} onToast={pushToast} />
              ) : activeTab === 'news' ? (
                <NewsPage
                  onJumpToSymbol={handleJumpToSymbol}
                  onToast={pushToast}
                  refreshSignal={newsRefreshSignal}
                />
              ) : activeTab === 'archive' ? (
                <ArchivePage onJumpToSymbol={handleJumpToSymbol} onToast={pushToast} />
              ) : activeTab === 'macro' ? (
                <MacroAlertsPage quotes={quotes} onJumpToSymbol={handleJumpToSymbol} onToast={pushToast} />
              ) : (
                <SettingsPage onToast={pushToast} onSettingsChanged={loadCoreData} />
              )}
            </Suspense>
          </div>
        )}
      </Layout>

      {/* Toast Stack */}
      <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex flex-col gap-2">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto rounded-lg border px-3.5 py-2.5 text-xs shadow-xl backdrop-blur ${
              t.tone === 'ok'
                ? 'border-emerald-500/40 bg-[#0e1b18]/95 text-emerald-200'
                : t.tone === 'err'
                ? 'border-rose-500/40 bg-[#1f1215]/95 text-rose-200'
                : 'border-blue-500/40 bg-[#111827]/95 text-blue-100'
            }`}
          >
            {t.msg}
          </div>
        ))}
      </div>
    </>
  )
}
