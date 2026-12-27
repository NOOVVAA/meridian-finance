import React, { useCallback, useEffect, useState } from 'react'
import { Layout } from './components/Layout'
import { api } from './services/api'
import type { ColorScheme, NavTab, OverviewResponse, QuoteItem } from './types/finance'
import { OverviewPage } from './pages/OverviewPage'
import { Market3DPage } from './pages/Market3DPage'
import { MarketsPage } from './pages/MarketsPage'
import { ScreenerPage } from './pages/ScreenerPage'
import { ComparePage } from './pages/ComparePage'
import { PortfolioPage } from './pages/PortfolioPage'
import { NewsPage } from './pages/NewsPage'
import { ArchivePage } from './pages/ArchivePage'
import { MacroAlertsPage } from './pages/MacroAlertsPage'
import { SettingsPage } from './pages/SettingsPage'

interface Toast {
  id: number
  msg: string
  tone: 'ok' | 'info' | 'err'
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
    }, 3600)
  }, [])

  const loadCoreData = useCallback(async () => {
    try {
      const [ov, qt] = await Promise.all([api.getOverview(), api.getQuotes()])
      setOverview(ov)
      setQuotes(qt.items)
      setColorScheme(ov.settings.color_scheme === 'cn' ? 'cn' : 'intl')
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : '无法连接后端 API 服务')
    }
  }, [])

  useEffect(() => {
    loadCoreData()
  }, [loadCoreData])

  // Apply global CSS convention attribute
  useEffect(() => {
    document.documentElement.setAttribute('data-color-scheme', colorScheme)
  }, [colorScheme])

  // Subscribe to SSE live events (falls back to 60s polling automatically on Vercel Serverless)
  useEffect(() => {
    let fallbackTimer: ReturnType<typeof setInterval> | null = null
    const startPoll = () => {
      if (!fallbackTimer) {
        fallbackTimer = setInterval(() => {
          loadCoreData()
        }, 60000)
      }
    }

    const es = new EventSource('/api/stream')
    es.onmessage = (ev) => {
      try {
        const parsed = JSON.parse(ev.data)
        if (parsed?.type === 'serverless') {
          es.close()
          startPoll()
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
    es.onerror = () => {
      startPoll()
    }
    return () => {
      es.close()
      if (fallbackTimer) clearInterval(fallbackTimer)
    }
  }, [loadCoreData])

  const handleToggleColorScheme = async () => {
    const next: ColorScheme = colorScheme === 'intl' ? 'cn' : 'intl'
    setColorScheme(next)
    try {
      await api.updateSettings({ color_scheme: next })
      pushToast(next === 'cn' ? '已切换为 A股习惯：红涨绿跌' : '已切换为国际标准：绿涨红跌', 'info')
    } catch {
      // keep UI toggle responsive
    }
  }

  const handleSyncNow = async () => {
    if (syncing) return
    setSyncing(true)
    try {
      const res = await api.triggerSync('all')
      await loadCoreData()
      setNewsRefreshSignal((n) => n + 1)
      const msg = [res.quotes?.message, res.news?.message].filter(Boolean).join(' · ') || '同步完成'
      pushToast(msg, 'ok')
    } catch {
      pushToast('实时数据同步失败，已保持本地缓存', 'err')
    } finally {
      setSyncing(false)
    }
  }

  const handleJumpToSymbol = (symbol: string) => {
    setSelectedSymbol(symbol)
    setActiveTab('markets')
  }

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
          <div className="flex h-[70vh] flex-col items-center justify-center gap-3">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-blue-500 border-t-transparent" />
            <div className="text-xs text-slate-400 tracking-wide">正在初始化 Meridian 金融终端...</div>
          </div>
        ) : activeTab === 'overview' ? (
          <OverviewPage
            overview={overview}
            colorScheme={colorScheme}
            onJumpToSymbol={handleJumpToSymbol}
            onNavigate={setActiveTab}
            onToast={pushToast}
          />
        ) : activeTab === '3d' ? (
          <Market3DPage colorScheme={colorScheme} onJumpToSymbol={handleJumpToSymbol} />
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
