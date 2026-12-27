import type { ColorScheme } from '../types/finance'

export function fmtPrice(val: number | null | undefined, currency?: string): string {
  if (val === null || val === undefined || Number.isNaN(val)) return '—'
  const abs = Math.abs(val)
  const digits = abs >= 1000 ? 2 : abs >= 10 ? 2 : abs >= 1 ? 3 : 4
  const formatted = val.toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })
  if (!currency) return formatted
  const prefixMap: Record<string, string> = {
    USD: '$',
    CNY: '¥',
    HKD: 'HK$',
    EUR: '€',
    GBP: '£',
    JPY: '¥',
  }
  return `${prefixMap[currency] ?? ''}${formatted}`
}

export function fmtNum(val: number | null | undefined, digits = 2): string {
  if (val === null || val === undefined || Number.isNaN(val)) return '—'
  return val.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })
}

export function fmtPct(val: number | null | undefined, withSign = true): string {
  if (val === null || val === undefined || Number.isNaN(val)) return '—'
  const sign = withSign && val > 0 ? '+' : ''
  return `${sign}${val.toFixed(2)}%`
}

export function fmtVolume(val: number | null | undefined): string {
  if (!val) return '—'
  if (val >= 1e9) return `${(val / 1e9).toFixed(2)}B`
  if (val >= 1e6) return `${(val / 1e6).toFixed(2)}M`
  if (val >= 1e3) return `${(val / 1e3).toFixed(1)}K`
  return String(Math.round(val))
}

export function fmtCapB(val: number | null | undefined): string {
  if (!val || val <= 0) return '—'
  if (val >= 1000) return `$${(val / 1000).toFixed(2)}T`
  return `$${val.toFixed(0)}B`
}

export function relTimeZh(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const diffSec = Math.max(0, Math.floor((Date.now() - d.getTime()) / 1000))
  if (diffSec < 60) return '刚刚'
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}分钟前`
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}小时前`
  if (diffSec < 86400 * 7) return `${Math.floor(diffSec / 86400)}天前`
  return `${d.getMonth() + 1}月${d.getDate()}日`
}

export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function getTrendColors(scheme: ColorScheme) {
  return scheme === 'cn'
    ? { up: '#ef4444', down: '#10b981', upSoft: 'rgba(239,68,68,0.16)', downSoft: 'rgba(16,185,129,0.16)' }
    : { up: '#10b981', down: '#ef4444', upSoft: 'rgba(16,185,129,0.16)', downSoft: 'rgba(239,68,68,0.16)' }
}

export function sourceMeta(src: string | null | undefined): { label: string; cls: string } {
  const s = (src ?? 'seed').toLowerCase()
  if (s === 'binance') return { label: '币安直连', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' }
  if (s === 'tencent') return { label: '腾讯实时', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' }
  if (s === 'finnhub') return { label: 'Finnhub', cls: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30' }
  if (s === 'yahoo' || s === 'live') return { label: 'Yahoo', cls: 'bg-blue-500/15 text-blue-300 border-blue-500/30' }
  return { label: '基准', cls: 'bg-slate-600/20 text-slate-400 border-slate-500/30' }
}

export function regionLabel(region: string): string {
  const map: Record<string, string> = {
    ALL: '全部',
    US: '美股',
    CN: 'A股',
    HK: '港股',
    EU: '欧股',
    JP: '日股',
    COMMODITY: '大宗商品',
    FX: '外汇利率',
    CRYPTO: '数字资产',
    GLOBAL: '全球',
  }
  return map[region] ?? region
}

export function sentimentMeta(label: string) {
  if (label === 'bullish') return { text: '偏多', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' }
  if (label === 'bearish') return { text: '偏空', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/30' }
  return { text: '中性', cls: 'bg-slate-500/15 text-slate-300 border-slate-500/30' }
}

export function categoryLabel(cat: string): string {
  const map: Record<string, string> = {
    ALL: '全部',
    market: '市场',
    macro: '宏观',
    earnings: '财报',
    tech: 'AI科技',
    commodity: '大宗',
    crypto: '加密',
    policy: '政策',
    thesis: '投资逻辑',
    news_clip: '新闻剪藏',
    memo: '复盘备忘',
  }
  return map[cat] ?? cat
}

export interface MarketSession {
  code: string
  label: string
  open: boolean
  status: string
}

export function getGlobalMarketSessions(now = new Date()): MarketSession[] {
  const toLocalHM = (tz: string) => {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(now)
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
    const wd = get('weekday')
    const h = Number(get('hour'))
    const m = Number(get('minute'))
    return { isWeekend: wd === 'Sat' || wd === 'Sun', mins: h * 60 + m }
  }

  const ny = toLocalHM('America/New_York')
  const sh = toLocalHM('Asia/Shanghai')
  const hk = toLocalHM('Asia/Hong_Kong')
  const ld = toLocalHM('Europe/London')

  const nyOpen = !ny.isWeekend && ny.mins >= 9 * 60 + 30 && ny.mins < 16 * 60
  const shOpen = !sh.isWeekend && ((sh.mins >= 9 * 60 + 30 && sh.mins < 11 * 60 + 30) || (sh.mins >= 13 * 60 && sh.mins < 15 * 60))
  const hkOpen = !hk.isWeekend && ((hk.mins >= 9 * 60 + 30 && hk.mins < 12 * 60) || (hk.mins >= 13 * 60 && hk.mins < 16 * 60))
  const ldOpen = !ld.isWeekend && ld.mins >= 8 * 60 && ld.mins < 16 * 60 + 30

  return [
    { code: 'US', label: '美股', open: nyOpen, status: nyOpen ? '交易中' : ny.isWeekend ? '休市' : ny.mins >= 4 * 60 && ny.mins < 9 * 60 + 30 ? '盘前' : ny.mins >= 16 * 60 && ny.mins < 20 * 60 ? '盘后' : '闭市' },
    { code: 'CN', label: 'A股', open: shOpen, status: shOpen ? '交易中' : '休市' },
    { code: 'HK', label: '港股', open: hkOpen, status: hkOpen ? '交易中' : '休市' },
    { code: 'EU', label: '欧股', open: ldOpen, status: ldOpen ? '交易中' : '休市' },
  ]
}
