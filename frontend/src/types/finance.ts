export type ColorScheme = 'intl' | 'cn'

export type NavTab =
  | 'overview'
  | '3d'
  | 'markets'
  | 'screener'
  | 'compare'
  | 'portfolio'
  | 'news'
  | 'archive'
  | 'macro'
  | 'settings'

export interface QuoteItem {
  symbol: string
  name: string
  name_zh: string
  region: string
  asset_type: 'index' | 'equity' | 'commodity' | 'fx' | 'crypto' | string
  sector: string
  exchange: string
  currency: string
  is_index: number
  is_watchlist: number
  market_cap_b: number
  pe_ratio: number | null
  pb_ratio: number | null
  dividend_yield: number | null
  price: number | null
  prev_close: number | null
  open_price: number | null
  high: number | null
  low: number | null
  change: number | null
  change_pct: number | null
  volume: number | null
  week52_high: number | null
  week52_low: number | null
  data_source: 'live' | 'seed' | 'cache' | string
  updated_at: string | null
  sparkline?: number[]
}

export interface SectorItem {
  sector: string
  change_pct: number
  market_cap_b: number
  count: number
  top_stock: string
  leaders: {
    symbol: string
    name_zh: string
    price: number | null
    change_pct: number
    market_cap_b: number
  }[]
}

export interface MoodInfo {
  score: number
  label: string
  advancers: number
  decliners: number
  flat: number
  vix: number
  news_score: number
  breadth_score: number
}

export interface NewsItem {
  id: number
  uid: string
  title: string
  title_zh: string | null
  summary: string
  url: string
  source: string
  region: string
  category: string
  sentiment_label: 'bullish' | 'bearish' | 'neutral'
  sentiment_score: number
  tickers: string[]
  tags: string[]
  published_at: string
  fetched_at: string
  is_bookmarked: boolean
  is_live: boolean
}

export interface EconomicEvent {
  id: number
  event_date: string
  event_time: string
  region: string
  title: string
  importance: 'high' | 'medium' | 'low'
  actual: string | null
  forecast: string | null
  previous: string | null
  notes: string | null
}

export interface OverviewResponse {
  indices: QuoteItem[]
  benchmarks: QuoteItem[]
  top_gainers: QuoteItem[]
  top_losers: QuoteItem[]
  sectors: SectorItem[]
  mood: MoodInfo
  sentiment_distribution: {
    bullish: number
    neutral: number
    bearish: number
  }
  latest_news: NewsItem[]
  upcoming_events: EconomicEvent[]
  stats: {
    symbols_count: number
    live_quotes_count: number
    news_count: number
    archive_count: number
    triggered_alerts: number
  }
  settings: {
    color_scheme: ColorScheme
    collector_enabled: boolean
    collector_interval_sec: number
    last_sync_at: string
    data_mode: 'live' | 'seed' | string
  }
}

export interface ChartBar {
  date: string
  open: number
  high: number
  low: number
  close: number
  volume: number
  ma5: number | null
  ma20: number | null
  ma60: number | null
  rsi14: number | null
  macd: number | null
  macd_signal: number | null
  macd_hist: number | null
  bb_upper: number | null
  bb_mid: number | null
  bb_lower: number | null
}

export interface TechnicalSummary {
  score: number
  rating: string
  rating_key: string
  rsi14: number | null
  ma5: number | null
  ma20: number | null
  ma60: number | null
  macd: number | null
  macd_signal: number | null
  macd_hist: number | null
  annualized_vol: number
  max_drawdown: number
  support_s1: number
  resistance_r1: number
  range_high: number
  range_low: number
  ret_5d: number | null
  ret_20d: number | null
  ret_60d: number | null
  ret_120d: number | null
  ret_250d: number | null
  signals: {
    name: string
    value: string
    stance: 'bullish' | 'bearish' | 'neutral'
    note: string
  }[]
}

export interface ChartResponse {
  symbol: QuoteItem
  range: string
  bars: ChartBar[]
  summary: TechnicalSummary | null
  related_news: NewsItem[]
}

export interface ArchiveItem {
  id: number
  title: string
  category: 'thesis' | 'macro' | 'earnings' | 'news_clip' | 'memo'
  tickers: string[]
  tags: string[]
  conviction: 'high' | 'medium' | 'low'
  stance: 'bullish' | 'bearish' | 'neutral'
  target_price: number | null
  entry_price: number | null
  summary: string
  content: string
  source_url: string | null
  news_id: number | null
  created_at: string
  updated_at: string
  primary_quote?: {
    price: number
    change_pct: number
    currency: string
  }
}

export interface MacroSeriesItem {
  key: string
  label: string
  unit: string
  region: string
  latest: number
  prev: number
  delta: number
  points: { date: string; value: number }[]
}

export interface AlertItem {
  id: number
  symbol: string
  name_zh: string | null
  condition: 'price_above' | 'price_below' | 'pct_above' | 'pct_below'
  threshold: number
  note: string
  enabled: number
  triggered_at: string | null
  last_checked_at: string | null
  created_at: string
  current_price: number | null
  current_change_pct: number | null
}

export interface AlertLogItem {
  id: number
  alert_id: number
  symbol: string
  message: string
  price: number
  change_pct: number
  created_at: string
}

export interface RssSource {
  id: number
  name: string
  url: string
  region: string
  category: string
  enabled: number
  last_fetched_at: string | null
  last_status: string
  item_count: number
}

export interface CollectorLog {
  id: number
  job_type: string
  status: 'ok' | 'warn' | 'error'
  message: string
  items_processed: number
  duration_ms: number
  created_at: string
}

export interface CompareMetric {
  symbol: string
  name_zh: string
  region: string
  sector: string
  total_return: number
  annualized_return: number
  annualized_vol: number
  sharpe: number
  max_drawdown: number
  win_rate: number
  beta: number | null
  last_price: number
  days: number
}

export interface CompareResponse {
  range: string
  series: Record<string, string | number>[]
  metrics: CompareMetric[]
  correlation: {
    symbols: { symbol: string; name_zh: string }[]
    matrix: (number | null)[][]
  }
}

export interface NewsTopicsResponse {
  tags: { tag: string; count: number }[]
  sources: { source: string; count: number }[]
}

export interface ScreenerItem {
  symbol: string
  name_zh: string
  sector: string
  price: number | null
  change_pct: number | null
  turnover_rate: number | null
  amount_yi: number | null
  total_cap_yi: number | null
  pe_ttm: number | null
  pb: number | null
  dividend_yield: number | null
  rsi14: number | null
  ma20_bias: number | null
  ret_5d: number | null
  ret_20d: number | null
  score: number
  rating: string
  rating_key: string
  annualized_vol: number
}

export interface Node3D {
  symbol: string
  name_zh: string
  sector: string
  price: number
  change_pct: number
  turnover_rate: number
  amount_yi: number
  total_cap_yi: number
  pe_ttm: number | null
  ann_return: number
  ann_vol: number
  sharpe: number
  max_drawdown: number
}

export interface Edge3D {
  source: string
  target: string
  weight: number
}

export interface Scene3DResponse {
  nodes: Node3D[]
  edges: Edge3D[]
}

export interface PortfolioItem {
  id: number
  symbol: string
  name_zh: string
  sector: string | null
  shares: number
  avg_cost: number
  current_price: number | null
  change_pct: number | null
  market_value: number
  cost_value: number
  pnl: number
  pnl_pct: number
  daily_pnl: number
  notes: string
  data_source: string | null
}

export interface PortfolioResponse {
  items: PortfolioItem[]
  summary: {
    total_cost: number
    total_value: number
    total_pnl: number
    total_pnl_pct: number
    total_daily_pnl: number
    positions_count: number
  }
  allocation: { sector: string; value: number; pct: number }[]
}

export interface WatchKeyword {
  id: number
  keyword: string
  category: string
  enabled: number
  hit_count: number
  created_at: string
}

export interface SettingsResponse {
  settings: {
    collector_enabled: boolean
    collector_interval_sec: number
    color_scheme: ColorScheme
    last_sync_at: string
    data_mode: string
    is_syncing: boolean
    has_finnhub_key?: boolean
    finnhub_key_masked?: string
  }
  source_counts?: Record<string, number>
  rss_sources: RssSource[]
  logs: CollectorLog[]
  db_stats: {
    symbols: number
    ohlcv_bars: number
    news: number
    archives: number
    alerts: number
    db_size_kb: number
  }
}
