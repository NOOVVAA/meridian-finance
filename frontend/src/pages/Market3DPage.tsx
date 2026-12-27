import React, { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { Box, Network, RotateCw, ScatterChart } from 'lucide-react'
import { api } from '../services/api'
import type { ColorScheme, Node3D, Scene3DResponse } from '../types/finance'
import { fmtPct } from '../utils/format'

interface Market3DPageProps {
  colorScheme: ColorScheme
  onJumpToSymbol: (sym: string) => void
}

type Mode3D = 'city' | 'constellation' | 'scatter'
type HeightMetric = 'cap' | 'amount' | 'change'

function pickTrendHex(chg: number, scheme: ColorScheme): number {
  const pos = chg >= 0
  const useRed = scheme === 'cn' ? pos : !pos
  const mag = Math.min(1, Math.abs(chg) / 4.0)
  if (Math.abs(chg) < 0.08) return 0x64748b
  if (useRed) {
    return new THREE.Color().setHSL(0.01, 0.78, 0.42 + mag * 0.16).getHex()
  }
  return new THREE.Color().setHSL(0.42, 0.72, 0.34 + mag * 0.18).getHex()
}

export const Market3DPage: React.FC<Market3DPageProps> = ({ colorScheme, onJumpToSymbol }) => {
  const mountRef = useRef<HTMLDivElement | null>(null)
  const [sceneData, setSceneData] = useState<Scene3DResponse | null>(null)
  const [mode, setMode] = useState<Mode3D>('city')
  const [metric, setMetric] = useState<HeightMetric>('cap')
  const [autoRotate, setAutoRotate] = useState(true)
  const [hovered, setHovered] = useState<Node3D | null>(null)
  const [hoverPos, setHoverPos] = useState<{ x: number; y: number }>({ x: 0, y: 0 })

  useEffect(() => {
    api.get3DScene().then(setSceneData).catch(() => {})
  }, [])

  useEffect(() => {
    const container = mountRef.current
    if (!container || !sceneData || sceneData.nodes.length === 0) return

    const width = container.clientWidth || 900
    const height = container.clientHeight || 560

    const scene = new THREE.Scene()
    scene.background = new THREE.Color(0x090d14)
    scene.fog = new THREE.FogExp2(0x090d14, 0.014)

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 200)
    camera.position.set(mode === 'city' ? 22 : 24, mode === 'city' ? 18 : 14, mode === 'city' ? 26 : 26)

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
    renderer.setSize(width, height)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    container.innerHTML = ''
    container.appendChild(renderer.domElement)

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.06
    controls.autoRotate = autoRotate
    controls.autoRotateSpeed = 0.65
    controls.maxDistance = 65
    controls.minDistance = 8

    // Ambient + directional institutional lighting
    scene.add(new THREE.AmbientLight(0x94a3b8, 0.85))
    const keyLight = new THREE.DirectionalLight(0xe2e8f0, 1.35)
    keyLight.position.set(18, 30, 20)
    scene.add(keyLight)
    const rimLight = new THREE.PointLight(0x3b82f6, 1.2, 60)
    rimLight.position.set(-18, 12, -16)
    scene.add(rimLight)

    // Subtle ground grid
    const grid = new THREE.GridHelper(44, 22, 0x243045, 0x151d2c)
    grid.position.y = mode === 'city' ? 0 : -6
    scene.add(grid)

    const pickables: THREE.Mesh[] = []
    const nodeMeshes = new Map<string, THREE.Mesh>()
    const nodes = sceneData.nodes

    const makeLabelSprite = (text: string, subText = '') => {
      const canvas = document.createElement('canvas')
      canvas.width = 256
      canvas.height = 72
      const ctx = canvas.getContext('2d')
      if (!ctx) return null
      ctx.font = 'bold 28px "PingFang SC", "Microsoft YaHei", sans-serif'
      ctx.fillStyle = '#f1f5f9'
      ctx.textAlign = 'center'
      ctx.fillText(text, 128, 30)
      if (subText) {
        ctx.font = '20px "JetBrains Mono", monospace'
        ctx.fillStyle = '#94a3b8'
        ctx.fillText(subText, 128, 56)
      }
      const tex = new THREE.CanvasTexture(canvas)
      const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false })
      const sp = new THREE.Sprite(mat)
      sp.scale.set(4.2, 1.2, 1)
      return sp
    }

    if (mode === 'city') {
      // Group A-share stocks by sector onto a clean architectural plaza
      const bySector = new Map<string, Node3D[]>()
      nodes.forEach((n) => {
        if (!bySector.has(n.sector)) bySector.set(n.sector, [])
        bySector.get(n.sector)!.push(n)
      })
      const sectors = Array.from(bySector.keys())
      const maxVal = Math.max(
        1,
        ...nodes.map((n) =>
          metric === 'cap' ? n.total_cap_yi : metric === 'amount' ? Math.max(1, n.amount_yi) : Math.max(0.5, Math.abs(n.change_pct))
        )
      )

      sectors.forEach((sec, sIdx) => {
        const list = bySector.get(sec)!
        const z = (sIdx - (sectors.length - 1) / 2) * 3.1
        list.forEach((n, iIdx) => {
          const x = (iIdx - (list.length - 1) / 2) * 3.3
          const raw =
            metric === 'cap' ? n.total_cap_yi : metric === 'amount' ? Math.max(0.5, n.amount_yi) : Math.max(0.4, Math.abs(n.change_pct))
          const h = 1.2 + Math.sqrt(raw / maxVal) * 11.5
          const colorHex = pickTrendHex(n.change_pct, colorScheme)

          const geo = new THREE.BoxGeometry(1.7, h, 1.7)
          const mat = new THREE.MeshStandardMaterial({
            color: colorHex,
            emissive: colorHex,
            emissiveIntensity: 0.22,
            roughness: 0.28,
            metalness: 0.35,
          })
          const mesh = new THREE.Mesh(geo, mat)
          mesh.position.set(x, h / 2, z)
          mesh.userData = { node: n }
          scene.add(mesh)
          pickables.push(mesh)
          nodeMeshes.set(n.symbol, mesh)

          const label = makeLabelSprite(n.name_zh, fmtPct(n.change_pct))
          if (label) {
            label.position.set(x, h + 1.0, z)
            scene.add(label)
          }
        })
      })
    } else if (mode === 'constellation') {
      // Arrange nodes in orbital sector rings in 3D space
      const sectors = Array.from(new Set(nodes.map((n) => n.sector)))
      const posMap = new Map<string, THREE.Vector3>()
      nodes.forEach((n, idx) => {
        const sIdx = sectors.indexOf(n.sector)
        const angle = (idx / nodes.length) * Math.PI * 2
        const ringR = 6.5 + (sIdx % 3) * 4.2
        const y = ((sIdx / Math.max(1, sectors.length - 1)) - 0.5) * 11.0 + Math.sin(idx * 1.7) * 1.6
        const vec = new THREE.Vector3(Math.cos(angle) * ringR, y, Math.sin(angle) * ringR)
        posMap.set(n.symbol, vec)

        const r = 0.45 + Math.min(1.0, Math.sqrt(n.total_cap_yi / 22000) * 0.9)
        const colorHex = pickTrendHex(n.change_pct, colorScheme)
        const geo = new THREE.SphereGeometry(r, 24, 24)
        const mat = new THREE.MeshStandardMaterial({
          color: colorHex,
          emissive: colorHex,
          emissiveIntensity: 0.42,
          roughness: 0.2,
          metalness: 0.4,
        })
        const mesh = new THREE.Mesh(geo, mat)
        mesh.position.copy(vec)
        mesh.userData = { node: n }
        scene.add(mesh)
        pickables.push(mesh)
        nodeMeshes.set(n.symbol, mesh)

        const label = makeLabelSprite(n.name_zh)
        if (label) {
          label.position.set(vec.x, vec.y + r + 0.9, vec.z)
          label.scale.set(3.4, 0.95, 1)
          scene.add(label)
        }
      })

      // Glowing correlation links
      sceneData.edges.forEach((edge) => {
        const p1 = posMap.get(edge.source)
        const p2 = posMap.get(edge.target)
        if (!p1 || !p2) return
        const lineGeo = new THREE.BufferGeometry().setFromPoints([p1, p2])
        const lineMat = new THREE.LineBasicMaterial({
          color: 0x60a5fa,
          transparent: true,
          opacity: Math.min(0.65, 0.12 + (edge.weight - 0.4) * 0.8),
        })
        scene.add(new THREE.Line(lineGeo, lineMat))
      })
    } else {
      // 3D Risk (X: Vol) - Return (Y: Ann Return) - Quality (Z: Sharpe) Scatter Space
      const axes = new THREE.AxesHelper(14)
      axes.position.set(-10, -6, -10)
      scene.add(axes)

      nodes.forEach((n) => {
        const x = Math.max(-10, Math.min(12, ((n.ann_vol - 28) / 22) * 10))
        const y = Math.max(-5, Math.min(12, (n.ann_return / 45) * 9))
        const z = Math.max(-10, Math.min(10, (n.sharpe / 2.2) * 8))
        const r = 0.42 + Math.min(0.85, Math.sqrt(n.total_cap_yi / 22000) * 0.85)
        const colorHex = pickTrendHex(n.ann_return, colorScheme)

        const mesh = new THREE.Mesh(
          new THREE.IcosahedronGeometry(r, 1),
          new THREE.MeshStandardMaterial({
            color: colorHex,
            emissive: colorHex,
            emissiveIntensity: 0.35,
            roughness: 0.25,
            metalness: 0.5,
          })
        )
        mesh.position.set(x, y, z)
        mesh.userData = { node: n }
        scene.add(mesh)
        pickables.push(mesh)

        // Drop guide line down to ground plane
        const dropGeo = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(x, y, z),
          new THREE.Vector3(x, -6, z),
        ])
        scene.add(new THREE.Line(dropGeo, new THREE.LineBasicMaterial({ color: 0x334155, transparent: true, opacity: 0.4 })))

        const label = makeLabelSprite(n.name_zh)
        if (label) {
          label.position.set(x, y + r + 0.85, z)
          label.scale.set(3.4, 0.95, 1)
          scene.add(label)
        }
      })
    }

    // Raycaster interaction (hover & click)
    const raycaster = new THREE.Raycaster()
    const pointer = new THREE.Vector2()
    let lastHover: THREE.Mesh | null = null

    const onMove = (ev: MouseEvent) => {
      const rect = renderer.domElement.getBoundingClientRect()
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1
      raycaster.setFromCamera(pointer, camera)
      const hits = raycaster.intersectObjects(pickables, false)
      if (lastHover) {
        ;(lastHover.material as THREE.MeshStandardMaterial).emissiveIntensity = mode === 'city' ? 0.22 : 0.38
        lastHover = null
      }
      if (hits.length > 0) {
        const hitMesh = hits[0].object as THREE.Mesh
        lastHover = hitMesh
        ;(hitMesh.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.85
        setHovered(hitMesh.userData.node as Node3D)
        setHoverPos({ x: ev.clientX - rect.left, y: ev.clientY - rect.top })
        renderer.domElement.style.cursor = 'pointer'
      } else {
        setHovered(null)
        renderer.domElement.style.cursor = 'grab'
      }
    }

    const onClick = () => {
      if (lastHover?.userData?.node?.symbol) {
        onJumpToSymbol(lastHover.userData.node.symbol)
      }
    }

    renderer.domElement.addEventListener('mousemove', onMove)
    renderer.domElement.addEventListener('click', onClick)

    let rafId = 0
    const animate = () => {
      rafId = requestAnimationFrame(animate)
      controls.update()
      renderer.render(scene, camera)
    }
    animate()

    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect
      if (!r || r.width === 0 || r.height === 0) return
      camera.aspect = r.width / r.height
      camera.updateProjectionMatrix()
      renderer.setSize(r.width, r.height)
    })
    ro.observe(container)

    return () => {
      cancelAnimationFrame(rafId)
      ro.disconnect()
      renderer.domElement.removeEventListener('mousemove', onMove)
      renderer.domElement.removeEventListener('click', onClick)
      controls.dispose()
      renderer.dispose()
    }
  }, [sceneData, mode, metric, colorScheme, autoRotate, onJumpToSymbol])

  return (
    <div className="space-y-3">
      {/* Control Toolbar */}
      <div className="term-card flex flex-wrap items-center justify-between gap-3 p-3.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'city' as const, label: '3D 行业市值地形', icon: Box },
            { id: 'constellation' as const, label: '3D 相关性星云网络', icon: Network },
            { id: 'scatter' as const, label: '3D 风险收益空间', icon: ScatterChart },
          ].map((t) => {
            const Icon = t.icon
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setMode(t.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                  mode === t.id
                    ? 'bg-blue-600/25 text-blue-300 border border-blue-500/40'
                    : 'bg-[#0e131d] text-slate-400 border border-[#1e2636] hover:text-slate-200'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            )
          })}
        </div>

        <div className="flex items-center gap-2 text-xs">
          {mode === 'city' && (
            <div className="flex rounded-md border border-[#1e2636] bg-[#0b0e14] p-0.5 text-[11px]">
              {[
                { k: 'cap' as const, label: '高度: 总市值' },
                { k: 'amount' as const, label: '高度: 成交额' },
                { k: 'change' as const, label: '高度: 涨跌强度' },
              ].map((m) => (
                <button
                  key={m.k}
                  type="button"
                  onClick={() => setMetric(m.k)}
                  className={`rounded px-2 py-0.5 ${metric === m.k ? 'bg-blue-600/70 text-white' : 'text-slate-400'}`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            onClick={() => setAutoRotate((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] ${
              autoRotate ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300' : 'border-[#1e2636] text-slate-400'
            }`}
          >
            <RotateCw className={`h-3 w-3 ${autoRotate ? 'animate-spin' : ''}`} style={{ animationDuration: '6s' }} />
            自动旋转
          </button>
        </div>
      </div>

      {/* Interactive WebGL Viewport */}
      <div className="term-card relative overflow-hidden" style={{ height: 'calc(100vh - 205px)', minHeight: 500 }}>
        <div ref={mountRef} className="h-full w-full" />

        {/* Overlay Guide */}
        <div className="pointer-events-none absolute left-4 top-4 rounded-lg border border-[#243045]/80 bg-[#0b0e14]/80 px-3 py-2 text-[11px] text-slate-300 backdrop-blur">
          <div className="font-semibold text-white">
            {mode === 'city'
              ? 'A股行业龙头三维矩阵 · WebGL 实时渲染'
              : mode === 'constellation'
              ? 'A股日收益相关性三维星云（连线 ≥ 0.42）'
              : '三维量化空间（X: 波动率 · Y: 年化收益 · Z: 夏普比率）'}
          </div>
          <div className="mt-0.5 text-[10px] text-slate-400">
            左键拖拽旋转 · 滚轮缩放 · 右键平移 · 悬停查看详情 · 点击柱体/星体直达 K 线
          </div>
        </div>

        {/* Hover HUD Tooltip */}
        {hovered && (
          <div
            className="pointer-events-none absolute z-20 w-56 rounded-xl border border-blue-500/40 bg-[#0d131f]/95 p-3 text-xs shadow-2xl backdrop-blur"
            style={{
              left: Math.min(hoverPos.x + 16, 860),
              top: Math.max(16, hoverPos.y - 20),
            }}
          >
            <div className="flex items-center justify-between">
              <span className="font-bold text-white">{hovered.name_zh}</span>
              <span className="font-mono text-[10px] text-blue-300">{hovered.symbol}</span>
            </div>
            <div className="mt-1 text-[10px] text-slate-400">{hovered.sector}</div>
            <div className="mt-2 grid grid-cols-2 gap-1.5 font-mono tabular text-[11px]">
              <div>现价: <strong className="text-white">¥{hovered.price.toFixed(2)}</strong></div>
              <div>涨跌: <strong className={hovered.change_pct >= 0 ? 'text-up' : 'text-down'}>{fmtPct(hovered.change_pct)}</strong></div>
              <div>总市值: <strong className="text-slate-200">{hovered.total_cap_yi}亿</strong></div>
              <div>PE: <strong className="text-slate-200">{hovered.pe_ttm ?? '—'}</strong></div>
              <div>年化: <strong className="text-slate-200">{fmtPct(hovered.ann_return)}</strong></div>
              <div>夏普: <strong className="text-amber-300">{hovered.sharpe.toFixed(2)}</strong></div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
