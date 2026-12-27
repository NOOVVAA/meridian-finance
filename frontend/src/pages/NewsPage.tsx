import React, { useEffect, useState } from 'react'
import {
  Archive,
  Bookmark,
  Download,
  ExternalLink,
  RefreshCw,
  Search,
} from 'lucide-react'
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts'
import { api } from '../services/api'
import type { NewsItem } from '../types/finance'
import {
  categoryLabel,
  fmtDateTime,
  regionLabel,
  relTimeZh,
  sentimentMeta,
} from '../utils/format'

interface NewsPageProps {
  onJumpToSymbol: (sym: string) => void
  onToast: (msg: string, tone?: 'ok' | 'info' | 'err') => void
  refreshSignal: number
}

export const NewsPage: React.FC<NewsPageProps> = ({ onJumpToSymbol, onToast, refreshSignal }) => {
  const [items, setItems] = useState<NewsItem[]>([])
  const [stats, setStats] = useState({ total: 0, bullish: 0, neutral: 0, bearish: 0 })
  const [selected, setSelected] = useState<NewsItem | null>(null)
  const [q, setQ] = useState('')
  const [sentiment, setSentiment] = useState('ALL')
  const [category, setCategory] = useState('ALL')
  const [region, setRegion] = useState('ALL')
  const [bookmarkedOnly, setBookmarkedOnly] = useState(false)
  const [topics, setTopics] = useState<{ tag: string; count: number }[]>([])
  const [clipUrlInput, setClipUrlInput] = useState('')
  const [clipping, setClipping] = useState(false)
  const [loading, setLoading] = useState(false)
  const [syncingNews, setSyncingNews] = useState(false)

  useEffect(() => {
    api.getNewsTopics().then((res) => setTopics(res.tags)).catch(() => {})
  }, [refreshSignal])

  const loadNews = async () => {
    setLoading(true)
    try {
      const res = await api.getNews({ q, sentiment, category, region, bookmarked: bookmarkedOnly })
      setItems(res.items)
      setStats(res.stats)
      if (!selected && res.items.length > 0) setSelected(res.items[0])
      else if (selected) {
        const updated = res.items.find((x) => x.id === selected.id)
        if (updated) setSelected(updated)
      }
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadNews()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sentiment, category, region, bookmarkedOnly, refreshSignal])

  const handleSyncNews = async () => {
    setSyncingNews(true)
    try {
      const res = await api.triggerSync('news')
      onToast(res.news?.message ?? '新闻采集完成', 'ok')
      await loadNews()
    } catch {
      onToast('采集失败', 'err')
    } finally {
      setSyncingNews(false)
    }
  }

  const handleToggleBookmark = async (item: NewsItem) => {
    try {
      const res = await api.toggleBookmark(item.id)
      setItems((prev) => prev.map((n) => (n.id === item.id ? { ...n, is_bookmarked: res.is_bookmarked } : n)))
      if (selected?.id === item.id) setSelected({ ...item, is_bookmarked: res.is_bookmarked })
    } catch {
      onToast('操作失败', 'err')
    }
  }

  const handleArchive = async (item: NewsItem) => {
    try {
      const res = await api.clipNewsToArchive(item.id)
      setItems((prev) => prev.map((n) => (n.id === item.id ? { ...n, is_bookmarked: true } : n)))
      onToast(res.already_exists ? '该资讯已在长期研究档案中' : '已归档至「长期档案」，可继续补充研报笔记', 'ok')
    } catch {
      onToast('归档失败', 'err')
    }
  }

  const pieData = [
    { name: '偏多', value: stats.bullish, color: '#10b981' },
    { name: '中性', value: stats.neutral, color: '#64748b' },
    { name: '偏空', value: stats.bearish, color: '#ef4444' },
  ]

  return (
    <div className="space-y-4">
      {/* Top Filter & Sentiment Summary Bar */}
      <div className="term-card space-y-2.5 p-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-1 flex-wrap items-center gap-2 min-w-[260px]">
          <form
            onSubmit={(e) => {
              e.preventDefault()
              loadNews()
            }}
            className="flex items-center gap-2 rounded-lg border border-[#1E2636] bg-[#0b0e14] px-3 py-1.5 min-w-[220px] flex-1 max-w-sm"
          >
            <Search className="h-3.5 w-3.5 text-slate-500" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="搜索标题、关键词或股票代码..."
              className="flex-1 bg-transparent text-xs text-white placeholder-slate-500 outline-none"
            />
          </form>

          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="rounded-lg border border-[#1E2636] bg-[#0b0e14] px-2.5 py-1.5 text-xs text-slate-300 outline-none"
          >
            {['ALL', 'market', 'macro', 'earnings', 'tech', 'commodity', 'crypto', 'policy'].map((c) => (
              <option key={c} value={c}>{categoryLabel(c)}主题</option>
            ))}
          </select>

          <select
            value={region}
            onChange={(e) => setRegion(e.target.value)}
            className="rounded-lg border border-[#1E2636] bg-[#0b0e14] px-2.5 py-1.5 text-xs text-slate-300 outline-none"
          >
            {['ALL', 'GLOBAL', 'US', 'CN', 'HK', 'EU', 'JP'].map((r) => (
              <option key={r} value={r}>{regionLabel(r)}</option>
            ))}
          </select>

          <div className="flex rounded-lg border border-[#1E2636] bg-[#0b0e14] p-0.5 text-xs">
            {[
              { k: 'ALL', label: '全部情绪' },
              { k: 'bullish', label: '偏多' },
              { k: 'neutral', label: '中性' },
              { k: 'bearish', label: '偏空' },
            ].map((s) => (
              <button
                key={s.k}
                type="button"
                onClick={() => setSentiment(s.k)}
                className={`rounded px-2.5 py-1 text-[11px] transition-colors ${
                  sentiment === s.k ? 'bg-blue-600/25 text-blue-300' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setBookmarkedOnly((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs ${
              bookmarkedOnly ? 'border-amber-500/40 bg-amber-500/15 text-amber-300' : 'border-[#1E2636] text-slate-400 hover:text-slate-200'
            }`}
          >
            <Bookmark className="h-3.5 w-3.5" /> 收藏夹
          </button>
        </div>

        {/* Sentiment Mini Pie + Actions */}
        <div className="flex items-center gap-4">
          <div className="hidden md:flex items-center gap-2.5">
            <div className="h-10 w-10">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={pieData} dataKey="value" innerRadius={12} outerRadius={18} stroke="none">
                    {pieData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={{ background: '#111620', border: '1px solid #2a364d', borderRadius: 6, fontSize: 11 }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="text-[10px] leading-relaxed tabular">
              <div className="text-slate-400">总计 <strong className="text-white">{stats.total}</strong> 条资讯</div>
              <div className="flex gap-2">
                <span className="text-emerald-400">多 {stats.bullish}</span>
                <span className="text-slate-400">中 {stats.neutral}</span>
                <span className="text-rose-400">空 {stats.bearish}</span>
              </div>
            </div>
          </div>

          <a
            href="/api/export/news-csv"
            className="inline-flex items-center gap-1 rounded-lg border border-[#1E2636] bg-[#141a26] px-2.5 py-1.5 text-xs text-slate-300 hover:border-[#2d3b54]"
          >
            <Download className="h-3.5 w-3.5" /> CSV
          </a>
          <button
            type="button"
            onClick={handleSyncNews}
            disabled={syncingNews}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600/90 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncingNews ? 'animate-spin' : ''}`} />
            抓取 RSS
          </button>
        </div>
        </div>
        {topics.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-[#1a2232] pt-2.5 text-[11px]">
            <span className="text-slate-500 mr-1">高频主题：</span>
            {topics.slice(0, 8).map((t) => (
              <button
                key={t.tag}
                type="button"
                onClick={() => {
                  setQ(t.tag)
                  api.getNews({ q: t.tag, sentiment, category, region, bookmarked: bookmarkedOnly }).then((res) => {
                    setItems(res.items)
                    setStats(res.stats)
                  })
                }}
                className="rounded-full border border-[#243045] bg-[#0e131d] px-2.5 py-0.5 text-slate-300 hover:border-blue-500/40 hover:text-blue-300 transition-colors"
              >
                #{t.tag} <span className="ml-0.5 font-mono text-[10px] text-slate-500 tabular">{t.count}</span>
              </button>
            ))}
          </div>
        )}
        <form
          onSubmit={async (e) => {
            e.preventDefault()
            if (!clipUrlInput.trim()) return
            setClipping(true)
            try {
              const res = await api.clipUrl(clipUrlInput.trim(), true)
              onToast(`已抓取并归档：「${res.title.slice(0, 28)}」`, 'ok')
              setClipUrlInput('')
            } catch (err) {
              onToast(err instanceof Error ? err.message : '抓取失败', 'err')
            } finally {
              setClipping(false)
            }
          }}
          className="flex flex-wrap items-center gap-2 border-t border-[#1a2232] pt-2.5 text-xs"
        >
          <input
            value={clipUrlInput}
            onChange={(e) => setClipUrlInput(e.target.value)}
            placeholder="粘贴任意研报/财经文章 URL，一键提取正文并存入长期档案..."
            className="flex-1 min-w-[260px] rounded-lg border border-[#243045] bg-[#0b0e14] px-3 py-1.5 text-white placeholder-slate-500 outline-none focus:border-amber-500/60"
          />
          <button
            type="submit"
            disabled={clipping}
            className="rounded-lg bg-amber-500/20 border border-amber-500/40 px-3 py-1.5 font-medium text-amber-200 hover:bg-amber-500/30 disabled:opacity-50"
          >
            {clipping ? '抓取中...' : '一键网页剪藏'}
          </button>
        </form>
      </div>

      {/* Split Master-Detail Newsroom */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* Left List */}
        <div className="term-card flex flex-col overflow-hidden xl:col-span-7" style={{ maxHeight: 'calc(100vh - 220px)' }}>
          <div className="flex-1 overflow-y-auto divide-y divide-[#1a2232]">
            {loading && items.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-500">正在加载资讯...</div>
            ) : items.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-500">当前筛选条件下暂无资讯</div>
            ) : (
              items.map((item) => {
                const sm = sentimentMeta(item.sentiment_label)
                const active = selected?.id === item.id
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelected(item)}
                    className={`block w-full p-3.5 text-left transition-colors ${
                      active ? 'bg-blue-500/10 border-l-2 border-l-blue-500' : 'hover:bg-[#141c2b] border-l-2 border-l-transparent'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`rounded border px-1.5 py-0.2 text-[10px] font-medium ${sm.cls}`}>
                          {sm.text} {item.sentiment_score > 0 ? `+${item.sentiment_score}` : item.sentiment_score}
                        </span>
                        <span className="text-[10px] text-slate-400">{item.source}</span>
                        {item.is_live && (
                          <span className="rounded bg-emerald-500/15 px-1 py-0.2 text-[9px] text-emerald-300">LIVE</span>
                        )}
                      </div>
                      <span className="shrink-0 text-[10px] text-slate-500 tabular">{relTimeZh(item.published_at)}</span>
                    </div>
                    <h3 className="text-[13px] font-semibold text-slate-100 leading-snug">{item.title}</h3>
                    <p className="mt-1 text-[11px] text-slate-400 line-clamp-2">{item.summary}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      {item.tags.map((t) => (
                        <span key={t} className="rounded bg-[#1a2232] px-1.5 py-0.5 text-[10px] text-slate-400">#{t}</span>
                      ))}
                      {item.tickers.map((tk) => (
                        <span key={tk} className="rounded bg-blue-500/15 px-1.5 py-0.5 font-mono text-[10px] text-blue-300">{tk}</span>
                      ))}
                      {item.is_bookmarked && <Bookmark className="ml-auto h-3 w-3 text-amber-400 fill-amber-400" />}
                    </div>
                  </button>
                )
              })
            )}
          </div>
        </div>

        {/* Right Detail Reading Pane */}
        <div className="term-card flex flex-col p-5 xl:col-span-5" style={{ minHeight: '420px' }}>
          {selected ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#1a2232]">
                <div className="flex items-center gap-2">
                  <span className={`rounded border px-2 py-0.5 text-[11px] font-semibold ${sentimentMeta(selected.sentiment_label).cls}`}>
                    情绪倾向: {sentimentMeta(selected.sentiment_label).text}
                  </span>
                  <span className="text-[11px] text-slate-400">{regionLabel(selected.region)}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleToggleBookmark(selected)}
                    className={`rounded-lg border px-2.5 py-1 text-xs inline-flex items-center gap-1 ${
                      selected.is_bookmarked
                        ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                        : 'border-[#1E2636] text-slate-300 hover:border-[#2e3c55]'
                    }`}
                  >
                    <Bookmark className={`h-3.5 w-3.5 ${selected.is_bookmarked ? 'fill-amber-400' : ''}`} />
                    {selected.is_bookmarked ? '已收藏' : '收藏'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleArchive(selected)}
                    className="rounded-lg bg-amber-500/20 border border-amber-500/40 px-2.5 py-1 text-xs font-medium text-amber-200 hover:bg-amber-500/30 inline-flex items-center gap-1"
                  >
                    <Archive className="h-3.5 w-3.5" /> 归档研报
                  </button>
                </div>
              </div>

              <h2 className="mt-4 text-base font-bold leading-relaxed text-white">{selected.title}</h2>
              <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] text-slate-400 tabular">
                <span>来源：<strong className="text-slate-200">{selected.source}</strong></span>
                <span>发布：{fmtDateTime(selected.published_at)}</span>
                <span>主题：{categoryLabel(selected.category)}</span>
              </div>

              {/* Sentiment Score Bar */}
              <div className="mt-4 rounded-lg border border-[#1a2232] bg-[#0d121a] p-3">
                <div className="mb-1.5 flex justify-between text-[11px]">
                  <span className="text-slate-400">量化新闻情绪评分</span>
                  <span className="font-mono font-semibold tabular text-slate-200">
                    {selected.sentiment_score > 0 ? `+${selected.sentiment_score}` : selected.sentiment_score} / 1.00
                  </span>
                </div>
                <div className="relative h-2 rounded-full bg-gradient-to-r from-rose-500/60 via-slate-600 to-emerald-500/60">
                  <div
                    className="absolute -top-0.5 h-3 w-2 -translate-x-1/2 rounded-sm bg-white shadow"
                    style={{ left: `${((selected.sentiment_score + 1) / 2) * 100}%` }}
                  />
                </div>
              </div>

              <div className="mt-4 flex-1 text-[13px] leading-7 text-slate-300 whitespace-pre-wrap">
                {selected.summary}
              </div>

              {selected.tickers.length > 0 && (
                <div className="mt-5 border-t border-[#1a2232] pt-3">
                  <div className="mb-2 text-[11px] text-slate-400">关联标的（点击跳转K线深度分析）</div>
                  <div className="flex flex-wrap gap-1.5">
                    {selected.tickers.map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => onJumpToSymbol(t)}
                        className="rounded-md border border-blue-500/30 bg-blue-500/15 px-2.5 py-1 font-mono text-xs text-blue-300 hover:bg-blue-500/25"
                      >
                        {t} →
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="mt-4 pt-3 border-t border-[#1a2232] flex justify-end">
                <a
                  href={selected.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#243045] px-3 py-1.5 text-xs text-blue-300 hover:bg-blue-500/10"
                >
                  打开原文链接 <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            </>
          ) : (
            <div className="flex flex-1 items-center justify-center text-xs text-slate-500">
              从左侧选择一条新闻查看详情、情绪评分与关联标的
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
