import React, { useEffect, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import {
  Download,
  Edit3,
  Eye,
  Plus,
  Search,
  Trash2,
  Save,
} from 'lucide-react'
import { api } from '../services/api'
import type { ArchiveItem } from '../types/finance'
import { categoryLabel, fmtDateTime, fmtPrice, sentimentMeta } from '../utils/format'

interface ArchivePageProps {
  onJumpToSymbol: (sym: string) => void
  onToast: (msg: string, tone?: 'ok' | 'info' | 'err') => void
}

const EMPTY_DRAFT = {
  title: '',
  category: 'thesis' as ArchiveItem['category'],
  tickersText: '',
  tagsText: '',
  conviction: 'high' as ArchiveItem['conviction'],
  stance: 'bullish' as ArchiveItem['stance'],
  entry_price: '',
  target_price: '',
  summary: '',
  content: '## 核心逻辑\n- \n\n## 关键跟踪指标\n- [ ] \n\n## 风险提示\n- ',
  source_url: '',
}

export const ArchivePage: React.FC<ArchivePageProps> = ({ onJumpToSymbol, onToast }) => {
  const [items, setItems] = useState<ArchiveItem[]>([])
  const [selected, setSelected] = useState<ArchiveItem | null>(null)
  const [editing, setEditing] = useState(false)
  const [creating, setCreating] = useState(false)
  const [previewTab, setPreviewTab] = useState<'write' | 'preview'>('write')
  const [q, setQ] = useState('')
  const [category, setCategory] = useState('ALL')
  const [stance, setStance] = useState('ALL')
  const [draft, setDraft] = useState(EMPTY_DRAFT)

  const loadArchives = async () => {
    const res = await api.getArchives({ q, category, stance })
    setItems(res.items)
    if (!creating && !editing) {
      if (selected) {
        const refreshed = res.items.find((x) => x.id === selected.id)
        setSelected(refreshed ?? res.items[0] ?? null)
      } else {
        setSelected(res.items[0] ?? null)
      }
    }
  }

  useEffect(() => {
    loadArchives()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category, stance])

  const startCreate = () => {
    setCreating(true)
    setEditing(true)
    setPreviewTab('write')
    setDraft(EMPTY_DRAFT)
  }

  const startEdit = (item: ArchiveItem) => {
    setCreating(false)
    setEditing(true)
    setPreviewTab('write')
    setDraft({
      title: item.title,
      category: item.category,
      tickersText: item.tickers.join(', '),
      tagsText: item.tags.join(', '),
      conviction: item.conviction,
      stance: item.stance,
      entry_price: item.entry_price !== null ? String(item.entry_price) : '',
      target_price: item.target_price !== null ? String(item.target_price) : '',
      summary: item.summary,
      content: item.content,
      source_url: item.source_url ?? '',
    })
  }

  const handleSave = async () => {
    if (!draft.title.trim()) {
      onToast('请填写档案标题', 'err')
      return
    }
    const payload = {
      title: draft.title.trim(),
      category: draft.category,
      tickers: draft.tickersText.split(/[,，\s]+/).map((s) => s.trim().toUpperCase()).filter(Boolean),
      tags: draft.tagsText.split(/[,，]+/).map((s) => s.trim()).filter(Boolean),
      conviction: draft.conviction,
      stance: draft.stance,
      entry_price: draft.entry_price ? Number(draft.entry_price) : null,
      target_price: draft.target_price ? Number(draft.target_price) : null,
      summary: draft.summary.trim(),
      content: draft.content,
      source_url: draft.source_url.trim() || null,
      news_id: selected?.news_id ?? null,
    }
    try {
      let saved: ArchiveItem
      if (creating || !selected) {
        saved = await api.createArchive(payload)
        onToast('已创建长期研究档案', 'ok')
      } else {
        saved = await api.updateArchive(selected.id, payload)
        onToast('研究档案已保存更新', 'ok')
      }
      setEditing(false)
      setCreating(false)
      setSelected(saved)
      await loadArchives()
    } catch {
      onToast('保存失败', 'err')
    }
  }

  const handleDelete = async (id: number) => {
    try {
      await api.deleteArchive(id)
      onToast('已删除档案', 'info')
      setSelected(null)
      setEditing(false)
      await loadArchives()
    } catch {
      onToast('删除失败', 'err')
    }
  }

  const upsidePct =
    selected?.target_price && selected?.primary_quote?.price
      ? ((selected.target_price - selected.primary_quote.price) / selected.primary_quote.price) * 100
      : null

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="term-card flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex flex-1 flex-wrap items-center gap-2 min-w-[240px]">
          <form
            onSubmit={(e) => {
              e.preventDefault()
              loadArchives()
            }}
            className="flex items-center gap-2 rounded-lg border border-[#1E2636] bg-[#0b0e14] px-3 py-1.5 min-w-[220px] flex-1 max-w-sm"
          >
            <Search className="h-3.5 w-3.5 text-slate-500" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="全文检索研报逻辑、标的或标签..."
              className="flex-1 bg-transparent text-xs text-white placeholder-slate-500 outline-none"
            />
          </form>

          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="rounded-lg border border-[#1E2636] bg-[#0b0e14] px-2.5 py-1.5 text-xs text-slate-300 outline-none"
          >
            {['ALL', 'thesis', 'macro', 'earnings', 'news_clip', 'memo'].map((c) => (
              <option key={c} value={c}>{c === 'ALL' ? '全部分类' : categoryLabel(c)}</option>
            ))}
          </select>

          <select
            value={stance}
            onChange={(e) => setStance(e.target.value)}
            className="rounded-lg border border-[#1E2636] bg-[#0b0e14] px-2.5 py-1.5 text-xs text-slate-300 outline-none"
          >
            <option value="ALL">全部观点</option>
            <option value="bullish">偏多</option>
            <option value="neutral">中性</option>
            <option value="bearish">偏空</option>
          </select>
        </div>

        <div className="flex items-center gap-2">
          <a
            href="/api/export/archives-json"
            className="inline-flex items-center gap-1 rounded-lg border border-[#1E2636] bg-[#141a26] px-2.5 py-1.5 text-xs text-slate-300 hover:border-[#2e3c55]"
          >
            <Download className="h-3.5 w-3.5" /> 导出 JSON
          </a>
          <button
            type="button"
            onClick={async () => {
              try {
                const saved = await api.generateBriefing()
                onToast('已生成今日市场复盘简报', 'ok')
                setSelected(saved)
                setCreating(false)
                setEditing(false)
                await loadArchives()
              } catch {
                onToast('生成简报失败', 'err')
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-blue-500/40 bg-blue-500/15 px-3 py-1.5 text-xs font-medium text-blue-200 hover:bg-blue-500/25"
          >
            生成今日复盘
          </button>
          <button
            type="button"
            onClick={startCreate}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500/90 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400"
          >
            <Plus className="h-3.5 w-3.5" /> 新建研究档案
          </button>
        </div>
      </div>

      {/* Main Split */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* Left Archive Index */}
        <div className="term-card overflow-hidden xl:col-span-4" style={{ maxHeight: 'calc(100vh - 210px)' }}>
          <div className="overflow-y-auto h-full divide-y divide-[#1a2232]">
            {items.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-500">暂无档案记录，可新建或从新闻室一键归档</div>
            ) : (
              items.map((item) => {
                const active = !creating && selected?.id === item.id
                const sm = sentimentMeta(item.stance)
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setCreating(false)
                      setEditing(false)
                      setSelected(item)
                    }}
                    className={`block w-full p-3.5 text-left transition-colors ${
                      active ? 'bg-amber-500/10 border-l-2 border-l-amber-400' : 'hover:bg-[#141c2b] border-l-2 border-l-transparent'
                    }`}
                  >
                    <div className="mb-1 flex items-center justify-between gap-2 text-[10px]">
                      <div className="flex items-center gap-1.5">
                        <span className="rounded bg-[#1a2232] px-1.5 py-0.5 text-amber-300 font-medium">
                          {categoryLabel(item.category)}
                        </span>
                        <span className={`rounded border px-1.5 py-0.2 ${sm.cls}`}>{sm.text}</span>
                      </div>
                      <span className="text-slate-500 tabular">{item.updated_at.slice(0, 10)}</span>
                    </div>
                    <h3 className="text-[13px] font-semibold text-slate-100 leading-snug">{item.title}</h3>
                    {item.summary && <p className="mt-1 text-[11px] text-slate-400 line-clamp-2">{item.summary}</p>}
                    <div className="mt-2 flex flex-wrap items-center gap-1">
                      {item.tickers.slice(0, 4).map((t) => (
                        <span key={t} className="rounded bg-blue-500/15 px-1.5 py-0.2 font-mono text-[10px] text-blue-300">
                          {t}
                        </span>
                      ))}
                      <span className="ml-auto text-[10px] text-slate-500">
                        置信度: {item.conviction === 'high' ? '高' : item.conviction === 'low' ? '低' : '中'}
                      </span>
                    </div>
                  </button>
                )
              })
            )}
          </div>
        </div>

        {/* Right Reader / Markdown Editor */}
        <div className="term-card flex flex-col p-5 xl:col-span-8" style={{ minHeight: '540px' }}>
          {editing ? (
            <div className="flex flex-1 flex-col space-y-3">
              <div className="flex items-center justify-between border-b border-[#1a2232] pb-3">
                <h2 className="text-sm font-bold text-white">{creating ? '新建长期研究档案' : '编辑研究档案'}</h2>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setEditing(false)
                      setCreating(false)
                    }}
                    className="rounded-lg border border-[#243045] px-3 py-1.5 text-xs text-slate-300"
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    onClick={handleSave}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-blue-500"
                  >
                    <Save className="h-3.5 w-3.5" /> 保存档案
                  </button>
                </div>
              </div>

              <input
                value={draft.title}
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                placeholder="档案标题（如：2027年全球半导体资本开支跟踪框架）"
                className="w-full rounded-lg border border-[#243045] bg-[#0b0e14] px-3.5 py-2 text-sm font-semibold text-white outline-none focus:border-blue-500"
              />

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 text-xs">
                <label>
                  <span className="text-[10px] text-slate-400">档案分类</span>
                  <select
                    value={draft.category}
                    onChange={(e) => setDraft({ ...draft, category: e.target.value as ArchiveItem['category'] })}
                    className="mt-1 w-full rounded-lg border border-[#243045] bg-[#0b0e14] px-2 py-1.5 text-white outline-none"
                  >
                    <option value="thesis">投资逻辑</option>
                    <option value="macro">宏观研究</option>
                    <option value="earnings">财报复盘</option>
                    <option value="news_clip">新闻剪藏</option>
                    <option value="memo">复盘备忘</option>
                  </select>
                </label>
                <label>
                  <span className="text-[10px] text-slate-400">观点倾向</span>
                  <select
                    value={draft.stance}
                    onChange={(e) => setDraft({ ...draft, stance: e.target.value as ArchiveItem['stance'] })}
                    className="mt-1 w-full rounded-lg border border-[#243045] bg-[#0b0e14] px-2 py-1.5 text-white outline-none"
                  >
                    <option value="bullish">偏多</option>
                    <option value="neutral">中性</option>
                    <option value="bearish">偏空</option>
                  </select>
                </label>
                <label>
                  <span className="text-[10px] text-slate-400">参考建仓价</span>
                  <input
                    type="number"
                    step="any"
                    value={draft.entry_price}
                    onChange={(e) => setDraft({ ...draft, entry_price: e.target.value })}
                    placeholder="可选"
                    className="mt-1 w-full rounded-lg border border-[#243045] bg-[#0b0e14] px-2.5 py-1.5 font-mono text-white outline-none"
                  />
                </label>
                <label>
                  <span className="text-[10px] text-slate-400">目标估值价</span>
                  <input
                    type="number"
                    step="any"
                    value={draft.target_price}
                    onChange={(e) => setDraft({ ...draft, target_price: e.target.value })}
                    placeholder="可选"
                    className="mt-1 w-full rounded-lg border border-[#243045] bg-[#0b0e14] px-2.5 py-1.5 font-mono text-white outline-none"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 text-xs">
                <input
                  value={draft.tickersText}
                  onChange={(e) => setDraft({ ...draft, tickersText: e.target.value })}
                  placeholder="关联代码（逗号分隔，如 NVDA, TSM, GC=F）"
                  className="rounded-lg border border-[#243045] bg-[#0b0e14] px-3 py-1.5 font-mono text-white outline-none"
                />
                <input
                  value={draft.tagsText}
                  onChange={(e) => setDraft({ ...draft, tagsText: e.target.value })}
                  placeholder="标签（逗号分隔，如 AI算力, 长期主线）"
                  className="rounded-lg border border-[#243045] bg-[#0b0e14] px-3 py-1.5 text-white outline-none"
                />
              </div>

              <input
                value={draft.summary}
                onChange={(e) => setDraft({ ...draft, summary: e.target.value })}
                placeholder="一句话核心结论摘要..."
                className="w-full rounded-lg border border-[#243045] bg-[#0b0e14] px-3 py-1.5 text-xs text-white outline-none"
              />

              {/* Markdown Editor + Preview toggle */}
              <div className="flex flex-1 flex-col rounded-lg border border-[#243045] bg-[#0b0e14] overflow-hidden">
                <div className="flex items-center justify-between border-b border-[#1a2232] bg-[#111620] px-3 py-1.5 text-[11px]">
                  <span className="text-slate-400">支持标准 Markdown、表格、引用与任务清单</span>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() => setPreviewTab('write')}
                      className={`inline-flex items-center gap-1 rounded px-2 py-0.5 ${previewTab === 'write' ? 'bg-blue-500/20 text-blue-300' : 'text-slate-400'}`}
                    >
                      <Edit3 className="h-3 w-3" /> 编辑
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewTab('preview')}
                      className={`inline-flex items-center gap-1 rounded px-2 py-0.5 ${previewTab === 'preview' ? 'bg-blue-500/20 text-blue-300' : 'text-slate-400'}`}
                    >
                      <Eye className="h-3 w-3" /> 预览
                    </button>
                  </div>
                </div>
                {previewTab === 'write' ? (
                  <textarea
                    value={draft.content}
                    onChange={(e) => setDraft({ ...draft, content: e.target.value })}
                    className="min-h-[260px] flex-1 resize-none bg-transparent p-3 font-mono text-xs leading-6 text-slate-200 outline-none"
                  />
                ) : (
                  <div className="md-prose min-h-[260px] flex-1 overflow-y-auto p-4">
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>{draft.content}</ReactMarkdown>
                  </div>
                )}
              </div>
            </div>
          ) : selected ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#1a2232] pb-3.5">
                <div className="min-w-0 flex-1">
                  <div className="mb-1.5 flex flex-wrap items-center gap-2 text-[11px]">
                    <span className="rounded bg-amber-500/15 border border-amber-500/30 px-2 py-0.5 text-amber-300 font-medium">
                      {categoryLabel(selected.category)}
                    </span>
                    <span className={`rounded border px-2 py-0.5 ${sentimentMeta(selected.stance).cls}`}>
                      {sentimentMeta(selected.stance).text}
                    </span>
                    <span className="text-slate-400">
                      置信度：{selected.conviction === 'high' ? '高' : selected.conviction === 'low' ? '低' : '中'}
                    </span>
                    <span className="text-slate-500 tabular">更新于 {fmtDateTime(selected.updated_at)}</span>
                  </div>
                  <h2 className="text-lg font-bold text-white leading-snug">{selected.title}</h2>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => startEdit(selected)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#243045] bg-[#141a26] px-2.5 py-1.5 text-xs text-slate-200 hover:bg-[#1c2536]"
                  >
                    <Edit3 className="h-3.5 w-3.5" /> 编辑
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(selected.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-xs text-rose-300 hover:bg-rose-500/20"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* Price Target Tracker */}
              {(selected.entry_price || selected.target_price || selected.primary_quote) && (
                <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  <div className="rounded-lg border border-[#1a2232] bg-[#0d121a] p-2.5">
                    <div className="text-[10px] text-slate-500">主标的现价 ({selected.tickers[0] ?? '—'})</div>
                    <div className="mt-0.5 font-mono text-sm font-bold tabular text-white">
                      {selected.primary_quote ? fmtPrice(selected.primary_quote.price, selected.primary_quote.currency) : '—'}
                    </div>
                  </div>
                  <div className="rounded-lg border border-[#1a2232] bg-[#0d121a] p-2.5">
                    <div className="text-[10px] text-slate-500">观察/建仓锚价</div>
                    <div className="mt-0.5 font-mono text-sm font-semibold tabular text-slate-200">
                      {selected.entry_price ? fmtPrice(selected.entry_price) : '—'}
                    </div>
                  </div>
                  <div className="rounded-lg border border-[#1a2232] bg-[#0d121a] p-2.5">
                    <div className="text-[10px] text-slate-500">长期目标价</div>
                    <div className="mt-0.5 font-mono text-sm font-semibold tabular text-amber-300">
                      {selected.target_price ? fmtPrice(selected.target_price) : '—'}
                    </div>
                  </div>
                  <div className="rounded-lg border border-[#1a2232] bg-[#0d121a] p-2.5">
                    <div className="text-[10px] text-slate-500">较现价潜在空间</div>
                    <div className={`mt-0.5 font-mono text-sm font-bold tabular ${upsidePct !== null && upsidePct >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {upsidePct !== null ? `${upsidePct >= 0 ? '+' : ''}${upsidePct.toFixed(1)}%` : '—'}
                    </div>
                  </div>
                </div>
              )}

              {selected.summary && (
                <div className="mt-3 rounded-lg border border-blue-500/20 bg-blue-500/5 px-3.5 py-2.5 text-xs leading-relaxed text-blue-100/90">
                  <strong className="text-blue-300">核心摘要：</strong>
                  {selected.summary}
                </div>
              )}

              <div className="md-prose mt-4 flex-1 overflow-y-auto pr-1">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{selected.content}</ReactMarkdown>
              </div>

              {(selected.tickers.length > 0 || selected.tags.length > 0) && (
                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[#1a2232] pt-3">
                  {selected.tickers.map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => onJumpToSymbol(t)}
                      className="rounded-md border border-blue-500/30 bg-blue-500/15 px-2 py-0.5 font-mono text-[11px] text-blue-300 hover:bg-blue-500/25"
                    >
                      {t}
                    </button>
                  ))}
                  {selected.tags.map((tg) => (
                    <span key={tg} className="rounded bg-[#1a2232] px-2 py-0.5 text-[11px] text-slate-400">
                      #{tg}
                    </span>
                  ))}
                </div>
              )}
            </>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 text-xs text-slate-500">
              <span>选择左侧研究档案或创建新的长期投资逻辑</span>
              <button
                type="button"
                onClick={startCreate}
                className="rounded-lg bg-amber-500/90 px-3 py-1.5 font-semibold text-slate-950"
              >
                新建第一条档案
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
