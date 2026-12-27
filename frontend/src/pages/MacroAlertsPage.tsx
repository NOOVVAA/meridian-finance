import React, { useEffect, useState } from 'react'
import {
  Bell,
  CalendarClock,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react'
import {
  Area,
  AreaChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { api } from '../services/api'
import type { AlertItem, AlertLogItem, EconomicEvent, MacroSeriesItem, QuoteItem } from '../types/finance'
import { fmtDateTime, fmtPrice } from '../utils/format'

interface MacroAlertsPageProps {
  quotes: QuoteItem[]
  onJumpToSymbol: (sym: string) => void
  onToast: (msg: string, tone?: 'ok' | 'info' | 'err') => void
}

const MACRO_COLORS: Record<string, string> = {
  US_CPI_YOY: '#f59e0b',
  FED_FUNDS: '#3b82f6',
  US_10Y: '#a855f7',
  CN_PMI: '#10b981',
  CN_10Y: '#06b6d4',
  GOLD_OIL_RATIO: '#f97316',
}

export const MacroAlertsPage: React.FC<MacroAlertsPageProps> = ({ quotes, onJumpToSymbol, onToast }) => {
  const [series, setSeries] = useState<MacroSeriesItem[]>([])
  const [events, setEvents] = useState<EconomicEvent[]>([])
  const [alerts, setAlerts] = useState<AlertItem[]>([])
  const [logs, setLogs] = useState<AlertLogItem[]>([])
  const [newAlert, setNewAlert] = useState({
    symbol: 'NVDA',
    condition: 'price_above',
    threshold: '',
    note: '',
  })
  const [newEvent, setNewEvent] = useState({
    event_date: new Date().toISOString().slice(0, 10),
    event_time: '21:30',
    region: 'US',
    title: '',
    importance: 'high' as 'high' | 'medium' | 'low',
    forecast: '',
    previous: '',
  })
  const [showEventForm, setShowEventForm] = useState(false)

  const loadAll = async () => {
    const [mRes, aRes] = await Promise.all([api.getMacro(), api.getAlerts()])
    setSeries(mRes.series)
    setEvents(mRes.events)
    setAlerts(aRes.alerts)
    setLogs(aRes.logs)
  }

  useEffect(() => {
    loadAll()
  }, [])

  const handleCreateAlert = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newAlert.threshold) {
      onToast('请输入阈值', 'err')
      return
    }
    try {
      await api.createAlert({
        symbol: newAlert.symbol,
        condition: newAlert.condition,
        threshold: Number(newAlert.threshold),
        note: newAlert.note,
      })
      onToast('价格/涨跌幅预警已创建', 'ok')
      setNewAlert({ ...newAlert, threshold: '', note: '' })
      await loadAll()
    } catch {
      onToast('创建失败', 'err')
    }
  }

  const condLabel = (c: string) => {
    const map: Record<string, string> = {
      price_above: '价格 ≥',
      price_below: '价格 ≤',
      pct_above: '涨幅 ≥',
      pct_below: '跌幅 ≤',
    }
    return map[c] ?? c
  }

  return (
    <div className="space-y-4">
      {/* Macro Curves Grid */}
      <div>
        <div className="mb-2.5 flex items-center justify-between">
          <h2 className="text-xs font-semibold text-slate-200 tracking-wide">长期宏观周期指标（24个月序列 · 基准归档数据）</h2>
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {series.map((s) => {
            const color = MACRO_COLORS[s.key] ?? '#3b82f6'
            return (
              <div key={s.key} className="term-card p-4">
                <div className="mb-2 flex items-start justify-between">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold text-slate-200">{s.label}</span>
                      <span className="rounded bg-[#1a2232] px-1.5 py-0.2 text-[9px] text-slate-400">{s.region}</span>
                    </div>
                    <div className="mt-1 flex items-baseline gap-2">
                      <span className="font-mono text-xl font-bold tabular text-white">
                        {s.latest}
                        <span className="ml-0.5 text-xs font-normal text-slate-400">{s.unit}</span>
                      </span>
                      <span className={`font-mono text-[11px] tabular ${s.delta > 0 ? 'text-amber-300' : s.delta < 0 ? 'text-emerald-400' : 'text-slate-400'}`}>
                        环比 {s.delta > 0 ? '+' : ''}{s.delta}{s.unit}
                      </span>
                    </div>
                  </div>
                  <span className="font-mono text-[10px] text-slate-500">{s.points[s.points.length - 1]?.date}</span>
                </div>
                <div className="h-[115px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={s.points} margin={{ top: 6, right: 4, left: -24, bottom: 0 }}>
                      <defs>
                        <linearGradient id={`grad-${s.key}`} x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor={color} stopOpacity={0.32} />
                          <stop offset="100%" stopColor={color} stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <XAxis dataKey="date" tick={{ fill: '#64748b', fontSize: 9 }} tickFormatter={(v) => String(v).slice(2)} interval={5} stroke="#1e2636" />
                      <YAxis domain={['auto', 'auto']} tick={{ fill: '#64748b', fontSize: 9 }} stroke="#1e2636" />
                      <Tooltip
                        contentStyle={{ background: '#111620', border: '1px solid #2a364d', borderRadius: 8, fontSize: 11 }}
                        labelStyle={{ color: '#94a3b8' }}
                      />
                      <Area type="monotone" dataKey="value" name={s.label} stroke={color} strokeWidth={2} fill={`url(#grad-${s.key})`} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )
          })}
        </div>
      </div>

      {/* Bottom Split: Alert Manager + Economic Calendar */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* Price Alerts */}
        <div className="term-card p-4 xl:col-span-7 space-y-4">
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-amber-400" />
            <h2 className="text-xs font-semibold text-slate-200 tracking-wide">价格与异动自动预警</h2>
          </div>

          <form onSubmit={handleCreateAlert} className="grid grid-cols-2 gap-2 sm:grid-cols-12 text-xs">
            <select
              value={newAlert.symbol}
              onChange={(e) => setNewAlert({ ...newAlert, symbol: e.target.value })}
              className="col-span-1 sm:col-span-3 rounded-lg border border-[#243045] bg-[#0b0e14] px-2 py-1.5 text-white outline-none"
            >
              {quotes.map((q) => (
                <option key={q.symbol} value={q.symbol}>
                  {q.symbol} {q.name_zh}
                </option>
              ))}
            </select>
            <select
              value={newAlert.condition}
              onChange={(e) => setNewAlert({ ...newAlert, condition: e.target.value })}
              className="col-span-1 sm:col-span-2 rounded-lg border border-[#243045] bg-[#0b0e14] px-2 py-1.5 text-white outline-none"
            >
              <option value="price_above">价格 ≥</option>
              <option value="price_below">价格 ≤</option>
              <option value="pct_above">涨幅 ≥ (%)</option>
              <option value="pct_below">跌幅 ≤ (%)</option>
            </select>
            <input
              type="number"
              step="any"
              required
              value={newAlert.threshold}
              onChange={(e) => setNewAlert({ ...newAlert, threshold: e.target.value })}
              placeholder="目标阈值"
              className="col-span-1 sm:col-span-2 rounded-lg border border-[#243045] bg-[#0b0e14] px-2.5 py-1.5 font-mono text-white outline-none"
            />
            <input
              value={newAlert.note}
              onChange={(e) => setNewAlert({ ...newAlert, note: e.target.value })}
              placeholder="备注说明（可选）"
              className="col-span-1 sm:col-span-3 rounded-lg border border-[#243045] bg-[#0b0e14] px-2.5 py-1.5 text-white outline-none"
            />
            <button
              type="submit"
              className="col-span-2 sm:col-span-2 inline-flex items-center justify-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 font-medium text-white hover:bg-blue-500"
            >
              <Plus className="h-3.5 w-3.5" /> 添加
            </button>
          </form>

          <div className="divide-y divide-[#1a2232]">
            {alerts.map((a) => (
              <div key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-xs">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onJumpToSymbol(a.symbol)}
                      className="font-mono font-semibold text-blue-300 hover:underline"
                    >
                      {a.symbol}
                    </button>
                    <span className="text-slate-200">{a.name_zh}</span>
                    <span className="rounded bg-[#1a2232] px-1.5 py-0.5 font-mono text-[10px] text-amber-300">
                      {condLabel(a.condition)} {a.threshold}{a.condition.startsWith('pct') ? '%' : ''}
                    </span>
                    {a.triggered_at && (
                      <span className="rounded bg-rose-500/20 border border-rose-500/30 px-1.5 py-0.5 text-[10px] text-rose-300">
                        已触发
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-400 tabular">
                    现价 {fmtPrice(a.current_price)} · {a.note || '无备注'}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  {a.triggered_at && (
                    <button
                      type="button"
                      onClick={async () => {
                        await api.resetAlert(a.id)
                        loadAll()
                      }}
                      title="重置预警"
                      className="rounded border border-[#243045] p-1.5 text-slate-400 hover:text-blue-300"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={async () => {
                      await api.toggleAlert(a.id)
                      loadAll()
                    }}
                    className={`rounded px-2 py-1 text-[10px] ${a.enabled ? 'bg-emerald-500/15 text-emerald-300' : 'bg-slate-700/40 text-slate-400'}`}
                  >
                    {a.enabled ? '监控中' : '已停用'}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await api.deleteAlert(a.id)
                      loadAll()
                    }}
                    className="rounded p-1.5 text-slate-500 hover:text-rose-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          {logs.length > 0 && (
            <div className="border-t border-[#1a2232] pt-3">
              <div className="mb-2 text-[11px] font-semibold text-slate-400">近期触发日志</div>
              <div className="space-y-1.5 max-h-40 overflow-y-auto">
                {logs.map((l) => (
                  <div key={l.id} className="rounded bg-rose-500/10 border border-rose-500/20 px-2.5 py-1.5 text-[11px] text-rose-200 flex justify-between gap-2">
                    <span>{l.message}</span>
                    <span className="shrink-0 font-mono text-[10px] text-rose-300/75 tabular">{fmtDateTime(l.created_at)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Economic Calendar */}
        <div className="term-card p-4 xl:col-span-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CalendarClock className="h-4 w-4 text-blue-400" />
              <h2 className="text-xs font-semibold text-slate-200 tracking-wide">全球重要宏观经济事件日历</h2>
            </div>
            <button
              type="button"
              onClick={() => setShowEventForm((v) => !v)}
              className="inline-flex items-center gap-1 rounded-md border border-[#243045] bg-[#141a26] px-2 py-1 text-[10px] text-blue-300 hover:bg-[#1c2536]"
            >
              <Plus className="h-3 w-3" /> {showEventForm ? '收起' : '添加事件'}
            </button>
          </div>
          {showEventForm && (
            <form
              onSubmit={async (e) => {
                e.preventDefault()
                if (!newEvent.title.trim()) return
                await api.addEvent({
                  ...newEvent,
                  actual: null,
                  notes: null,
                  forecast: newEvent.forecast || null,
                  previous: newEvent.previous || null,
                })
                onToast('已添加宏观日历事件', 'ok')
                setNewEvent({ ...newEvent, title: '', forecast: '', previous: '' })
                setShowEventForm(false)
                await loadAll()
              }}
              className="grid grid-cols-2 gap-2 rounded-lg border border-[#243045] bg-[#0b0e14] p-2.5 text-[11px]"
            >
              <input
                type="date"
                value={newEvent.event_date}
                onChange={(e) => setNewEvent({ ...newEvent, event_date: e.target.value })}
                className="rounded border border-[#243045] bg-[#111620] px-2 py-1 text-white outline-none"
              />
              <select
                value={newEvent.region}
                onChange={(e) => setNewEvent({ ...newEvent, region: e.target.value })}
                className="rounded border border-[#243045] bg-[#111620] px-2 py-1 text-white outline-none"
              >
                <option value="US">US 美股</option>
                <option value="CN">CN 中国</option>
                <option value="EU">EU 欧元区</option>
                <option value="JP">JP 日本</option>
              </select>
              <input
                required
                value={newEvent.title}
                onChange={(e) => setNewEvent({ ...newEvent, title: e.target.value })}
                placeholder="事件名称（如 非农/CPI/财报）"
                className="col-span-2 rounded border border-[#243045] bg-[#111620] px-2.5 py-1 text-white outline-none"
              />
              <input
                value={newEvent.forecast}
                onChange={(e) => setNewEvent({ ...newEvent, forecast: e.target.value })}
                placeholder="预期值（可选）"
                className="rounded border border-[#243045] bg-[#111620] px-2 py-1 text-white outline-none"
              />
              <button type="submit" className="rounded bg-blue-600 py-1 font-medium text-white hover:bg-blue-500">
                保存事件
              </button>
            </form>
          )}
          <div className="space-y-2 max-h-[460px] overflow-y-auto pr-1">
            {events.map((ev) => (
              <div key={ev.id} className="group rounded-lg border border-[#1a2232] bg-[#0e131d] p-3">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="font-mono text-slate-400 tabular">{ev.event_date} · {ev.event_time}</span>
                  <div className="flex items-center gap-1.5">
                    <span className={`rounded px-1.5 py-0.5 font-medium ${ev.importance === 'high' ? 'bg-rose-500/15 text-rose-300' : 'bg-amber-500/15 text-amber-300'}`}>
                      {ev.importance === 'high' ? '★★★ 高' : '★★ 中'} · {ev.region}
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        await api.deleteEvent(ev.id)
                        await loadAll()
                      }}
                      className="opacity-0 group-hover:opacity-100 text-slate-500 hover:text-rose-400 transition-opacity"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
                <div className="mt-1 text-xs font-semibold text-slate-100">{ev.title}</div>
                <div className="mt-1.5 flex flex-wrap items-center gap-3 font-mono text-[10px] text-slate-400 tabular">
                  <span>预期 {ev.forecast ?? '—'}</span>
                  <span>前值 {ev.previous ?? '—'}</span>
                  {ev.actual && <span className="rounded bg-blue-500/15 px-1.5 text-blue-300">实际 {ev.actual}</span>}
                </div>
                {ev.notes && <div className="mt-1 text-[11px] text-slate-500">{ev.notes}</div>}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
