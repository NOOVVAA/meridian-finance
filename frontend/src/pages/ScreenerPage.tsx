import React, { useEffect, useState } from 'react'
import { Download, Filter, Search, Sparkles } from 'lucide-react'
import { api } from '../services/api'
import type { ScreenerItem } from '../types/finance'
import { fmtNum, fmtPct, fmtPrice } from '../utils/format'

interface ScreenerPageProps {
  onJumpToSymbol: (sym: string) => void
}

const PRESETS = [
  { label: '全部标的', sector: 'ALL', rating: 'ALL', max_pe: '', min_div: '' },
  { label: '低估值高股息', sector: 'ALL', rating: 'ALL', max_pe: '20', min_div: '3.0' },
  { label: 'AI/半导体主线', sector: '半导体', rating: 'ALL', max_pe: '', min_div: '' },
  { label: '技术多头偏强', sector: 'ALL', rating: 'buy', max_pe: '', min_div: '' },
  { label: '强烈看多信号', sector: 'ALL', rating: 'strong_buy', max_pe: '', min_div: '' },
]

export const ScreenerPage: React.FC<ScreenerPageProps> = ({ onJumpToSymbol }) => {
  const [items, setItems] = useState<ScreenerItem[]>([])
  const [sectors, setSectors] = useState<string[]>([])
  const [sector, setSector] = useState('ALL')
  const [rating, setRating] = useState('ALL')
  const [maxPe, setMaxPe] = useState('')
  const [minDiv, setMinDiv] = useState('')
  const [q, setQ] = useState('')
  const [loading, setLoading] = useState(false)

  const load = async (opts?: { sector?: string; rating?: string; max_pe?: string; min_div?: string; q?: string }) => {
    setLoading(true)
    try {
      const res = await api.getScreener({
        sector: opts?.sector ?? sector,
        rating: opts?.rating ?? rating,
        max_pe: opts?.max_pe ?? maxPe,
        min_div: opts?.min_div ?? minDiv,
        q: opts?.q ?? q,
      })
      setItems(res.items)
      setSectors(res.sectors)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sector, rating])

  const exportCsv = () => {
    const header = '代码,名称,板块,现价,涨跌幅%,换手率%,成交额(亿),总市值(亿),PE(TTM),PB,股息率%,RSI14,技术评级,综合评分\n'
    const body = items
      .map((i) =>
        [
          i.symbol, i.name_zh, i.sector, i.price ?? '', i.change_pct ?? '',
          i.turnover_rate ?? '', i.amount_yi ?? '', i.total_cap_yi ?? '',
          i.pe_ttm ?? '', i.pb ?? '', i.dividend_yield ?? '', i.rsi14 ?? '',
          i.rating, i.score,
        ].join(',')
      )
      .join('\n')
    const blob = new Blob(['\ufeff' + header + body], { type: 'text/csv;charset=utf-8;' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = 'meridian-ashare-screener.csv'
    a.click()
  }

  return (
    <div className="space-y-4">
      <div className="term-card space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 inline-flex items-center gap-1 text-xs font-semibold text-slate-200">
              <Sparkles className="h-3.5 w-3.5 text-amber-400" /> 策略预设：
            </span>
            {PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => {
                  setSector(p.sector)
                  setRating(p.rating)
                  setMaxPe(p.max_pe)
                  setMinDiv(p.min_div)
                  load(p)
                }}
                className="rounded-md border border-[#243045] bg-[#141a26] px-2.5 py-1 text-xs text-slate-300 hover:border-blue-500/40 hover:text-blue-300"
              >
                {p.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={exportCsv}
            className="inline-flex items-center gap-1 rounded-lg border border-[#243045] bg-[#141a26] px-2.5 py-1.5 text-xs text-slate-200 hover:border-blue-500/40"
          >
            <Download className="h-3.5 w-3.5" /> 导出筛选结果
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="flex items-center gap-1.5 rounded-lg border border-[#243045] bg-[#0b0e14] px-2.5 py-1.5 min-w-[180px]">
            <Search className="h-3.5 w-3.5 text-slate-500" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="搜索代码或名称..."
              className="w-full bg-transparent text-white placeholder-slate-500 outline-none"
            />
          </div>
          <select
            value={sector}
            onChange={(e) => setSector(e.target.value)}
            className="rounded-lg border border-[#243045] bg-[#0b0e14] px-2.5 py-1.5 text-white outline-none"
          >
            <option value="ALL">全部行业</option>
            {sectors.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
          <select
            value={rating}
            onChange={(e) => setRating(e.target.value)}
            className="rounded-lg border border-[#243045] bg-[#0b0e14] px-2.5 py-1.5 text-white outline-none"
          >
            <option value="ALL">全部技术评级</option>
            <option value="strong_buy">强烈看多</option>
            <option value="buy">偏多</option>
            <option value="neutral">中性</option>
            <option value="sell">偏空</option>
            <option value="strong_sell">强烈看空</option>
          </select>
          <input
            type="number"
            value={maxPe}
            onChange={(e) => setMaxPe(e.target.value)}
            placeholder="最大 PE(TTM)"
            className="w-28 rounded-lg border border-[#243045] bg-[#0b0e14] px-2.5 py-1.5 font-mono text-white outline-none"
          />
          <input
            type="number"
            step="0.1"
            value={minDiv}
            onChange={(e) => setMinDiv(e.target.value)}
            placeholder="最低股息%"
            className="w-28 rounded-lg border border-[#243045] bg-[#0b0e14] px-2.5 py-1.5 font-mono text-white outline-none"
          />
          <button
            type="button"
            onClick={() => load()}
            className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3.5 py-1.5 font-medium text-white hover:bg-blue-500"
          >
            <Filter className="h-3.5 w-3.5" /> 筛选 ({items.length})
          </button>
        </div>
      </div>

      <div className="term-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#0d121a] text-[10px] text-slate-500">
              <tr>
                <th className="px-4 py-2.5">代码 / 名称</th>
                <th className="px-3 py-2.5">行业</th>
                <th className="px-3 py-2.5 text-right">现价</th>
                <th className="px-3 py-2.5 text-right">涨跌幅</th>
                <th className="px-3 py-2.5 text-right">换手率</th>
                <th className="px-3 py-2.5 text-right">成交额(亿)</th>
                <th className="px-3 py-2.5 text-right">总市值(亿)</th>
                <th className="px-3 py-2.5 text-right">PE(TTM)</th>
                <th className="px-3 py-2.5 text-right">PB</th>
                <th className="px-3 py-2.5 text-right">股息率</th>
                <th className="px-3 py-2.5 text-right">RSI(14)</th>
                <th className="px-3 py-2.5 text-right">20日涨幅</th>
                <th className="px-3 py-2.5 text-center">技术评级</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#182030]">
              {loading && items.length === 0 ? (
                <tr><td colSpan={13} className="py-10 text-center text-slate-500">多因子计算筛选中...</td></tr>
              ) : items.length === 0 ? (
                <tr><td colSpan={13} className="py-10 text-center text-slate-500">没有符合条件的 A股标的</td></tr>
              ) : (
                items.map((it) => (
                  <tr
                    key={it.symbol}
                    onClick={() => onJumpToSymbol(it.symbol)}
                    className="cursor-pointer hover:bg-[#151d2c] transition-colors"
                  >
                    <td className="px-4 py-2.5">
                      <div className="font-semibold text-slate-100">{it.name_zh}</div>
                      <div className="font-mono text-[10px] text-slate-500">{it.symbol}</div>
                    </td>
                    <td className="px-3 py-2.5">
                      <span className="rounded bg-[#1a2232] px-1.5 py-0.5 text-[10px] text-slate-300">{it.sector}</span>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-semibold tabular text-white">{fmtPrice(it.price, 'CNY')}</td>
                    <td className={`px-3 py-2.5 text-right font-mono font-semibold tabular ${(it.change_pct ?? 0) >= 0 ? 'text-up' : 'text-down'}`}>
                      {fmtPct(it.change_pct)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular text-slate-300">{it.turnover_rate ? `${it.turnover_rate.toFixed(2)}%` : '—'}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular text-slate-300">{it.amount_yi ? it.amount_yi.toFixed(1) : '—'}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular text-slate-300">{it.total_cap_yi ? it.total_cap_yi.toFixed(0) : '—'}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular text-slate-200">{it.pe_ttm ? fmtNum(it.pe_ttm, 1) : '—'}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular text-slate-400">{it.pb ? fmtNum(it.pb, 2) : '—'}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular text-amber-300">{it.dividend_yield ? `${it.dividend_yield.toFixed(2)}%` : '—'}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular text-slate-200">{it.rsi14 ?? '—'}</td>
                    <td className={`px-3 py-2.5 text-right font-mono tabular ${(it.ret_20d ?? 0) >= 0 ? 'text-up' : 'text-down'}`}>
                      {it.ret_20d !== null ? fmtPct(it.ret_20d) : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-center">
                      <span className={`inline-flex rounded px-2 py-0.5 text-[10px] font-semibold ${
                        it.score >= 18
                          ? 'bg-up-soft text-up'
                          : it.score <= -18
                          ? 'bg-down-soft text-down'
                          : 'bg-slate-600/20 text-slate-300'
                      }`}>
                        {it.rating} ({it.score > 0 ? `+${it.score}` : it.score})
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
