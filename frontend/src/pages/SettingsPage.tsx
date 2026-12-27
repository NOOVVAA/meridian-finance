import React, { useEffect, useState } from 'react'
import {
  Database,
  Download,
  FlaskConical,
  Plus,
  RefreshCw,
  Rss,
  Trash2,
} from 'lucide-react'
import { api } from '../services/api'
import type { SettingsResponse, WatchKeyword } from '../types/finance'
import { fmtDateTime, sourceMeta } from '../utils/format'

interface SettingsPageProps {
  onToast: (msg: string, tone?: 'ok' | 'info' | 'err') => void
  onSettingsChanged: () => void
}

export const SettingsPage: React.FC<SettingsPageProps> = ({ onToast, onSettingsChanged }) => {
  const [data, setData] = useState<SettingsResponse | null>(null)
  const [syncing, setSyncing] = useState(false)
  const [testingUrl, setTestingUrl] = useState(false)
  const [newRss, setNewRss] = useState({ name: '', url: '', region: 'GLOBAL', category: 'market' })
  const [finnhubKey, setFinnhubKey] = useState('')
  const [keywords, setKeywords] = useState<WatchKeyword[]>([])
  const [newKw, setNewKw] = useState('')
  const [newKwCat, setNewKwCat] = useState('题材')
  const [resetting, setResetting] = useState(false)

  const load = async () => {
    const [res, kwRes] = await Promise.all([api.getSettings(), api.getKeywords()])
    setData(res)
    setKeywords(kwRes.items)
  }

  useEffect(() => {
    load()
  }, [])

  const handleToggleCollector = async () => {
    if (!data) return
    await api.updateSettings({ collector_enabled: !data.settings.collector_enabled })
    onToast(!data.settings.collector_enabled ? '已开启后台定时采集' : '已暂停后台定时采集', 'info')
    await load()
    onSettingsChanged()
  }

  const handleIntervalChange = async (sec: number) => {
    await api.updateSettings({ collector_interval_sec: sec })
    onToast(`采集间隔已更新为 ${sec} 秒`, 'ok')
    await load()
    onSettingsChanged()
  }

  const handleSync = async (target: 'all' | 'quotes' | 'news') => {
    setSyncing(true)
    try {
      const res = await api.triggerSync(target)
      const msg = [res.quotes?.message, res.news?.message].filter(Boolean).join('；') || res.message || '同步完成'
      onToast(msg, 'ok')
      await load()
      onSettingsChanged()
    } catch {
      onToast('同步请求失败', 'err')
    } finally {
      setSyncing(false)
    }
  }

  const handleTestRss = async () => {
    if (!newRss.url.trim()) return
    setTestingUrl(true)
    try {
      const res = await api.testRss(newRss.url)
      onToast(res.message, res.ok ? 'ok' : 'err')
    } finally {
      setTestingUrl(false)
    }
  }

  const handleAddRss = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newRss.name.trim() || !newRss.url.trim()) return
    try {
      await api.addRss(newRss)
      onToast('已添加 RSS 资讯源', 'ok')
      setNewRss({ name: '', url: '', region: 'GLOBAL', category: 'market' })
      await load()
    } catch (err) {
      onToast(err instanceof Error ? err.message : '添加失败', 'err')
    }
  }

  if (!data) {
    return <div className="py-16 text-center text-xs text-slate-500">加载采集设置中...</div>
  }

  return (
    <div className="space-y-4">
      {/* Database Stats Cards */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
        {[
          { k: '监控标的', v: data.db_stats.symbols, cls: 'text-white' },
          { k: '历史K线记录', v: data.db_stats.ohlcv_bars.toLocaleString(), cls: 'text-blue-300' },
          { k: '归档资讯数', v: data.db_stats.news, cls: 'text-emerald-300' },
          { k: '长期研究档案', v: data.db_stats.archives, cls: 'text-amber-300' },
          { k: '活跃预警规则', v: data.db_stats.alerts, cls: 'text-rose-300' },
          { k: 'SQLite 体积', v: `${data.db_stats.db_size_kb} KB`, cls: 'text-slate-200' },
        ].map((c) => (
          <div key={c.k} className="term-card p-3.5">
            <div className="text-[10px] text-slate-500">{c.k}</div>
            <div className={`mt-1 font-mono text-lg font-bold tabular ${c.cls}`}>{c.v}</div>
          </div>
        ))}
      </div>

      {/* Collector Control + Export */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="term-card p-4 xl:col-span-7 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Database className="h-4 w-4 text-blue-400" />
              <h2 className="text-xs font-semibold text-slate-200">自动化数据采集引擎</h2>
            </div>
            <button
              type="button"
              onClick={handleToggleCollector}
              className={`rounded-lg border px-3 py-1 text-xs font-medium ${
                data.settings.collector_enabled
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                  : 'border-slate-600 bg-slate-700/30 text-slate-400'
              }`}
            >
              {data.settings.collector_enabled ? '自动采集中（点击暂停）' : '已暂停（点击启动）'}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-300">
            <span>刷新频率：</span>
            <select
              value={data.settings.collector_interval_sec}
              onChange={(e) => handleIntervalChange(Number(e.target.value))}
              className="rounded-lg border border-[#243045] bg-[#0b0e14] px-2.5 py-1.5 text-white outline-none"
            >
              <option value={60}>每 1 分钟</option>
              <option value={180}>每 3 分钟</option>
              <option value={300}>每 5 分钟</option>
              <option value={900}>每 15 分钟</option>
              <option value={1800}>每 30 分钟</option>
            </select>
            <span className="text-[11px] text-slate-500 tabular">
              最近同步：{fmtDateTime(data.settings.last_sync_at)}
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={syncing}
              onClick={() => handleSync('all')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} /> 全量同步（行情+新闻）
            </button>
            <button
              type="button"
              disabled={syncing}
              onClick={() => handleSync('quotes')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#243045] bg-[#141a26] px-3 py-1.5 text-xs text-slate-200 hover:bg-[#1b2434] disabled:opacity-60"
            >
              仅同步行情K线
            </button>
            <button
              type="button"
              disabled={syncing}
              onClick={() => handleSync('news')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#243045] bg-[#141a26] px-3 py-1.5 text-xs text-slate-200 hover:bg-[#1b2434] disabled:opacity-60"
            >
              仅抓取 RSS 新闻
            </button>
          </div>
          <p className="text-[11px] leading-relaxed text-slate-500">
            说明：后端通过异步任务抓取 Yahoo Finance 公开行情接口及各 RSS/Atom 金融源，并自动写入本地 SQLite 数据库（<code className="font-mono text-slate-400">data/meridian.db</code>）。在离线或接口限流时会自动平滑降级至本地基准/缓存数据，确保分析界面始终完整可用。
          </p>
        </div>

        <div className="term-card p-4 xl:col-span-5 space-y-3">
          <h2 className="text-xs font-semibold text-slate-200">长期数据导出与备份</h2>
          <p className="text-[11px] text-slate-400">随时将您沉淀的投资逻辑、历史新闻和自选行情导出为标准开放格式，便于 Excel、Notion 或 Python 二次分析。</p>
          <div className="space-y-2 pt-1">
            {[
              { href: '/api/export/quotes-csv', title: '导出自选行情快照 (CSV)', desc: '包含现价、涨跌幅、PE、成交量与数据源标识' },
              { href: '/api/export/news-csv', title: '导出全部资讯库 (CSV)', desc: '含时间戳、来源、量化情绪评分及关联代码' },
              { href: '/api/export/archives-json', title: '导出长期研究档案 (JSON)', desc: '完整保留 Markdown 正文、目标价、标签与置信度' },
            ].map((ex) => (
              <a
                key={ex.href}
                href={ex.href}
                className="flex items-center justify-between rounded-lg border border-[#1e2636] bg-[#0d121a] px-3 py-2.5 hover:border-blue-500/40 transition-colors"
              >
                <div>
                  <div className="text-xs font-medium text-slate-100">{ex.title}</div>
                  <div className="text-[10px] text-slate-500">{ex.desc}</div>
                </div>
                <Download className="h-4 w-4 text-blue-400 shrink-0" />
              </a>
            ))}
          </div>
        </div>
      </div>

      {/* Multi-Source Routing & API Key Panel */}
      <div className="term-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xs font-semibold text-slate-200">多源行情融合路由（按市场自动优选更权威数据源）</h2>
          <div className="flex flex-wrap items-center gap-1.5">
            {Object.entries(data.source_counts ?? {}).map(([src, cnt]) => {
              const sm = sourceMeta(src)
              return (
                <span key={src} className={`rounded border px-2 py-0.5 text-[10px] font-mono tabular ${sm.cls}`}>
                  {sm.label} {cnt}
                </span>
              )
            })}
          </div>
        </div>
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3 text-[11px]">
          <div className="rounded-lg border border-[#1a2232] bg-[#0d121a] p-3">
            <div className="font-semibold text-amber-300">数字资产（CRYPTO）</div>
            <div className="mt-1 text-slate-400">主源：<strong className="text-slate-200">Binance 官方直连 API</strong></div>
            <div className="text-slate-500">备源：Yahoo Finance</div>
          </div>
          <div className="rounded-lg border border-[#1a2232] bg-[#0d121a] p-3">
            <div className="font-semibold text-emerald-300">A股 / 港股（CN / HK）</div>
            <div className="mt-1 text-slate-400">实时报价：<strong className="text-slate-200">腾讯财经批量接口</strong></div>
            <div className="text-slate-500">历史K线：Yahoo Finance（自动兜底）</div>
          </div>
          <div className="rounded-lg border border-[#1a2232] bg-[#0d121a] p-3">
            <div className="font-semibold text-cyan-300">美股 / 欧日 / 大宗外汇</div>
            <div className="mt-1 text-slate-400">主源：<strong className="text-slate-200">{data.settings.has_finnhub_key ? 'Finnhub 官方 API + Yahoo K线' : 'Yahoo Finance（可配置官方 Key）'}</strong></div>
            <div className="text-slate-500">本地 Key 仅存于 SQLite</div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
          <input
            type="password"
            value={finnhubKey}
            onChange={(e) => setFinnhubKey(e.target.value)}
            placeholder={data.settings.has_finnhub_key ? `已配置 Finnhub Key (${data.settings.finnhub_key_masked})，输入新值可覆盖` : '可选：输入 Finnhub 免费官方 API Key 提升美股实时权威性'}
            className="flex-1 min-w-[260px] rounded-lg border border-[#243045] bg-[#0b0e14] px-3 py-1.5 font-mono text-white placeholder-slate-500 outline-none focus:border-cyan-500"
          />
          <button
            type="button"
            onClick={async () => {
              await api.updateSettings({ finnhub_api_key: finnhubKey })
              setFinnhubKey('')
              onToast(finnhubKey.trim() ? '已保存 Finnhub API Key，下次同步美股将优先使用官方接口' : '已清除 Finnhub API Key', 'ok')
              await load()
            }}
            className="rounded-lg bg-cyan-600/80 px-3 py-1.5 text-xs font-medium text-white hover:bg-cyan-500"
          >
            保存 Key
          </button>
          <button
            type="button"
            disabled={resetting}
            onClick={async () => {
              setResetting(true)
              try {
                await api.resetUniverse()
                onToast('已重置并同步为纯净 A股 宇宙（保留长期档案与持仓）', 'ok')
                await load()
                onSettingsChanged()
              } catch {
                onToast('重置失败', 'err')
              } finally {
                setResetting(false)
              }
            }}
            className="rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-1.5 text-xs font-medium text-rose-200 hover:bg-rose-500/25 disabled:opacity-50"
          >
            {resetting ? '重建中...' : '重建为纯净 A股 标的池'}
          </button>
        </div>
      </div>

      {/* Keyword Intelligence Subscriptions */}
      <div className="term-card p-4 space-y-3">
        <h2 className="text-xs font-semibold text-slate-200">情报关键词监控订阅（抓取快讯时自动高亮并统计命中次数）</h2>
        <form
          onSubmit={async (e) => {
            e.preventDefault()
            if (!newKw.trim()) return
            try {
              await api.addKeyword(newKw.trim(), newKwCat)
              setNewKw('')
              onToast('已添加情报监控关键词', 'ok')
              await load()
            } catch (err) {
              onToast(err instanceof Error ? err.message : '添加失败', 'err')
            }
          }}
          className="flex flex-wrap gap-2 text-xs"
        >
          <input
            value={newKw}
            onChange={(e) => setNewKw(e.target.value)}
            placeholder="输入关键词（如 固态电池、并购重组、降息、AI眼镜）"
            className="flex-1 min-w-[220px] rounded-lg border border-[#243045] bg-[#0b0e14] px-3 py-1.5 text-white outline-none"
          />
          <select
            value={newKwCat}
            onChange={(e) => setNewKwCat(e.target.value)}
            className="rounded-lg border border-[#243045] bg-[#0b0e14] px-2.5 py-1.5 text-white outline-none"
          >
            <option value="题材">题材</option>
            <option value="宏观">宏观</option>
            <option value="行业">行业</option>
            <option value="公告">公告</option>
            <option value="资金">资金</option>
          </select>
          <button type="submit" className="rounded-lg bg-blue-600 px-3.5 py-1.5 font-medium text-white hover:bg-blue-500">
            添加关键词
          </button>
        </form>
        <div className="flex flex-wrap gap-2">
          {keywords.map((kw) => (
            <span
              key={kw.id}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] ${
                kw.enabled ? 'border-amber-500/40 bg-amber-500/10 text-amber-200' : 'border-slate-700 bg-slate-800/40 text-slate-500'
              }`}
            >
              <button type="button" onClick={async () => { await api.toggleKeyword(kw.id); load() }}>
                {kw.keyword} <span className="ml-1 font-mono text-[10px] opacity-75">[{kw.category}] 命中{kw.hit_count}</span>
              </button>
              <button type="button" onClick={async () => { await api.deleteKeyword(kw.id); load() }} className="hover:text-rose-400">
                <Trash2 className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      </div>

      {/* RSS Sources Manager */}
      <div className="term-card p-4 space-y-3">
        <div className="flex items-center gap-2">
          <Rss className="h-4 w-4 text-amber-400" />
          <h2 className="text-xs font-semibold text-slate-200">RSS / Atom 实时新闻源管理</h2>
        </div>

        <form onSubmit={handleAddRss} className="grid grid-cols-1 gap-2 sm:grid-cols-12 text-xs">
          <input
            required
            value={newRss.name}
            onChange={(e) => setNewRss({ ...newRss, name: e.target.value })}
            placeholder="源名称（如 Reuters Markets）"
            className="sm:col-span-3 rounded-lg border border-[#243045] bg-[#0b0e14] px-3 py-1.5 text-white outline-none"
          />
          <input
            required
            value={newRss.url}
            onChange={(e) => setNewRss({ ...newRss, url: e.target.value })}
            placeholder="https://example.com/rss.xml"
            className="sm:col-span-5 rounded-lg border border-[#243045] bg-[#0b0e14] px-3 py-1.5 font-mono text-white outline-none"
          />
          <select
            value={newRss.region}
            onChange={(e) => setNewRss({ ...newRss, region: e.target.value })}
            className="sm:col-span-1 rounded-lg border border-[#243045] bg-[#0b0e14] px-2 py-1.5 text-white outline-none"
          >
            <option value="GLOBAL">全球</option>
            <option value="US">美股</option>
            <option value="CN">A股</option>
            <option value="HK">港股</option>
            <option value="EU">欧股</option>
          </select>
          <button
            type="button"
            disabled={testingUrl}
            onClick={handleTestRss}
            className="sm:col-span-1 inline-flex items-center justify-center gap-1 rounded-lg border border-[#243045] bg-[#141a26] px-2 py-1.5 text-slate-200 hover:bg-[#1c2536]"
          >
            <FlaskConical className="h-3.5 w-3.5" /> 测试
          </button>
          <button
            type="submit"
            className="sm:col-span-2 inline-flex items-center justify-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 font-medium text-white hover:bg-blue-500"
          >
            <Plus className="h-3.5 w-3.5" /> 添加源
          </button>
        </form>

        <div className="divide-y divide-[#1a2232]">
          {data.rss_sources.map((src) => (
            <div key={src.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-slate-200">{src.name}</span>
                  <span className="rounded bg-[#1a2232] px-1.5 py-0.2 text-[10px] text-slate-400">{src.region}</span>
                  <span className={`text-[10px] font-mono ${src.last_status === 'ok' ? 'text-emerald-400' : src.last_status === 'idle' ? 'text-slate-500' : 'text-amber-400'}`}>
                    {src.last_status}
                  </span>
                </div>
                <div className="mt-0.5 truncate font-mono text-[10px] text-slate-500">{src.url}</div>
              </div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-[10px] text-slate-400 tabular">累计 {src.item_count} 条</span>
                <button
                  type="button"
                  onClick={async () => {
                    await api.toggleRss(src.id)
                    load()
                  }}
                  className={`rounded px-2 py-1 text-[10px] ${src.enabled ? 'bg-emerald-500/15 text-emerald-300' : 'bg-slate-700/40 text-slate-400'}`}
                >
                  {src.enabled ? '启用' : '停用'}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await api.deleteRss(src.id)
                    load()
                  }}
                  className="rounded p-1 text-slate-500 hover:text-rose-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Execution Logs */}
      <div className="term-card p-4">
        <h2 className="mb-2.5 text-xs font-semibold text-slate-200">采集执行日志</h2>
        <div className="max-h-60 overflow-y-auto divide-y divide-[#182030] text-[11px]">
          {data.logs.map((lg) => (
            <div key={lg.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                    lg.status === 'ok' ? 'bg-emerald-400' : lg.status === 'warn' ? 'bg-amber-400' : 'bg-rose-400'
                  }`}
                />
                <span className="font-mono text-[10px] uppercase text-slate-500 w-16 shrink-0">{lg.job_type}</span>
                <span className="text-slate-300">{lg.message}</span>
              </div>
              <div className="shrink-0 font-mono text-[10px] text-slate-500 tabular">
                {lg.duration_ms}ms · {fmtDateTime(lg.created_at)}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
