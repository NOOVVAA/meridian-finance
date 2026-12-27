import React, { useId } from 'react'

interface SparklineProps {
  data: number[]
  color: string
  width?: number
  height?: number
  strokeWidth?: number
  className?: string
}

export const Sparkline: React.FC<SparklineProps> = ({
  data,
  color,
  width = 88,
  height = 28,
  strokeWidth = 1.6,
  className = '',
}) => {
  const gradId = useId().replace(/:/g, '')
  if (!data || data.length < 2) {
    return <div style={{ width, height }} className={`opacity-30 ${className}`} />
  }

  const min = Math.min(...data)
  const max = Math.max(...data)
  const span = max - min || 1
  const padY = 3
  const stepX = width / (data.length - 1)

  const points = data.map((v, i) => {
    const x = i * stepX
    const y = height - padY - ((v - min) / span) * (height - padY * 2)
    return `${x.toFixed(1)},${y.toFixed(1)}`
  })

  const linePath = `M ${points.join(' L ')}`
  const areaPath = `${linePath} L ${width},${height} L 0,${height} Z`

  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className={className} preserveAspectRatio="none">
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity={0.28} />
          <stop offset="100%" stopColor={color} stopOpacity={0.0} />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#${gradId})`} />
      <path d={linePath} fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}
