import React, { useEffect, useState } from 'react'
import { Briefcase, Plus, Trash2 } from 'lucide-react'
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts'
import { api } from '../services/api'
import type { PortfolioResponse, QuoteItem } from '../types/finance'
import { fmtPct } from '../utils/format'

interface PortfolioPageProps {
  quotes: QuoteItem[]
  onJumpToSymbol: (sym: string) => void
  onToast: (msg: string, tone?: 'ok' | 'info' | 'err') => void
}

const PIE_COLORS = ['#ef4444', '#3b82f6', '#f59e0b', '#10b981', '#a855f7', '#06b6d4', '#f97316']

export const PortfolioPage: React.FC<PortfolioPageProps> = ({ quotes, onJumpToSymbol, onToast }) => {
  const [data, setData] = useState<PortfolioResponse | null>(null)
  const [form, setForm] = useState({ symbol: '600519.SS', shares: '100', avg_cost: '', notes: '' })

  const load = async () => {
    const res = await api.getPortfolio()
    setData(res)
  }

  useEffect(() => {
    load()
  }, [])

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!form.shares || !form.avg_cost) {
      onToast('请填写股数与成本价', 'err')
      return
    }
    try {
      await api.addPortfolio({
        symbol: form.symbol,
        shares: Number(form.shares),
        avg_cost: Number(form.avg_cost),
        notes: form.notes,
      })
      onToast('持仓记录已添加', 'ok')
      setForm({ ...form, avg_cost: '', notes: '' })
      await load()
    } catch {
      onToast('添加失败', 'err')
    }
  }

  const fmtCny = (v: number) => `¥${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

  return (
    <div className="space-y-4">
      {/* KPI Strip */}
      {data && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="term-card p-4">
            <div className="text-[11px] text-slate-400">总持仓市值</div>
            <div className="mt-1 font-mono text-2xl font-bold tabular text-white">{fmtCny(data.summary.total_value)}</div>
            <div className="mt-0.5 text-[10px] text-slate-500 tabular">成本合计 {fmtCny(data.summary.total_cost)}</div>
          </div>
          <div className="term-card p-4">
            <div className="text-[11px] text-slate-400">累计浮动盈亏</div>
            <div className={`mt-1 font-mono text-2xl font-bold tabular ${data.summary.total_pnl >= 0 ? 'text-up' : 'text-down'}`}>
              {data.summary.total_pnl >= 0 ? '+' : ''}{fmtCny(data.summary.total_pnl)}
            </div>
            <div className={`mt-0.5 font-mono text-[11px] tabular ${data.summary.total_pnl_pct >= 0 ? 'text-up' : 'text-down'}`}>
              {fmtPct(data.summary.total_pnl_pct)}
            </div>
          </div>
          <div className="term-card p-4">
            <div className="text-[11px] text-slate-400">今日盈亏估算</div>
            <div className={`mt-1 font-mono text-2xl font-bold tabular ${data.summary.total_daily_pnl >= 0 ? 'text-up' : 'text-down'}`}>
              {data.summary.total_daily_pnl >= 0 ? '+' : ''}{fmtCny(data.summary.total_daily_pnl)}
            </div>
            <div className="mt-0.5 text-[10px] text-slate-500">基于腾讯实时涨跌幅估算</div>
          </div>
          <div className="term-card p-4">
            <div className="text-[11px] text-slate-400">持仓标的数</div>
            <div className="mt-1 font-mono text-2xl font-bold tabular text-blue-300">{data.summary.positions_count}</div>
            <div className="mt-0.5 text-[10px] text-slate-500">覆盖 {data.allocation.length} 个行业</div>
          </div>
        </div>
      )}

      {/* Main Split: Positions + Sector Allocation Donut */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="term-card p-4 xl:col-span-8 space-y-4">
          <div className="flex items-center gap-2">
            <Briefcase className="h-4 w-4 text-blue-400" />
            <h2 className="text-xs font-semibold text-slate-200">模拟 / 实盘持仓记录（云端永久保存）</h2>
          </div>

          <form onSubmit={handleAdd} className="grid grid-cols-2 gap-2 sm:grid-cols-12 text-xs">
            <select
              value={form.symbol}
              onChange={(e) => setForm({ ...form, symbol: e.target.value })}
              className="col-span-2 sm:col-span-3 rounded-lg border border-[#243045] bg-[#0b0e14] px-2 py-1.5 text-white outline-none"
            >
              {quotes.filter((q) => !q.is_index).map((q) => (
                <option key={q.symbol} value={q.symbol}>{q.symbol} {q.name_zh}</option>
              ))}
            </select>
            <input
              type="number"
              required
              min="1"
              value={form.shares}
              onChange={(e) => setForm({ ...form, shares: e.target.value })}
              placeholder="持股数量"
              className="col-span-1 sm:col-span-2 rounded-lg border border-[#243045] bg-[#0b0e14] px-2.5 py-1.5 font-mono text-white outline-none"
            />
            <input
              type="number"
              step="any"
              required
              value={form.avg_cost}
              onChange={(e) => setForm({ ...form, avg_cost: e.target.value })}
              placeholder="成本均价"
              className="col-span-1 sm:col-span-2 rounded-lg border border-[#243045] bg-[#0b0e14] px-2.5 py-1.5 font-mono text-white outline-none"
            />
            <input
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="买入逻辑备注"
              className="col-span-2 sm:col-span-3 rounded-lg border border-[#243045] bg-[#0b0e14] px-2.5 py-1.5 text-white outline-none"
            />
            <button
              type="submit"
              className="col-span-2 sm:col-span-2 inline-flex items-center justify-center gap-1 rounded-lg bg-blue-600 py-1.5 font-medium text-white hover:bg-blue-500"
            >
              <Plus className="h-3.5 w-3.5" /> 记一笔
            </button>
          </form>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0d121a] text-[10px] text-slate-500">
                <tr>
                  <th className="px-3 py-2">标的</th>
                  <th className="px-3 py-2 text-right">股数</th>
                  <th className="px-3 py-2 text-right">成本 / 现价</th>
                  <th className="px-3 py-2 text-right">市值</th>
                  <th className="px-3 py-2 text-right">浮动盈亏</th>
                  <th className="px-3 py-2 text-right">当日涨跌</th>
                  <th className="px-3 py-2">备注</th>
                  <th className="px-2 py-2 text-center">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#182030]">
                {(data?.items ?? []).map((p) => (
                  <tr key={p.id} className="hover:bg-[#151d2c]">
                    <td className="px-3 py-2.5">
                      <button
                        type="button"
                        onClick={() => onJumpToSymbol(p.symbol)}
                        className="text-left hover:text-blue-300"
                      >
                        <div className="font-semibold text-slate-100">{p.name_zh}</div>
                        <div className="font-mono text-[10px] text-slate-500">{p.symbol}</div>
                      </button>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular text-slate-300">{p.shares}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular">
                      <div className="text-slate-400">¥{p.avg_cost.toFixed(2)}</div>
                      <div className="text-white font-semibold">¥{(p.current_price ?? p.avg_cost).toFixed(2)}</div>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular text-slate-200">{fmtCny(p.market_value)}</td>
                    <td className={`px-3 py-2.5 text-right font-mono font-semibold tabular ${p.pnl >= 0 ? 'text-up' : 'text-down'}`}>
                      <div>{p.pnl >= 0 ? '+' : ''}{fmtCny(p.pnl)}</div>
                      <div className="text-[10px]">{fmtPct(p.pnl_pct)}</div>
                    </td>
                    <td className={`px-3 py-2.5 text-right font-mono tabular ${(p.change_pct ?? 0) >= 0 ? 'text-up' : 'text-down'}`}>
                      {fmtPct(p.change_pct)}
                    </td>
                    <td className="px-3 py-2.5 text-[11px] text-slate-400 max-w-[140px] truncate">{p.notes || '—'}</td>
                    <td className="px-2 py-2.5 text-center">
                      <button
                        type="button"
                        onClick={async () => {
                          await api.deletePortfolio(p.id)
                          onToast('已删除持仓记录', 'info')
                          load()
                        }}
                        className="rounded p-1 text-slate-500 hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Allocation Donut */}
        <div className="term-card p-4 xl:col-span-4">
          <h2 className="mb-2 text-xs font-semibold text-slate-200">行业仓位集中度分布</h2>
          <div className="h-[240px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={data?.allocation ?? []}
                  dataKey="value"
                  nameKey="sector"
                  innerRadius={56}
                  outerRadius={88}
                  paddingAngle={3}
                  stroke="none"
                >
                  {(data?.allocation ?? []).map((_entry, idx) => (
                    <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={{ background: '#111620', border: '1px solid #2a364d', borderRadius: 8, fontSize: 11 }}
                  formatter={(v: unknown) => fmtCny(Number(v))}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-2 space-y-1.5 text-xs">
            {(data?.allocation ?? []).map((a, idx) => (
              <div key={a.sector} className="flex items-center justify-between">
                <span className="flex items-center gap-2 text-slate-300">
                  <span className="h-2.5 w-2.5 rounded-sm" style={{ background: PIE_COLORS[idx % PIE_COLORS.length] }} />
                  {a.sector}
                </span>
                <span className="font-mono tabular text-slate-200">{a.pct}%</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
