import React, { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import {
  ArrowUpRight,
  Building2,
  Camera,
  Layers,
  Mountain,
  Orbit,
  RotateCw,
  Sparkles,
} from 'lucide-react'
import { api } from '../services/api'
import type { ColorScheme, Node3D, OverviewResponse, Scene3DResponse } from '../types/finance'
import { fmtPct } from '../utils/format'

interface Market3DPageProps {
  colorScheme: ColorScheme
  overview?: OverviewResponse | null
  onJumpToSymbol: (sym: string) => void
}

type Mode3D = 'ecosystem' | 'terrain' | 'galaxy'
type DataLens = 'change' | 'liquidity' | 'valuation'
type CameraPreset = 'hero' | 'top' | 'cinematic'

interface SectorAggregate {
  sector: string
  nodes: Node3D[]
  avgChange: number
  totalCap: number
  totalAmount: number
  avgPE: number
  center: THREE.Vector3
  angle: number
}

// ─── Procedural Shaders & Textures (Zero external assets needed) ──────────────

function createSkyDome(): THREE.Mesh {
  const geo = new THREE.SphereGeometry(135, 32, 24)
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color('#02050c') },
      midColor: { value: new THREE.Color('#071022') },
      horizonColor: { value: new THREE.Color('#131f3a') },
      bottomColor: { value: new THREE.Color('#03060d') },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 midColor;
      uniform vec3 horizonColor;
      uniform vec3 bottomColor;
      varying vec3 vWorldPos;
      void main() {
        float h = normalize(vWorldPos).y;
        vec3 col = h >= 0.0
          ? mix(horizonColor, mix(midColor, topColor, pow(clamp(h, 0.0, 1.0), 0.72)), smoothstep(0.0, 0.55, h))
          : mix(horizonColor, bottomColor, smoothstep(0.0, -0.35, h));
        // Subtle atmospheric horizon band glow
        float band = exp(-pow(h * 7.5, 2.0)) * 0.16;
        col += vec3(0.22, 0.36, 0.65) * band;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  })
  return new THREE.Mesh(geo, mat)
}

function createTowerFacadeTexture(hexColor: string, intensity: number): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 128
  c.height = 256
  const ctx = c.getContext('2d')!
  // Deep architectural glass base gradient
  const grad = ctx.createLinearGradient(0, 0, 0, 256)
  grad.addColorStop(0, '#101829')
  grad.addColorStop(0.55, '#090f1c')
  grad.addColorStop(1, '#05080f')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, 128, 256)

  // Horizontal structural floor mullions & lit office bands
  const floors = 28
  for (let i = 0; i < floors; i++) {
    const y = (i / floors) * 256
    const ratioFromTop = 1 - i / floors
    const litProb = 0.22 + intensity * 0.55 * (0.4 + 0.6 * ratioFromTop)
    for (let j = 0; j < 4; j++) {
      const hash = Math.sin(i * 19.3 + j * 7.1) * 43758.5453
      const frac = hash - Math.floor(hash)
      if (frac < litProb) {
        ctx.fillStyle = hexColor
        ctx.globalAlpha = 0.18 + ratioFromTop * 0.48 * frac
        ctx.fillRect(10 + j * 28, y + 2, 20, 4)
      }
    }
    ctx.globalAlpha = 0.18
    ctx.fillStyle = '#334155'
    ctx.fillRect(0, y, 128, 1)
  }
  ctx.globalAlpha = 1
  const tex = new THREE.CanvasTexture(c)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.ClampToEdgeWrapping
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function getLensValue(node: Node3D, lens: DataLens): number {
  if (lens === 'liquidity') return node.turnover_rate || 0
  if (lens === 'valuation') return node.pe_ttm ?? 0
  return node.change_pct || 0
}

function getLensColor(node: Node3D, lens: DataLens, scheme: ColorScheme): THREE.Color {
  if (lens === 'liquidity') {
    const t = Math.min(1, (node.turnover_rate || 0) / 5.5)
    // Deep sapphire -> luminous electric cyan -> warm gold hot money
    if (t < 0.5) return new THREE.Color('#1d4ed8').lerp(new THREE.Color('#06b6d4'), t * 2)
    return new THREE.Color('#06b6d4').lerp(new THREE.Color('#f59e0b'), (t - 0.5) * 2)
  }
  if (lens === 'valuation') {
    const pe = node.pe_ttm
    if (!pe || pe <= 0) return new THREE.Color('#64748b')
    const t = Math.min(1, pe / 85)
    // Cheap emerald -> balanced cobalt -> expensive violet/magenta
    if (t < 0.4) return new THREE.Color('#10b981').lerp(new THREE.Color('#3b82f6'), t / 0.4)
    return new THREE.Color('#3b82f6').lerp(new THREE.Color('#c084fc'), (t - 0.4) / 0.6)
  }
  // Default: A-share 红涨绿跌 (or international flip)
  const chg = node.change_pct || 0
  const pos = chg >= 0
  const useRed = scheme === 'cn' ? pos : !pos
  const mag = Math.min(1, Math.abs(chg) / 4.2)
  if (Math.abs(chg) < 0.08) return new THREE.Color('#64748b')
  if (useRed) {
    return new THREE.Color('#991b1b').lerp(new THREE.Color('#ff4d5a'), 0.35 + mag * 0.65)
  }
  return new THREE.Color('#065f46').lerp(new THREE.Color('#10f0a0'), 0.32 + mag * 0.68)
}

function makeDistrictBadge(title: string, subtitle: string, accentHex: string): THREE.Sprite {
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 128
  const ctx = c.getContext('2d')!
  ctx.clearRect(0, 0, 512, 128)

  // Minimalist borderless underline-accented HUD badge (Palantir/Apple style)
  ctx.fillStyle = 'rgba(7, 11, 20, 0.78)'
  const r = 18
  ctx.beginPath()
  ctx.roundRect(24, 16, 464, 96, r)
  ctx.fill()
  ctx.lineWidth = 2.5
  ctx.strokeStyle = `${accentHex}cc`
  ctx.stroke()

  // Left vertical bar accent
  ctx.fillStyle = accentHex
  ctx.beginPath()
  ctx.roundRect(42, 34, 8, 60, 4)
  ctx.fill()

  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.font = 'bold 36px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif'
  ctx.fillStyle = '#f8fafc'
  ctx.fillText(title, 68, 49)

  ctx.font = '600 24px "JetBrains Mono", Consolas, monospace'
  ctx.fillStyle = accentHex
  ctx.fillText(subtitle, 68, 86)

  const tex = new THREE.CanvasTexture(c)
  tex.anisotropy = 4
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }))
  sp.scale.set(4.9, 1.22, 1)
  return sp
}

function makeCompactPin(name: string, metricText: string, accentHex: string): THREE.Sprite {
  const c = document.createElement('canvas')
  c.width = 384
  c.height = 84
  const ctx = c.getContext('2d')!
  ctx.fillStyle = 'rgba(6, 10, 18, 0.86)'
  ctx.beginPath()
  ctx.roundRect(14, 10, 356, 64, 14)
  ctx.fill()
  ctx.lineWidth = 2
  ctx.strokeStyle = `${accentHex}aa`
  ctx.stroke()

  ctx.fillStyle = accentHex
  ctx.beginPath()
  ctx.arc(36, 42, 6, 0, Math.PI * 2)
  ctx.fill()

  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.font = 'bold 26px "PingFang SC", "Microsoft YaHei", sans-serif'
  ctx.fillStyle = '#f1f5f9'
  ctx.fillText(name, 52, 42)

  ctx.textAlign = 'right'
  ctx.font = '600 22px "JetBrains Mono", monospace'
  ctx.fillStyle = accentHex
  ctx.fillText(metricText, 352, 42)

  const tex = new THREE.CanvasTexture(c)
  tex.anisotropy = 4
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }))
  sp.scale.set(3.4, 0.74, 1)
  return sp
}

export const Market3DPage: React.FC<Market3DPageProps> = ({ colorScheme, overview, onJumpToSymbol }) => {
  const mountRef = useRef<HTMLDivElement | null>(null)
  const camFlyRef = useRef<{ pos: THREE.Vector3; target: THREE.Vector3 } | null>(null)
  const sectorCentersRef = useRef<Map<string, THREE.Vector3>>(new Map())

  const [sceneData, setSceneData] = useState<Scene3DResponse | null>(null)
  const [mode, setMode] = useState<Mode3D>('ecosystem')
  const [lens, setLens] = useState<DataLens>('change')
  const [bloomOn, setBloomOn] = useState(true)
  const [autoRotate, setAutoRotate] = useState(true)
  const [focusSector, setFocusSector] = useState<string>('ALL')
  const [hovered, setHovered] = useState<Node3D | null>(null)
  const [selectedNode, setSelectedNode] = useState<Node3D | null>(null)

  useEffect(() => {
    api.get3DScene().then(setSceneData).catch(() => {})
  }, [])

  const sectorStats = useMemo<SectorAggregate[]>(() => {
    if (!sceneData) return []
    const map = new Map<string, Node3D[]>()
    sceneData.nodes.forEach((n) => {
      if (!map.has(n.sector)) map.set(n.sector, [])
      map.get(n.sector)!.push(n)
    })
    const keys = Array.from(map.keys())
    return keys.map((sec, idx) => {
      const list = map.get(sec)!
      const totalCap = list.reduce((s, x) => s + Math.max(10, x.total_cap_yi), 0)
      const avgChange = list.reduce((s, x) => s + x.change_pct * Math.max(10, x.total_cap_yi), 0) / Math.max(1, totalCap)
      const totalAmount = list.reduce((s, x) => s + (x.amount_yi || 0), 0)
      const peList = list.filter((x) => x.pe_ttm && x.pe_ttm > 0).map((x) => x.pe_ttm!)
      const avgPE = peList.length ? peList.reduce((a, b) => a + b, 0) / peList.length : 0
      const angle = (idx / Math.max(1, keys.length)) * Math.PI * 2
      const ringR = 14.5
      const center = new THREE.Vector3(Math.cos(angle) * ringR, 0, Math.sin(angle) * ringR)
      return { sector: sec, nodes: list, avgChange, totalCap, totalAmount, avgPE, center, angle }
    })
  }, [sceneData])

  const strongestSector = useMemo(() => {
    if (!sectorStats.length) return null
    return [...sectorStats].sort((a, b) => b.avgChange - a.avgChange)[0]
  }, [sectorStats])

  const marketCoreQuote = useMemo(() => {
    return overview?.indices.find((i) => i.symbol === '000001.SS') ?? overview?.indices[0] ?? null
  }, [overview])

  const activeInspectorNode = hovered ?? selectedNode

  const flyToPreset = (preset: CameraPreset) => {
    setFocusSector('ALL')
    if (preset === 'hero') {
      camFlyRef.current = { pos: new THREE.Vector3(24, 17.5, 29), target: new THREE.Vector3(0, 2.2, 0) }
    } else if (preset === 'top') {
      camFlyRef.current = { pos: new THREE.Vector3(0.1, 42, 10), target: new THREE.Vector3(0, 0, 0) }
    } else {
      camFlyRef.current = { pos: new THREE.Vector3(26, 6.5, 20), target: new THREE.Vector3(0, 4.0, 0) }
    }
  }

  const handleSelectSector = (sec: string) => {
    if (sec === 'ALL' || sec === focusSector) {
      setFocusSector('ALL')
      camFlyRef.current = { pos: new THREE.Vector3(24, 17.5, 29), target: new THREE.Vector3(0, 2.2, 0) }
      return
    }
    setFocusSector(sec)
    const center = sectorCentersRef.current.get(sec)
    if (center) {
      const dir = center.clone().normalize()
      const camPos = center.clone().add(dir.multiplyScalar(11.5)).add(new THREE.Vector3(0, 8.2, 0))
      camFlyRef.current = { pos: camPos, target: center.clone().add(new THREE.Vector3(0, 2.5, 0)) }
    }
  }

  useEffect(() => {
    const container = mountRef.current
    if (!container || !sceneData || sectorStats.length === 0) return

    const width = container.clientWidth || 960
    const height = container.clientHeight || 580

    const scene = new THREE.Scene()
    scene.fog = new THREE.FogExp2(0x050914, 0.0088)
    scene.add(createSkyDome())

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 300)
    camera.position.set(24, 17.5, 29)

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
    renderer.setSize(width, height)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.15
    container.innerHTML = ''
    container.appendChild(renderer.domElement)

    const composer = new EffectComposer(renderer)
    composer.addPass(new RenderPass(scene, camera))
    const bloomPass = new UnrealBloomPass(
      new THREE.Vector2(width, height),
      bloomOn ? 0.36 : 0.0,
      0.5,
      0.68
    )
    composer.addPass(bloomPass)
    composer.addPass(new OutputPass())

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.055
    controls.autoRotate = autoRotate && focusSector === 'ALL'
    controls.autoRotateSpeed = 0.36
    controls.maxDistance = 78
    controls.minDistance = 8
    controls.maxPolarAngle = Math.PI / 2.08
    controls.target.set(0, 2.2, 0)
    controls.addEventListener('start', () => {
      camFlyRef.current = null
    })

    // Studio & Atmospheric Lighting
    scene.add(new THREE.HemisphereLight(0x93c5fd, 0x060b16, 0.7))
    const sun = new THREE.DirectionalLight(0xf8fafc, 1.45)
    sun.position.set(24, 42, 22)
    scene.add(sun)
    const rimLeft = new THREE.PointLight(0x3b82f6, 2.4, 80)
    rimLeft.position.set(-24, 18, -18)
    scene.add(rimLeft)
    const rimRight = new THREE.PointLight(0xf43f5e, 1.2, 70)
    rimRight.position.set(22, 12, 16)
    scene.add(rimRight)

    // Distant Parallax Starfield + Subtle Data Dust
    const starCount = 950
    const starPos = new Float32Array(starCount * 3)
    const starCol = new Float32Array(starCount * 3)
    for (let i = 0; i < starCount; i++) {
      const r = 36 + Math.random() * 72
      const theta = Math.random() * Math.PI * 2
      const phi = Math.acos(2 * Math.random() - 1)
      starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta)
      starPos[i * 3 + 1] = Math.abs(r * Math.cos(phi)) * 0.68 + 2
      starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta)
      const col = new THREE.Color().setHSL(0.56 + Math.random() * 0.1, 0.45, 0.65 + Math.random() * 0.35)
      starCol[i * 3] = col.r
      starCol[i * 3 + 1] = col.g
      starCol[i * 3 + 2] = col.b
    }
    const starGeo = new THREE.BufferGeometry()
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3))
    starGeo.setAttribute('color', new THREE.BufferAttribute(starCol, 3))
    const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ size: 0.22, vertexColors: true, transparent: true, opacity: 0.58 }))
    scene.add(stars)

    // Concentric Holographic Radar Foundation
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(38, 72),
      new THREE.MeshStandardMaterial({ color: 0x080e1c, metalness: 0.85, roughness: 0.28 })
    )
    floor.rotation.x = -Math.PI / 2
    floor.position.y = -0.05
    scene.add(floor)

    ;[6.5, 14.5, 22.8, 31.0].forEach((rad, i) => {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(rad - 0.05, rad + 0.05, 128),
        new THREE.MeshBasicMaterial({
          color: i === 1 ? 0x3b82f6 : 0x1e2d4a,
          transparent: true,
          opacity: i === 1 ? 0.52 : 0.35,
          side: THREE.DoubleSide,
        })
      )
      ring.rotation.x = -Math.PI / 2
      ring.position.y = 0.01
      scene.add(ring)
    })

    // Subtle radial degree spokes (Bloomberg Command Desk feel)
    const spokePts: THREE.Vector3[] = []
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2
      spokePts.push(new THREE.Vector3(Math.cos(a) * 6.5, 0.01, Math.sin(a) * 6.5))
      spokePts.push(new THREE.Vector3(Math.cos(a) * 31, 0.01, Math.sin(a) * 31))
    }
    scene.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(spokePts), new THREE.LineBasicMaterial({ color: 0x1a2740, transparent: true, opacity: 0.4 })))

    const pickables: THREE.Mesh[] = []
    const spinItems: { obj: THREE.Object3D; rx?: number; ry?: number; rz?: number }[] = []
    const beacons: { mesh: THREE.Mesh; phase: number; speed: number }[] = []
    const flowParticles: { curve: THREE.QuadraticBezierCurve3; mesh: THREE.Mesh; t: number; speed: number }[] = []
    const texturesToDispose: THREE.Texture[] = []
    const centersMap = new Map<string, THREE.Vector3>()

    // Top 4 absolute-change leaders show subtle pins even in overview (Zero Label Soup!)
    const globalTopSyms = new Set(
      [...sceneData.nodes]
        .sort((a, b) => Math.abs(getLensValue(b, lens)) - Math.abs(getLensValue(a, lens)))
        .slice(0, 4)
        .map((x) => x.symbol)
    )

    // ─── Shared Helper: Central Market Core Monument (上证指数核心信标) ────────
    const addMarketCore = (baseY = 0) => {
      const coreChg = marketCoreQuote?.change_pct ?? 0
      const coreCol = getLensColor({ ...sceneData.nodes[0], change_pct: coreChg }, 'change', colorScheme)

      // Stepped pedestal
      const ped1 = new THREE.Mesh(
        new THREE.CylinderGeometry(3.2, 3.8, 0.45, 6),
        new THREE.MeshStandardMaterial({ color: 0x0e1628, metalness: 0.78, roughness: 0.28 })
      )
      ped1.position.y = baseY + 0.22
      scene.add(ped1)

      const ped2 = new THREE.Mesh(
        new THREE.CylinderGeometry(2.1, 2.5, 0.55, 6),
        new THREE.MeshStandardMaterial({ color: 0x13203a, emissive: 0x1d4ed8, emissiveIntensity: 0.22, metalness: 0.72, roughness: 0.22 })
      )
      ped2.position.y = baseY + 0.72
      scene.add(ped2)

      // Floating glowing polyhedral market heart
      const heart = new THREE.Mesh(
        new THREE.IcosahedronGeometry(1.38, 1),
        new THREE.MeshPhysicalMaterial({
          color: coreCol,
          emissive: coreCol,
          emissiveIntensity: 0.75,
          roughness: 0.12,
          metalness: 0.35,
          clearcoat: 1.0,
        })
      )
      heart.position.y = baseY + 3.2
      scene.add(heart)
      spinItems.push({ obj: heart, ry: 0.4, rx: 0.18 })

      // Triple rotating holographic gyroscope rings
      ;[2.2, 2.75, 3.35].forEach((r, idx) => {
        const gRing = new THREE.Mesh(
          new THREE.TorusGeometry(r, 0.04, 12, 72),
          new THREE.MeshBasicMaterial({ color: idx === 1 ? coreCol : 0x60a5fa, transparent: true, opacity: 0.55 - idx * 0.1 })
        )
        gRing.position.y = baseY + 3.2
        gRing.rotation.x = idx * 0.9
        gRing.rotation.z = idx * 0.6
        scene.add(gRing)
        spinItems.push({ obj: gRing, rx: 0.25 * (idx % 2 === 0 ? 1 : -1), ry: 0.32 * (idx + 1) * 0.35 })
      })

      const coreBadge = makeDistrictBadge(
        marketCoreQuote ? `上证 ${marketCoreQuote.price?.toFixed(2)}` : 'A股市场核心',
        marketCoreQuote ? `${fmtPct(coreChg)} · 情绪中枢` : '实时脉冲中枢',
        `#${coreCol.getHexString()}`
      )
      coreBadge.position.set(0, baseY + 7.1, 0)
      coreBadge.scale.set(5.4, 1.35, 1)
      scene.add(coreBadge)
    }

    if (mode === 'ecosystem') {
      // ════ MODE 1: PALANTIR-STYLE DIGITAL TWIN METROPOLIS ════
      addMarketCore(0)

      const maxCap = Math.max(100, ...sceneData.nodes.map((n) => n.total_cap_yi))
      const photonGeo = new THREE.SphereGeometry(0.14, 10, 10)
      const photonMat = new THREE.MeshBasicMaterial({ color: 0xe0f2fe })

      sectorStats.forEach((sec) => {
        centersMap.set(sec.sector, sec.center.clone())
        const active = focusSector === 'ALL' || focusSector === sec.sector
        const secCol = getLensColor({ ...sec.nodes[0], change_pct: sec.avgChange }, 'change', colorScheme)
        const secHex = `#${secCol.getHexString()}`

        // Elevated hexagonal terraced Sector Island!
        const islandH = active ? 0.55 + Math.min(0.85, Math.abs(sec.avgChange) * 0.24) : 0.32
        const islandR = 3.6 + Math.min(1.6, sec.nodes.length * 0.28)
        const island = new THREE.Mesh(
          new THREE.CylinderGeometry(islandR, islandR + 0.55, islandH, 6),
          new THREE.MeshStandardMaterial({
            color: active ? 0x101a2e : 0x0a0f1a,
            emissive: active ? secCol : 0x000000,
            emissiveIntensity: active && focusSector === sec.sector ? 0.28 : active ? 0.08 : 0.0,
            metalness: 0.72,
            roughness: 0.3,
          })
        )
        island.position.set(sec.center.x, islandH / 2, sec.center.z)
        scene.add(island)

        // Glowing hex rim border
        const rim = new THREE.Mesh(
          new THREE.RingGeometry(islandR - 0.07, islandR + 0.05, 6),
          new THREE.MeshBasicMaterial({ color: active ? secCol : 0x1e293b, transparent: true, opacity: active ? 0.8 : 0.2, side: THREE.DoubleSide })
        )
        rim.rotation.x = -Math.PI / 2
        rim.rotation.z = Math.PI / 6
        rim.position.set(sec.center.x, islandH + 0.015, sec.center.z)
        scene.add(rim)

        // Flowing Bezier Capital Artery from Central Core -> Sector Island
        const pStart = new THREE.Vector3(0, 3.2, 0)
        const pEnd = new THREE.Vector3(sec.center.x, islandH + 0.15, sec.center.z)
        const pMid = pStart.clone().add(pEnd).multiplyScalar(0.5)
        pMid.y = 5.4 + Math.min(3.5, Math.abs(sec.avgChange) * 0.9)
        const curve = new THREE.QuadraticBezierCurve3(pStart, pMid, pEnd)
        scene.add(
          new THREE.Line(
            new THREE.BufferGeometry().setFromPoints(curve.getPoints(32)),
            new THREE.LineBasicMaterial({ color: active ? secCol : 0x1e293b, transparent: true, opacity: active ? 0.45 : 0.08 })
          )
        )
        if (active) {
          const pMesh = new THREE.Mesh(photonGeo, photonMat)
          scene.add(pMesh)
          flowParticles.push({ curve, mesh: pMesh, t: Math.random(), speed: 0.18 + Math.min(0.25, Math.abs(sec.avgChange) * 0.05) })
        }

        // Architectural Skyscraper Monoliths arranged inside each Hex Island
        const count = sec.nodes.length
        sec.nodes.forEach((n, idx) => {
          const subAngle = (idx / Math.max(1, count)) * Math.PI * 2 + sec.angle
          const subR = count === 1 ? 0 : 1.75 + (idx % 2) * 0.65
          const tx = sec.center.x + Math.cos(subAngle) * subR
          const tz = sec.center.z + Math.sin(subAngle) * subR

          const rawH =
            lens === 'liquidity'
              ? Math.max(0.4, n.turnover_rate || 0.8) / 5.5
              : lens === 'valuation'
              ? Math.min(1, (n.pe_ttm || 20) / 80)
              : Math.sqrt(Math.max(10, n.total_cap_yi) / maxCap)
          const h = 1.6 + rawH * 8.2

          const col = getLensColor(n, lens, colorScheme)
          const hexStr = `#${col.getHexString()}`
          const tex = createTowerFacadeTexture(hexStr, Math.min(1, Math.abs(n.change_pct) / 4.0 + 0.2))
          texturesToDispose.push(tex)

          const footW = 0.88 + Math.min(0.55, Math.sqrt(n.total_cap_yi / maxCap) * 0.65)
          const baseGeo = new THREE.BoxGeometry(footW, h, footW)
          const towerMat = new THREE.MeshStandardMaterial({
            map: active ? tex : null,
            color: active ? 0xe2e8f0 : 0x162032,
            emissive: active ? col : 0x000000,
            emissiveIntensity: active ? 0.32 : 0.0,
            metalness: 0.72,
            roughness: 0.24,
            transparent: !active,
            opacity: active ? 1.0 : 0.28,
          })
          const tower = new THREE.Mesh(baseGeo, towerMat)
          tower.position.set(tx, islandH + h / 2, tz)
          tower.userData = { node: n, baseEmissive: active ? 0.32 : 0.0 }
          scene.add(tower)
          pickables.push(tower)

          // Setback architectural crown tier + glowing antenna beacon
          if (active) {
            const tier2 = new THREE.Mesh(
              new THREE.BoxGeometry(footW * 0.68, 0.55, footW * 0.68),
              new THREE.MeshStandardMaterial({
                color: 0x0f172a,
                emissive: col,
                emissiveIntensity: 0.75,
                metalness: 0.5,
                roughness: 0.2,
              })
            )
            tier2.position.set(tx, islandH + h + 0.26, tz)
            scene.add(tier2)

            const spire = new THREE.Mesh(
              new THREE.CylinderGeometry(0.03, 0.05, 0.9, 6),
              new THREE.MeshBasicMaterial({ color: col })
            )
            spire.position.set(tx, islandH + h + 0.95, tz)
            scene.add(spire)

            const beacon = new THREE.Mesh(
              new THREE.SphereGeometry(0.14, 12, 12),
              new THREE.MeshBasicMaterial({ color: col.clone().multiplyScalar(1.6) })
            )
            beacon.position.set(tx, islandH + h + 1.42, tz)
            scene.add(beacon)
            beacons.push({ mesh: beacon, phase: Math.random() * Math.PI * 2, speed: 2.2 + Math.abs(n.change_pct) })
          }

          // Smart LOD Labels: show ALL pins when focused on this sector, otherwise ONLY global top 4!
          if ((focusSector === sec.sector && active) || (focusSector === 'ALL' && globalTopSyms.has(n.symbol))) {
            const metricTxt =
              lens === 'liquidity'
                ? `${n.turnover_rate ?? 0}%`
                : lens === 'valuation'
                ? `PE ${n.pe_ttm ?? '—'}`
                : fmtPct(n.change_pct)
            const pin = makeCompactPin(n.name_zh, metricTxt, hexStr)
            pin.position.set(tx, islandH + h + 2.35, tz)
            scene.add(pin)
          }
        })

        // Clean District Header floating outward slightly
        const badgePos = sec.center.clone().multiplyScalar(1.24)
        const secBadge = makeDistrictBadge(sec.sector, `${fmtPct(sec.avgChange)} · ${sec.nodes.length}只`, secHex)
        secBadge.position.set(badgePos.x, islandH + (focusSector === sec.sector ? 9.5 : 1.9), badgePos.z)
        if (!active) secBadge.material.opacity = 0.25
        scene.add(secBadge)
      })
    } else if (mode === 'terrain') {
      // ════ MODE 2: CONTINUOUS 3D VOLATILITY / MOMENTUM TOPOGRAPHY SURFACE ════
      const size = 38
      const segs = 72
      const surfGeo = new THREE.PlaneGeometry(size, size, segs, segs)
      surfGeo.rotateX(-Math.PI / 2)

      // Map each stock into (X: vol/risk, Z: valuation/sector) field with Gaussian RBF hills
      const peaks = sceneData.nodes.map((n, idx) => {
        const px = Math.max(-14, Math.min(14, ((n.ann_vol - 28) / 22) * 12))
        const pz = Math.max(-14, Math.min(14, ((idx / Math.max(1, sceneData.nodes.length - 1)) - 0.5) * 26))
        const amp = Math.max(-2.6, Math.min(8.5, n.ann_return * 0.24 + Math.abs(n.change_pct) * 0.9 + 1.2))
        return { node: n, x: px, z: pz, amp }
      })

      const posAttr = surfGeo.attributes.position
      const colorsArr = new Float32Array(posAttr.count * 3)
      for (let i = 0; i < posAttr.count; i++) {
        const vx = posAttr.getX(i)
        const vz = posAttr.getZ(i)
        let vy = 0.4
        for (let p = 0; p < peaks.length; p++) {
          const pk = peaks[p]
          const d2 = (vx - pk.x) ** 2 + (vz - pk.z) ** 2
          vy += pk.amp * Math.exp(-d2 / 14.5)
        }
        vy = Math.max(-2.2, Math.min(9.5, vy))
        posAttr.setY(i, vy)

        const norm = Math.max(0, Math.min(1, (vy + 1.5) / 10.5))
        const c =
          colorScheme === 'cn'
            ? norm < 0.45
              ? new THREE.Color('#064e3b').lerp(new THREE.Color('#1d4ed8'), norm / 0.45)
              : new THREE.Color('#1d4ed8').lerp(new THREE.Color('#f43f5e'), (norm - 0.45) / 0.55)
            : norm < 0.45
            ? new THREE.Color('#7f1d1d').lerp(new THREE.Color('#1d4ed8'), norm / 0.45)
            : new THREE.Color('#1d4ed8').lerp(new THREE.Color('#10b981'), (norm - 0.45) / 0.55)
        colorsArr[i * 3] = c.r
        colorsArr[i * 3 + 1] = c.g
        colorsArr[i * 3 + 2] = c.b
      }
      surfGeo.setAttribute('color', new THREE.BufferAttribute(colorsArr, 3))
      surfGeo.computeVertexNormals()

      const terrainMesh = new THREE.Mesh(
        surfGeo,
        new THREE.MeshStandardMaterial({
          vertexColors: true,
          metalness: 0.48,
          roughness: 0.42,
          transparent: true,
          opacity: 0.88,
          side: THREE.DoubleSide,
        })
      )
      scene.add(terrainMesh)

      // Holographic topographic wireframe contour skin
      const wireMesh = new THREE.Mesh(
        surfGeo,
        new THREE.MeshBasicMaterial({ color: 0x60a5fa, wireframe: true, transparent: true, opacity: 0.14 })
      )
      wireMesh.position.y = 0.04
      scene.add(wireMesh)

      // Landmark beacon spires rising from top equity peaks
      peaks.forEach((pk) => {
        const active = focusSector === 'ALL' || focusSector === pk.node.sector
        let py = 0.4
        for (const q of peaks) py += q.amp * Math.exp(-((pk.x - q.x) ** 2 + (pk.z - q.z) ** 2) / 14.5)
        py = Math.max(-1.8, Math.min(9.5, py))
        const col = getLensColor(pk.node, lens, colorScheme)

        const spireH = 2.0 + Math.abs(pk.node.change_pct) * 0.65
        const line = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(pk.x, py, pk.z), new THREE.Vector3(pk.x, py + spireH, pk.z)]),
          new THREE.LineBasicMaterial({ color: active ? col : 0x334155, transparent: true, opacity: active ? 0.8 : 0.15 })
        )
        scene.add(line)

        const orb = new THREE.Mesh(
          new THREE.OctahedronGeometry(active ? 0.44 : 0.24, 0),
          new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: active ? 0.9 : 0.1, roughness: 0.15, metalness: 0.5 })
        )
        orb.position.set(pk.x, py + spireH, pk.z)
        orb.userData = { node: pk.node, baseEmissive: active ? 0.9 : 0.1 }
        scene.add(orb)
        pickables.push(orb)
        if (active) spinItems.push({ obj: orb, ry: 0.8 })

        if ((focusSector === pk.node.sector && active) || (focusSector === 'ALL' && globalTopSyms.has(pk.node.symbol))) {
          const pin = makeCompactPin(pk.node.name_zh, fmtPct(pk.node.change_pct), `#${col.getHexString()}`)
          pin.position.set(pk.x, py + spireH + 1.05, pk.z)
          scene.add(pin)
        }
      })
    } else {
      // ════ MODE 3: HIERARCHICAL ORBITAL CORRELATION GALAXY ════
      addMarketCore(2.0)

      const posBySym = new Map<string, THREE.Vector3>()
      const photonGeo = new THREE.SphereGeometry(0.11, 8, 8)
      const photonMat = new THREE.MeshBasicMaterial({ color: 0xbae6fd })

      sectorStats.forEach((sec) => {
        centersMap.set(sec.sector, sec.center.clone())
        const active = focusSector === 'ALL' || focusSector === sec.sector
        const secCol = getLensColor({ ...sec.nodes[0], change_pct: sec.avgChange }, 'change', colorScheme)
        const secY = 4.2 + Math.sin(sec.angle * 2) * 3.0
        const hubPos = new THREE.Vector3(sec.center.x * 0.88, secY, sec.center.z * 0.88)

        // Sector Gravity Hub planet
        const hub = new THREE.Mesh(
          new THREE.SphereGeometry(0.88, 28, 28),
          new THREE.MeshStandardMaterial({
            color: active ? secCol : 0x1e293b,
            emissive: active ? secCol : 0x000000,
            emissiveIntensity: active ? 0.65 : 0.05,
            roughness: 0.2,
            metalness: 0.45,
          })
        )
        hub.position.copy(hubPos)
        scene.add(hub)

        const hubHalo = new THREE.Mesh(
          new THREE.RingGeometry(1.15, 1.28, 48),
          new THREE.MeshBasicMaterial({ color: secCol, transparent: true, opacity: active ? 0.5 : 0.1, side: THREE.DoubleSide })
        )
        hubHalo.rotation.x = Math.PI / 2.2
        hubHalo.position.copy(hubPos)
        scene.add(hubHalo)
        spinItems.push({ obj: hubHalo, rz: 0.6 })

        // Core -> Sector Gravity Tether
        const cCurve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 5.2, 0), hubPos.clone().multiplyScalar(0.5).add(new THREE.Vector3(0, 3.2, 0)), hubPos)
        scene.add(
          new THREE.Line(
            new THREE.BufferGeometry().setFromPoints(cCurve.getPoints(24)),
            new THREE.LineBasicMaterial({ color: active ? secCol : 0x1e293b, transparent: true, opacity: active ? 0.35 : 0.08 })
          )
        )

        const badge = makeDistrictBadge(sec.sector, fmtPct(sec.avgChange), `#${secCol.getHexString()}`)
        badge.position.set(hubPos.x, hubPos.y + 2.0, hubPos.z)
        badge.scale.set(3.9, 0.96, 1)
        if (!active) badge.material.opacity = 0.2
        scene.add(badge)

        // Stock Moons orbiting each Sector Hub
        sec.nodes.forEach((n, idx) => {
          const a = (idx / Math.max(1, sec.nodes.length)) * Math.PI * 2
          const mR = 2.8 + (idx % 2) * 0.7
          const mp = new THREE.Vector3(hubPos.x + Math.cos(a) * mR, hubPos.y + Math.sin(a * 2) * 0.9, hubPos.z + Math.sin(a) * mR)
          posBySym.set(n.symbol, mp)
          const col = getLensColor(n, lens, colorScheme)
          const moon = new THREE.Mesh(
            new THREE.SphereGeometry(0.42 + Math.min(0.45, Math.sqrt(n.total_cap_yi / 18000) * 0.48), 20, 20),
            new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: active ? 0.8 : 0.08, roughness: 0.18 })
          )
          moon.position.copy(mp)
          moon.userData = { node: n, baseEmissive: active ? 0.8 : 0.08 }
          scene.add(moon)
          pickables.push(moon)

          scene.add(
            new THREE.Line(
              new THREE.BufferGeometry().setFromPoints([hubPos, mp]),
              new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: active ? 0.35 : 0.06 })
            )
          )

          if (focusSector === sec.sector && active) {
            const pin = makeCompactPin(n.name_zh, fmtPct(n.change_pct), `#${col.getHexString()}`)
            pin.position.set(mp.x, mp.y + 1.0, mp.z)
            scene.add(pin)
          }
        })
      })

      // Inter-sector High Correlation Energy Arcs + Flowing Photons
      sceneData.edges
        .filter((e) => e.weight >= 0.56)
        .slice(0, 32)
        .forEach((edge, idx) => {
          const p1 = posBySym.get(edge.source)
          const p2 = posBySym.get(edge.target)
          if (!p1 || !p2) return
          const mid = p1.clone().add(p2).multiplyScalar(0.5)
          mid.y += 2.2
          const curve = new THREE.QuadraticBezierCurve3(p1, mid, p2)
          scene.add(
            new THREE.Line(
              new THREE.BufferGeometry().setFromPoints(curve.getPoints(22)),
              new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: Math.min(0.45, (edge.weight - 0.5) * 0.9) })
            )
          )
          if (idx % 2 === 0) {
            const pMesh = new THREE.Mesh(photonGeo, photonMat)
            scene.add(pMesh)
            flowParticles.push({ curve, mesh: pMesh, t: (idx * 0.17) % 1, speed: 0.12 + edge.weight * 0.08 })
          }
        })
    }

    sectorCentersRef.current = centersMap

    // Raycaster Interaction
    const raycaster = new THREE.Raycaster()
    const pointer = new THREE.Vector2()
    let lastHit: THREE.Mesh | null = null

    const onMove = (ev: MouseEvent) => {
      const rect = renderer.domElement.getBoundingClientRect()
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1
      raycaster.setFromCamera(pointer, camera)
      const hits = raycaster.intersectObjects(pickables, false)
      if (lastHit) {
        ;(lastHit.material as THREE.MeshStandardMaterial).emissiveIntensity = lastHit.userData.baseEmissive ?? 0.3
        lastHit = null
      }
      if (hits.length > 0) {
        const hm = hits[0].object as THREE.Mesh
        lastHit = hm
        ;(hm.material as THREE.MeshStandardMaterial).emissiveIntensity = 1.25
        setHovered(hm.userData.node as Node3D)
        renderer.domElement.style.cursor = 'pointer'
      } else {
        setHovered(null)
        renderer.domElement.style.cursor = 'grab'
      }
    }

    const onClick = () => {
      if (lastHit?.userData?.node) {
        setSelectedNode(lastHit.userData.node as Node3D)
      }
    }

    const onDblClick = () => {
      if (lastHit?.userData?.node?.symbol) {
        onJumpToSymbol(lastHit.userData.node.symbol)
      }
    }

    renderer.domElement.addEventListener('mousemove', onMove)
    renderer.domElement.addEventListener('click', onClick)
    renderer.domElement.addEventListener('dblclick', onDblClick)

    const clock = new THREE.Clock()
    let rafId = 0
    const animate = () => {
      rafId = requestAnimationFrame(animate)
      const dt = clock.getDelta()
      const t = clock.elapsedTime

      stars.rotation.y += dt * 0.008
      spinItems.forEach((si) => {
        if (si.rx) si.obj.rotation.x += dt * si.rx
        if (si.ry) si.obj.rotation.y += dt * si.ry
        if (si.rz) si.obj.rotation.z += dt * si.rz
      })
      beacons.forEach((b) => {
        const s = 0.8 + 0.5 * Math.sin(t * b.speed + b.phase)
        b.mesh.scale.setScalar(s)
      })
      flowParticles.forEach((fp) => {
        fp.t = (fp.t + dt * fp.speed) % 1
        fp.mesh.position.copy(fp.curve.getPoint(fp.t))
      })

      if (camFlyRef.current) {
        camera.position.lerp(camFlyRef.current.pos, 0.075)
        controls.target.lerp(camFlyRef.current.target, 0.075)
        if (camera.position.distanceTo(camFlyRef.current.pos) < 0.14) camFlyRef.current = null
      }

      controls.update()
      composer.render()
    }
    animate()

    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect
      if (!r || r.width === 0 || r.height === 0) return
      camera.aspect = r.width / r.height
      camera.updateProjectionMatrix()
      renderer.setSize(r.width, r.height)
      composer.setSize(r.width, r.height)
      bloomPass.setSize(r.width, r.height)
    })
    ro.observe(container)

    return () => {
      cancelAnimationFrame(rafId)
      ro.disconnect()
      renderer.domElement.removeEventListener('mousemove', onMove)
      renderer.domElement.removeEventListener('click', onClick)
      renderer.domElement.removeEventListener('dblclick', onDblClick)
      texturesToDispose.forEach((tx) => tx.dispose())
      controls.dispose()
      composer.dispose()
      renderer.dispose()
    }
  }, [sceneData, sectorStats, mode, lens, bloomOn, autoRotate, focusSector, colorScheme, marketCoreQuote, onJumpToSymbol])

  return (
    <div className="space-y-3">
      {/* Top Spatial Command Toolbar */}
      <div className="term-card flex flex-wrap items-center justify-between gap-2.5 p-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'ecosystem' as const, label: '空间生态沙盘', icon: Building2 },
            { id: 'terrain' as const, label: '行情地貌曲面', icon: Mountain },
            { id: 'galaxy' as const, label: '共振引力星系', icon: Orbit },
          ].map((t) => {
            const Icon = t.icon
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setMode(t.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-all ${
                  mode === t.id
                    ? 'bg-gradient-to-r from-blue-600/35 to-indigo-600/35 text-blue-100 border border-blue-400/50 shadow-sm shadow-blue-500/20'
                    : 'bg-[#0e131d] text-slate-400 border border-[#1e2636] hover:text-slate-200'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            )
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {/* Data Lens Switcher */}
          <div className="flex items-center gap-0.5 rounded-md border border-[#1e2636] bg-[#0b0e14] p-0.5 text-[11px]">
            <Layers className="ml-1.5 mr-1 h-3 w-3 text-slate-500" />
            {[
              { k: 'change' as const, label: '涨跌热度' },
              { k: 'liquidity' as const, label: '资金换手' },
              { k: 'valuation' as const, label: '估值水位' },
            ].map((l) => (
              <button
                key={l.k}
                type="button"
                onClick={() => setLens(l.k)}
                className={`rounded px-2 py-0.5 transition-colors ${lens === l.k ? 'bg-blue-600/80 text-white' : 'text-slate-400 hover:text-slate-200'}`}
              >
                {l.label}
              </button>
            ))}
          </div>

          {/* Camera Presets */}
          <div className="hidden sm:flex items-center gap-0.5 rounded-md border border-[#1e2636] bg-[#0b0e14] p-0.5 text-[11px]">
            <Camera className="ml-1.5 mr-0.5 h-3 w-3 text-slate-500" />
            <button type="button" onClick={() => flyToPreset('hero')} className="rounded px-2 py-0.5 text-slate-300 hover:bg-[#1a2232]">全景</button>
            <button type="button" onClick={() => flyToPreset('top')} className="rounded px-2 py-0.5 text-slate-300 hover:bg-[#1a2232]">俯瞰</button>
            <button type="button" onClick={() => flyToPreset('cinematic')} className="rounded px-2 py-0.5 text-slate-300 hover:bg-[#1a2232]">低角</button>
          </div>

          <button
            type="button"
            onClick={() => setBloomOn((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] ${
              bloomOn ? 'border-amber-500/40 bg-amber-500/15 text-amber-200' : 'border-[#1e2636] text-slate-400'
            }`}
          >
            <Sparkles className="h-3 w-3" /> 泛光
          </button>
          <button
            type="button"
            onClick={() => setAutoRotate((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] ${
              autoRotate ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300' : 'border-[#1e2636] text-slate-400'
            }`}
          >
            <RotateCw className={`h-3 w-3 ${autoRotate ? 'animate-spin' : ''}`} style={{ animationDuration: '7s' }} />
            巡航
          </button>
        </div>
      </div>

      {/* Main Spatial Viewport */}
      <div className="term-card relative overflow-hidden border-[#24324d]" style={{ height: 'calc(100vh - 210px)', minHeight: 540 }}>
        <div ref={mountRef} className="h-full w-full" />

        {/* Top-Left Minimalist Telemetry HUD */}
        <div className="pointer-events-none absolute left-4 top-4 rounded-xl border border-white/10 bg-[#060a14]/75 px-3.5 py-2.5 backdrop-blur-md">
          <div className="flex items-center gap-2 text-xs font-semibold text-white">
            <span className="h-2 w-2 rounded-full bg-blue-400 animate-pulse" />
            {mode === 'ecosystem'
              ? 'A股空间生态沙盘 · 宏观中枢 → 行业浮岛 → 摩天塔楼'
              : mode === 'terrain'
              ? 'A股行情地貌曲面 · 高斯拓扑地形 + 等高线网格'
              : 'A股共振引力星系 · 板块星环 + 相关性光弧'}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-3 text-[10px] text-slate-400 font-mono tabular">
            <span>{sceneData?.nodes.length ?? 0} 标的</span>
            <span>{sectorStats.length} 浮岛</span>
            {strongestSector && (
              <span className="text-rose-300">领涨: {strongestSector.sector} {fmtPct(strongestSector.avgChange)}</span>
            )}
            <span className="font-sans text-slate-500">点击板块飞跃聚焦 · 双击塔楼进 K线</span>
          </div>
        </div>

        {/* Right Floating Glass Inspector Drawer */}
        {activeInspectorNode && (
          <div className="absolute right-4 top-4 z-20 w-64 rounded-2xl border border-blue-400/35 bg-[#070d1b]/88 p-4 text-xs shadow-2xl shadow-black/70 backdrop-blur-xl">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-sm font-bold text-white">{activeInspectorNode.name_zh}</div>
                <div className="mt-0.5 font-mono text-[10px] text-blue-300">
                  {activeInspectorNode.symbol} · {activeInspectorNode.sector}
                </div>
              </div>
              <span className={`rounded-md px-2 py-0.5 font-mono text-[11px] font-bold tabular ${activeInspectorNode.change_pct >= 0 ? 'bg-up-soft text-up' : 'bg-down-soft text-down'}`}>
                {fmtPct(activeInspectorNode.change_pct)}
              </span>
            </div>

            <div className="mt-3 flex items-baseline justify-between border-y border-white/10 py-2">
              <span className="text-[10px] text-slate-400">实时股价</span>
              <span className="font-mono text-xl font-bold tabular text-white">¥{activeInspectorNode.price.toFixed(2)}</span>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2 font-mono tabular text-[11px]">
              <div className="rounded-lg bg-white/[0.03] px-2 py-1.5">
                <div className="text-[9px] text-slate-500">总市值</div>
                <div className="font-semibold text-slate-100">{activeInspectorNode.total_cap_yi}亿</div>
              </div>
              <div className="rounded-lg bg-white/[0.03] px-2 py-1.5">
                <div className="text-[9px] text-slate-500">换手率</div>
                <div className="font-semibold text-cyan-300">{activeInspectorNode.turnover_rate ? `${activeInspectorNode.turnover_rate}%` : '—'}</div>
              </div>
              <div className="rounded-lg bg-white/[0.03] px-2 py-1.5">
                <div className="text-[9px] text-slate-500">PE(TTM)</div>
                <div className="font-semibold text-slate-100">{activeInspectorNode.pe_ttm ?? '—'}</div>
              </div>
              <div className="rounded-lg bg-white/[0.03] px-2 py-1.5">
                <div className="text-[9px] text-slate-500">夏普比率</div>
                <div className="font-semibold text-amber-300">{activeInspectorNode.sharpe.toFixed(2)}</div>
              </div>
              <div className="rounded-lg bg-white/[0.03] px-2 py-1.5">
                <div className="text-[9px] text-slate-500">年化收益</div>
                <div className={`font-semibold ${activeInspectorNode.ann_return >= 0 ? 'text-up' : 'text-down'}`}>{fmtPct(activeInspectorNode.ann_return)}</div>
              </div>
              <div className="rounded-lg bg-white/[0.03] px-2 py-1.5">
                <div className="text-[9px] text-slate-500">最大回撤</div>
                <div className="font-semibold text-slate-300">{activeInspectorNode.max_drawdown.toFixed(1)}%</div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onJumpToSymbol(activeInspectorNode.symbol)}
              className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg bg-blue-600/90 py-2 text-xs font-medium text-white hover:bg-blue-500 transition-colors"
            >
              进入 K 线深度研判 <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Bottom Fly-To Sector Navigation Dock */}
        {sectorStats.length > 0 && (
          <div className="absolute bottom-3.5 left-4 right-4 flex flex-wrap items-center justify-center gap-1.5">
            <button
              type="button"
              onClick={() => handleSelectSector('ALL')}
              className={`rounded-full px-3 py-1 text-[10px] font-medium backdrop-blur-md transition-all ${
                focusSector === 'ALL'
                  ? 'border border-blue-400/60 bg-blue-500/25 text-white shadow'
                  : 'border border-white/10 bg-[#060a14]/75 text-slate-400 hover:text-white'
              }`}
            >
              宏观全景
            </button>
            {sectorStats.map((sec) => (
              <button
                key={sec.sector}
                type="button"
                onClick={() => handleSelectSector(sec.sector)}
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-medium backdrop-blur-md transition-all ${
                  focusSector === sec.sector
                    ? 'border border-amber-400/65 bg-amber-500/25 text-amber-100 shadow'
                    : 'border border-white/10 bg-[#060a14]/75 text-slate-300 hover:text-white hover:border-white/25'
                }`}
              >
                <span>{sec.sector}</span>
                <span className={`font-mono tabular text-[9px] ${sec.avgChange >= 0 ? 'text-up' : 'text-down'}`}>
                  {fmtPct(sec.avgChange)}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
