import React from 'react'
import type { ColorScheme, SectorItem } from '../types/finance'
import { fmtCapB, fmtPct } from '../utils/format'

interface SectorHeatmapProps {
  sectors: SectorItem[]
  colorScheme: ColorScheme
  onSelectSymbol?: (symbol: string) => void
  compact?: boolean
}

function getHeatColor(chg: number, scheme: ColorScheme): { bg: string; border: string; text: string } {
  const isPos = chg >= 0
  const mag = Math.min(1, Math.abs(chg) / 3.2)
  const useGreen = scheme === 'intl' ? isPos : !isPos

  if (Math.abs(chg) < 0.08) {
    return {
      bg: 'rgba(51, 65, 85, 0.35)',
      border: 'rgba(71, 85, 105, 0.45)',
      text: '#cbd5e1',
    }
  }

  if (useGreen) {
    return {
      bg: `rgba(16, 185, 129, ${(0.12 + mag * 0.42).toFixed(2)})`,
      border: `rgba(16, 185, 129, ${(0.28 + mag * 0.4).toFixed(2)})`,
      text: '#ecfdf5',
    }
  }
  return {
    bg: `rgba(239, 68, 68, ${(0.12 + mag * 0.42).toFixed(2)})`,
    border: `rgba(239, 68, 68, ${(0.28 + mag * 0.4).toFixed(2)})`,
    text: '#fef2f2',
  }
}

export const SectorHeatmap: React.FC<SectorHeatmapProps> = ({
  sectors,
  colorScheme,
  onSelectSymbol,
  compact = false,
}) => {
  const items = compact ? sectors.slice(0, 8) : sectors

  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
      {items.map((sec, idx) => {
        const style = getHeatColor(sec.change_pct, colorScheme)
        const spanWide = !compact && idx < 2 ? 'sm:col-span-2' : ''
        return (
          <button
            key={sec.sector}
            type="button"
            onClick={() => sec.leaders[0] && onSelectSymbol?.(sec.leaders[0].symbol)}
            style={{ backgroundColor: style.bg, borderColor: style.border }}
            className={`group relative flex flex-col justify-between rounded-lg border p-3 text-left transition-all hover:brightness-110 hover:scale-[1.01] ${spanWide} ${compact ? 'min-h-[82px]' : 'min-h-[104px]'}`}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-white/95 tracking-wide">{sec.sector}</div>
                <div className="mt-0.5 text-[10px] text-white/60 tabular">
                  {sec.count}只 · {fmtCapB(sec.market_cap_b)}
                </div>
              </div>
              <span
                className="tabular font-mono text-sm font-bold"
                style={{ color: style.text }}
              >
                {fmtPct(sec.change_pct)}
              </span>
            </div>

            <div className="mt-2.5 flex flex-wrap gap-1">
              {sec.leaders.slice(0, compact ? 2 : 3).map((ld) => (
                <span
                  key={ld.symbol}
                  onClick={(e) => {
                    e.stopPropagation()
                    onSelectSymbol?.(ld.symbol)
                  }}
                  className="inline-flex items-center gap-1 rounded bg-black/25 px-1.5 py-0.5 text-[10px] text-white/85 hover:bg-black/45 transition-colors"
                >
                  <span className="truncate max-w-[60px]">{ld.name_zh}</span>
                  <span className="tabular font-mono opacity-85">{fmtPct(ld.change_pct)}</span>
                </span>
              ))}
            </div>
          </button>
        )
      })}
    </div>
  )
}
