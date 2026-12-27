import type {
  AlertItem,
  AlertLogItem,
  ArchiveItem,
  ChartResponse,
  CompareResponse,
  EconomicEvent,
  MacroSeriesItem,
  NewsItem,
  NewsTopicsResponse,
  OverviewResponse,
  PortfolioResponse,
  QuoteItem,
  Scene3DResponse,
  ScreenerItem,
  SettingsResponse,
  WatchKeyword,
} from '../types/finance'

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  })
  if (!res.ok) {
    let msg = `请求失败 (${res.status})`
    try {
      const err = await res.json()
      if (err?.detail) msg = err.detail
    } catch {
      // ignore
    }
    throw new Error(msg)
  }
  return res.json() as Promise<T>
}

export const api = {
  getOverview: () => req<OverviewResponse>('/api/overview'),
  getQuotes: (region = 'ALL', assetType = 'ALL') =>
    req<{ items: QuoteItem[] }>(`/api/quotes?region=${encodeURIComponent(region)}&asset_type=${encodeURIComponent(assetType)}`),
  getChart: (symbol: string, range = '6M') =>
    req<ChartResponse>(`/api/chart/${encodeURIComponent(symbol)}?range=${encodeURIComponent(range)}`),
  addWatchlist: (payload: {
    symbol: string
    name: string
    name_zh: string
    region: string
    asset_type: string
    sector: string
    exchange: string
    currency: string
    market_cap_b: number
  }) => req<{ ok: boolean; symbol: string }>('/api/watchlist', { method: 'POST', body: JSON.stringify(payload) }),
  removeWatchlist: (symbol: string) =>
    req<{ ok: boolean }>(`/api/watchlist/${encodeURIComponent(symbol)}`, { method: 'DELETE' }),

  getNews: (params: { q?: string; sentiment?: string; category?: string; region?: string; bookmarked?: boolean }) => {
    const sp = new URLSearchParams()
    if (params.q) sp.set('q', params.q)
    if (params.sentiment && params.sentiment !== 'ALL') sp.set('sentiment', params.sentiment)
    if (params.category && params.category !== 'ALL') sp.set('category', params.category)
    if (params.region && params.region !== 'ALL') sp.set('region', params.region)
    if (params.bookmarked) sp.set('bookmarked', 'true')
    return req<{ items: NewsItem[]; stats: { total: number; bullish: number; neutral: number; bearish: number } }>(`/api/news?${sp.toString()}`)
  },
  toggleBookmark: (id: number) => req<{ ok: boolean; is_bookmarked: boolean }>(`/api/news/${id}/bookmark`, { method: 'POST' }),
  clipNewsToArchive: (id: number) =>
    req<{ ok: boolean; archive_id: number; already_exists: boolean }>(`/api/news/${id}/archive`, { method: 'POST' }),

  getArchives: (params: { q?: string; category?: string; stance?: string } = {}) => {
    const sp = new URLSearchParams()
    if (params.q) sp.set('q', params.q)
    if (params.category && params.category !== 'ALL') sp.set('category', params.category)
    if (params.stance && params.stance !== 'ALL') sp.set('stance', params.stance)
    return req<{ items: ArchiveItem[] }>(`/api/archives?${sp.toString()}`)
  },
  createArchive: (payload: Omit<ArchiveItem, 'id' | 'created_at' | 'updated_at' | 'primary_quote'>) =>
    req<ArchiveItem>('/api/archives', { method: 'POST', body: JSON.stringify(payload) }),
  updateArchive: (id: number, payload: Omit<ArchiveItem, 'id' | 'created_at' | 'updated_at' | 'primary_quote'>) =>
    req<ArchiveItem>(`/api/archives/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteArchive: (id: number) => req<{ ok: boolean }>(`/api/archives/${id}`, { method: 'DELETE' }),

  getMacro: () => req<{ series: MacroSeriesItem[]; events: EconomicEvent[] }>('/api/macro'),
  addEvent: (payload: Omit<EconomicEvent, 'id'>) => req<{ ok: boolean; id: number }>('/api/events', { method: 'POST', body: JSON.stringify(payload) }),
  deleteEvent: (id: number) => req<{ ok: boolean }>(`/api/events/${id}`, { method: 'DELETE' }),

  getAlerts: () => req<{ alerts: AlertItem[]; logs: AlertLogItem[] }>('/api/alerts'),
  createAlert: (payload: { symbol: string; condition: string; threshold: number; note: string }) =>
    req<{ ok: boolean; id: number }>('/api/alerts', { method: 'POST', body: JSON.stringify(payload) }),
  toggleAlert: (id: number) => req<{ ok: boolean }>(`/api/alerts/${id}/toggle`, { method: 'POST' }),
  resetAlert: (id: number) => req<{ ok: boolean }>(`/api/alerts/${id}/reset`, { method: 'POST' }),
  deleteAlert: (id: number) => req<{ ok: boolean }>(`/api/alerts/${id}`, { method: 'DELETE' }),

  getSettings: () => req<SettingsResponse>('/api/settings'),
  updateSettings: (payload: { collector_enabled?: boolean; collector_interval_sec?: number; color_scheme?: string; finnhub_api_key?: string }) =>
    req<{ ok: boolean }>('/api/settings', { method: 'PUT', body: JSON.stringify(payload) }),
  triggerSync: (target: 'all' | 'quotes' | 'news' = 'all') =>
    req<{ ok: boolean; message?: string; quotes?: { message: string }; news?: { message: string } }>(`/api/collector/sync?target=${target}`, { method: 'POST' }),
  addRss: (payload: { name: string; url: string; region: string; category: string }) =>
    req<{ ok: boolean; id: number }>('/api/rss', { method: 'POST', body: JSON.stringify(payload) }),
  toggleRss: (id: number) => req<{ ok: boolean }>(`/api/rss/${id}/toggle`, { method: 'POST' }),
  deleteRss: (id: number) => req<{ ok: boolean }>(`/api/rss/${id}`, { method: 'DELETE' }),
  testRss: (url: string) =>
    req<{ ok: boolean; count: number; sample_title?: string; message: string }>('/api/rss/test', { method: 'POST', body: JSON.stringify({ url }) }),
  compareAssets: (symbols: string[], range = '6M') =>
    req<CompareResponse>(`/api/compare?symbols=${encodeURIComponent(symbols.join(','))}&range=${encodeURIComponent(range)}`),
  generateBriefing: () =>
    req<ArchiveItem>('/api/briefing/generate', { method: 'POST' }),
  getNewsTopics: () =>
    req<NewsTopicsResponse>('/api/news/topics'),
  getScreener: (params: { sector?: string; rating?: string; max_pe?: string; min_div?: string; q?: string } = {}) => {
    const sp = new URLSearchParams()
    if (params.sector && params.sector !== 'ALL') sp.set('sector', params.sector)
    if (params.rating && params.rating !== 'ALL') sp.set('rating', params.rating)
    if (params.max_pe) sp.set('max_pe', params.max_pe)
    if (params.min_div) sp.set('min_div', params.min_div)
    if (params.q) sp.set('q', params.q)
    return req<{ items: ScreenerItem[]; sectors: string[] }>(`/api/screener?${sp.toString()}`)
  },
  get3DScene: () => req<Scene3DResponse>('/api/3d'),
  getPortfolio: () => req<PortfolioResponse>('/api/portfolio'),
  addPortfolio: (payload: { symbol: string; name_zh?: string; shares: number; avg_cost: number; notes?: string }) =>
    req<{ ok: boolean; id: number }>('/api/portfolio', { method: 'POST', body: JSON.stringify(payload) }),
  deletePortfolio: (id: number) => req<{ ok: boolean }>(`/api/portfolio/${id}`, { method: 'DELETE' }),
  getKeywords: () => req<{ items: WatchKeyword[] }>('/api/keywords'),
  addKeyword: (keyword: string, category = '题材') =>
    req<{ ok: boolean; id: number }>('/api/keywords', { method: 'POST', body: JSON.stringify({ keyword, category }) }),
  toggleKeyword: (id: number) => req<{ ok: boolean }>(`/api/keywords/${id}/toggle`, { method: 'POST' }),
  deleteKeyword: (id: number) => req<{ ok: boolean }>(`/api/keywords/${id}`, { method: 'DELETE' }),
  clipUrl: (url: string, save_to_archive = true) =>
    req<{ ok: boolean; title: string; summary: string; archive_id?: number }>('/api/intel/clip-url', {
      method: 'POST',
      body: JSON.stringify({ url, save_to_archive }),
    }),
  resetUniverse: () => req<{ ok: boolean }>('/api/system/reset-universe', { method: 'POST' }),
  livePulse: (withNews = false) =>
    req<{
      ok: boolean
      updated_quotes: number
      news_inserted: number
      duration_ms: number
      ts: string
      quotes: Record<string, { price: number; change: number; change_pct: number; volume: number; turnover_rate: number | null; amount_yi: number | null; pe_ttm: number | null; pb: number | null }>
    }>(`/api/live/pulse?with_news=${withNews ? 'true' : 'false'}`),
}
