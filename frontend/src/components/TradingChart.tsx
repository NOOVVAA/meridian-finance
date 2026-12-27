import React, { useEffect, useRef, useState } from 'react'
import {
  ColorType,
  CrosshairMode,
  LineStyle,
  createChart,
  type IChartApi,
  type UTCTimestamp,
} from 'lightweight-charts'
import type { ChartBar, ColorScheme } from '../types/finance'
import { fmtNum, fmtVolume, getTrendColors } from '../utils/format'

interface TradingChartProps {
  bars: ChartBar[]
  symbol: string
  colorScheme: ColorScheme
  height?: number
  mode?: 'candle' | 'area'
  showMA?: boolean
  showBB?: boolean
  showVolume?: boolean
}

function toChartTime(dateStr: string): string {
  return dateStr
}

export const TradingChart: React.FC<TradingChartProps> = ({
  bars,
  symbol,
  colorScheme,
  height = 380,
  mode = 'candle',
  showMA = true,
  showBB = false,
  showVolume = true,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const chartRef = useRef<IChartApi | null>(null)
  const [hoverBar, setHoverBar] = useState<ChartBar | null>(null)

  const latestBar = hoverBar ?? (bars.length > 0 ? bars[bars.length - 1] : null)

  useEffect(() => {
    const el = containerRef.current
    if (!el || bars.length === 0) return

    const colors = getTrendColors(colorScheme)
    const chart = createChart(el, {
      width: el.clientWidth,
      height,
      layout: {
        background: { type: ColorType.Solid, color: 'transparent' },
        textColor: '#8b98ad',
        fontFamily: '"JetBrains Mono", "Inter", monospace',
        fontSize: 11,
      },
      grid: {
        vertLines: { color: 'rgba(30, 38, 54, 0.55)' },
        horzLines: { color: 'rgba(30, 38, 54, 0.55)' },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: '#475569', width: 1, style: LineStyle.Dashed, labelBackgroundColor: '#1e293b' },
        horzLine: { color: '#475569', width: 1, style: LineStyle.Dashed, labelBackgroundColor: '#1e293b' },
      },
      rightPriceScale: {
        borderColor: '#1e2636',
        scaleMargins: {
          top: 0.08,
          bottom: showVolume ? 0.24 : 0.08,
        },
      },
      timeScale: {
        borderColor: '#1e2636',
        timeVisible: false,
        rightOffset: 4,
      },
    })
    chartRef.current = chart

    // Map date -> bar for crosshair legend
    const barByDate = new Map<string, ChartBar>()
    bars.forEach((b) => barByDate.set(b.date, b))

    if (mode === 'candle') {
      const candleSeries = chart.addCandlestickSeries({
        upColor: colors.up,
        downColor: colors.down,
        borderUpColor: colors.up,
        borderDownColor: colors.down,
        wickUpColor: colors.up,
        wickDownColor: colors.down,
      })
      candleSeries.setData(
        bars.map((b) => ({
          time: toChartTime(b.date) as unknown as UTCTimestamp,
          open: b.open,
          high: b.high,
          low: b.low,
          close: b.close,
        }))
      )
    } else {
      const lastUp = bars[bars.length - 1].close >= bars[0].close
      const lineColor = lastUp ? colors.up : colors.down
      const areaSeries = chart.addAreaSeries({
        lineColor,
        topColor: lastUp ? colors.upSoft : colors.downSoft,
        bottomColor: 'rgba(11, 14, 20, 0)',
        lineWidth: 2,
      })
      areaSeries.setData(
        bars.map((b) => ({
          time: toChartTime(b.date) as unknown as UTCTimestamp,
          value: b.close,
        }))
      )
    }

    if (showMA) {
      const ma5 = chart.addLineSeries({ color: '#f59e0b', lineWidth: 1, priceLineVisible: false, lastValueVisible: false })
      ma5.setData(
        bars.filter((b) => b.ma5 !== null).map((b) => ({ time: toChartTime(b.date) as unknown as UTCTimestamp, value: b.ma5! }))
      )
      const ma20 = chart.addLineSeries({ color: '#3b82f6', lineWidth: 1, priceLineVisible: false, lastValueVisible: false })
      ma20.setData(
        bars.filter((b) => b.ma20 !== null).map((b) => ({ time: toChartTime(b.date) as unknown as UTCTimestamp, value: b.ma20! }))
      )
      const ma60 = chart.addLineSeries({ color: '#a855f7', lineWidth: 1, priceLineVisible: false, lastValueVisible: false })
      ma60.setData(
        bars.filter((b) => b.ma60 !== null).map((b) => ({ time: toChartTime(b.date) as unknown as UTCTimestamp, value: b.ma60! }))
      )
    }

    if (showBB) {
      const bbU = chart.addLineSeries({
        color: 'rgba(148, 163, 184, 0.55)',
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        priceLineVisible: false,
        lastValueVisible: false,
      })
      bbU.setData(
        bars.filter((b) => b.bb_upper !== null).map((b) => ({ time: toChartTime(b.date) as unknown as UTCTimestamp, value: b.bb_upper! }))
      )
      const bbL = chart.addLineSeries({
        color: 'rgba(148, 163, 184, 0.55)',
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        priceLineVisible: false,
        lastValueVisible: false,
      })
      bbL.setData(
        bars.filter((b) => b.bb_lower !== null).map((b) => ({ time: toChartTime(b.date) as unknown as UTCTimestamp, value: b.bb_lower! }))
      )
    }

    if (showVolume) {
      const volSeries = chart.addHistogramSeries({
        priceFormat: { type: 'volume' },
        priceScaleId: 'volume',
        lastValueVisible: false,
        priceLineVisible: false,
      })
      chart.priceScale('volume').applyOptions({
        scaleMargins: { top: 0.78, bottom: 0.0 },
      })
      volSeries.setData(
        bars.map((b) => ({
          time: toChartTime(b.date) as unknown as UTCTimestamp,
          value: b.volume,
          color: b.close >= b.open ? `${colors.up}55` : `${colors.down}55`,
        }))
      )
    }

    chart.subscribeCrosshairMove((param) => {
      if (!param.time) {
        setHoverBar(null)
        return
      }
      const key = typeof param.time === 'string' ? param.time : ''
      const found = barByDate.get(key)
      setHoverBar(found ?? null)
    })

    chart.timeScale().fitContent()

    const ro = new ResizeObserver((entries) => {
      if (!entries[0]) return
      chart.applyOptions({ width: Math.floor(entries[0].contentRect.width) })
    })
    ro.observe(el)

    return () => {
      ro.disconnect()
      chart.remove()
      chartRef.current = null
    }
  }, [bars, symbol, colorScheme, height, mode, showMA, showBB, showVolume])

  return (
    <div className="relative w-full">
      {latestBar && (
        <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono tabular text-slate-400">
          <span className="text-slate-200 font-semibold">{latestBar.date}</span>
          <span>开 <strong className="text-slate-200">{fmtNum(latestBar.open)}</strong></span>
          <span>高 <strong className="text-slate-200">{fmtNum(latestBar.high)}</strong></span>
          <span>低 <strong className="text-slate-200">{fmtNum(latestBar.low)}</strong></span>
          <span>收 <strong className={latestBar.close >= latestBar.open ? 'text-up' : 'text-down'}>{fmtNum(latestBar.close)}</strong></span>
          <span>量 <strong className="text-slate-300">{fmtVolume(latestBar.volume)}</strong></span>
          {showMA && (
            <>
              <span className="text-amber-400">MA5 {fmtNum(latestBar.ma5)}</span>
              <span className="text-blue-400">MA20 {fmtNum(latestBar.ma20)}</span>
              <span className="text-purple-400">MA60 {fmtNum(latestBar.ma60)}</span>
            </>
          )}
        </div>
      )}
      <div ref={containerRef} style={{ height }} className="w-full" />
    </div>
  )
}
