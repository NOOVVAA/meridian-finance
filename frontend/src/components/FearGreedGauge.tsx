import React from 'react'

interface FearGreedGaugeProps {
  score: number
  label: string
}

export const FearGreedGauge: React.FC<FearGreedGaugeProps> = ({ score, label }) => {
  const clamped = Math.max(0, Math.min(100, score))
  const angleDeg = 180 - (clamped / 100) * 180
  const angleRad = (angleDeg * Math.PI) / 180
  const cx = 100
  const cy = 96
  const r = 74
  const nx = cx + (r - 12) * Math.cos(angleRad)
  const ny = cy - (r - 12) * Math.sin(angleRad)

  const tone =
    clamped >= 68
      ? '#10b981'
      : clamped >= 52
      ? '#34d399'
      : clamped >= 44
      ? '#f59e0b'
      : clamped >= 28
      ? '#f97316'
      : '#ef4444'

  return (
    <div className="flex flex-col items-center">
      <svg viewBox="0 0 200 112" className="w-full max-w-[230px]">
        <defs>
          <linearGradient id="moodGrad" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#ef4444" />
            <stop offset="28%" stopColor="#f97316" />
            <stop offset="50%" stopColor="#f59e0b" />
            <stop offset="76%" stopColor="#34d399" />
            <stop offset="100%" stopColor="#10b981" />
          </linearGradient>
        </defs>
        {/* Background arc */}
        <path
          d="M 26 96 A 74 74 0 0 1 174 96"
          fill="none"
          stroke="#1e2636"
          strokeWidth="12"
          strokeLinecap="round"
        />
        {/* Active gradient arc */}
        <path
          d="M 26 96 A 74 74 0 0 1 174 96"
          fill="none"
          stroke="url(#moodGrad)"
          strokeWidth="12"
          strokeLinecap="round"
          strokeOpacity="0.9"
        />
        {/* Tick marks */}
        {[0, 25, 50, 75, 100].map((v) => {
          const rad = ((180 - (v / 100) * 180) * Math.PI) / 180
          const x1 = cx + (r - 20) * Math.cos(rad)
          const y1 = cy - (r - 20) * Math.sin(rad)
          const x2 = cx + (r - 14) * Math.cos(rad)
          const y2 = cy - (r - 14) * Math.sin(rad)
          return <line key={v} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#475569" strokeWidth="1.5" />
        })}
        {/* Needle */}
        <line x1={cx} y1={cy} x2={nx} y2={ny} stroke="#f1f5f9" strokeWidth="2.5" strokeLinecap="round" />
        <circle cx={cx} cy={cy} r="5.5" fill={tone} stroke="#0b0e14" strokeWidth="2" />
        {/* Labels */}
        <text x="20" y="109" fill="#64748b" fontSize="9.5" textAnchor="middle">恐慌</text>
        <text x="180" y="109" fill="#64748b" fontSize="9.5" textAnchor="middle">贪婪</text>
      </svg>
      <div className="-mt-3 flex items-baseline gap-2">
        <span className="tabular font-mono text-3xl font-bold tracking-tight" style={{ color: tone }}>
          {clamped}
        </span>
        <span className="text-sm font-medium text-slate-300">{label}</span>
      </div>
    </div>
  )
}
