import React, { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { Box, Camera, Eye, Network, RotateCw, ScatterChart, Sparkles } from 'lucide-react'
import { api } from '../services/api'
import type { ColorScheme, Node3D, Scene3DResponse } from '../types/finance'
import { fmtPct } from '../utils/format'

interface Market3DPageProps {
  colorScheme: ColorScheme
  onJumpToSymbol: (sym: string) => void
}

type Mode3D = 'city' | 'constellation' | 'scatter'
type HeightMetric = 'cap' | 'amount' | 'change'
type CameraPreset = 'hero' | 'top' | 'low'

function pickTrendColor(chg: number, scheme: ColorScheme): THREE.Color {
  const pos = chg >= 0
  const useRed = scheme === 'cn' ? pos : !pos
  const mag = Math.min(1, Math.abs(chg) / 4.2)
  if (Math.abs(chg) < 0.08) return new THREE.Color('#64748b')
  if (useRed) {
    // Rich crimson -> bright coral-red glow
    return new THREE.Color().setHSL(0.992 - mag * 0.012, 0.86, 0.48 + mag * 0.14)
  }
  // Deep jade -> luminous emerald
  return new THREE.Color().setHSL(0.43 - mag * 0.02, 0.82, 0.36 + mag * 0.16)
}

function makePillLabel(title: string, subtitle: string, accentHex: string, scaleW = 4.2, scaleH = 1.05): THREE.Sprite {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 128
  const ctx = canvas.getContext('2d')!
  ctx.clearRect(0, 0, 512, 128)

  // Rounded dark glass pill backdrop
  const padX = 28
  const padY = 18
  const w = 512 - padX * 2
  const h = 128 - padY * 2
  const r = 28
  ctx.beginPath()
  ctx.moveTo(padX + r, padY)
  ctx.lineTo(padX + w - r, padY)
  ctx.quadraticCurveTo(padX + w, padY, padX + w, padY + r)
  ctx.lineTo(padX + w, padY + h - r)
  ctx.quadraticCurveTo(padX + w, padY + h, padX + w - r, padY + h)
  ctx.lineTo(padX + r, padY + h)
  ctx.quadraticCurveTo(padX, padY + h, padX, padY + h - r)
  ctx.lineTo(padX, padY + r)
  ctx.quadraticCurveTo(padX, padY, padX + r, padY)
  ctx.closePath()
  ctx.fillStyle = 'rgba(10, 15, 26, 0.82)'
  ctx.fill()
  ctx.lineWidth = 3
  ctx.strokeStyle = accentHex
  ctx.stroke()

  // Accent status dot
  ctx.beginPath()
  ctx.arc(padX + 34, 64, 9, 0, Math.PI * 2)
  ctx.fillStyle = accentHex
  ctx.fill()

  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.font = 'bold 34px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif'
  ctx.fillStyle = '#f8fafc'
  ctx.fillText(title, padX + 58, subtitle ? 50 : 65)

  if (subtitle) {
    ctx.font = '600 26px "JetBrains Mono", Consolas, monospace'
    ctx.fillStyle = accentHex
    ctx.fillText(subtitle, padX + 58, 86)
  }

  const tex = new THREE.CanvasTexture(canvas)
  tex.anisotropy = 4
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false })
  const sprite = new THREE.Sprite(mat)
  sprite.scale.set(scaleW, scaleH, 1)
  return sprite
}

function makeTextTag(text: string, color = '#94a3b8', scaleW = 4.6, scaleH = 0.85): THREE.Sprite {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 96
  const ctx = canvas.getContext('2d')!
  ctx.clearRect(0, 0, 512, 96)
  ctx.font = 'bold 36px "PingFang SC", "Microsoft YaHei", sans-serif'
  ctx.fillStyle = color
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.shadowColor = 'rgba(0,0,0,0.85)'
  ctx.shadowBlur = 12
  ctx.fillText(text, 256, 48)
  const tex = new THREE.CanvasTexture(canvas)
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, opacity: 0.9 })
  const sp = new THREE.Sprite(mat)
  sp.scale.set(scaleW, scaleH, 1)
  return sp
}

export const Market3DPage: React.FC<Market3DPageProps> = ({ colorScheme, onJumpToSymbol }) => {
  const mountRef = useRef<HTMLDivElement | null>(null)
  const camTargetRef = useRef<{ pos: THREE.Vector3; target: THREE.Vector3 } | null>(null)
  const [sceneData, setSceneData] = useState<Scene3DResponse | null>(null)
  const [mode, setMode] = useState<Mode3D>('city')
  const [metric, setMetric] = useState<HeightMetric>('cap')
  const [autoRotate, setAutoRotate] = useState(true)
  const [bloomEnabled, setBloomEnabled] = useState(true)
  const [showLabels, setShowLabels] = useState(true)
  const [focusSector, setFocusSector] = useState<string>('ALL')
  const [hovered, setHovered] = useState<Node3D | null>(null)
  const [hoverPos, setHoverPos] = useState<{ x: number; y: number }>({ x: 0, y: 0 })

  useEffect(() => {
    api.get3DScene().then(setSceneData).catch(() => {})
  }, [])

  const sectors = useMemo(() => {
    if (!sceneData) return []
    return Array.from(new Set(sceneData.nodes.map((n) => n.sector)))
  }, [sceneData])

  const triggerCameraPreset = (preset: CameraPreset) => {
    if (preset === 'hero') {
      camTargetRef.current = {
        pos: new THREE.Vector3(mode === 'city' ? 23 : 24, mode === 'city' ? 17 : 13, mode === 'city' ? 26 : 25),
        target: new THREE.Vector3(0, mode === 'city' ? 3 : 0.5, 0),
      }
    } else if (preset === 'top') {
      camTargetRef.current = {
        pos: new THREE.Vector3(0.1, 36, 12),
        target: new THREE.Vector3(0, 0, 0),
      }
    } else {
      camTargetRef.current = {
        pos: new THREE.Vector3(24, 5.5, 19),
        target: new THREE.Vector3(0, 4.2, 0),
      }
    }
  }

  useEffect(() => {
    const container = mountRef.current
    if (!container || !sceneData || sceneData.nodes.length === 0) return

    const width = container.clientWidth || 960
    const height = container.clientHeight || 560

    const scene = new THREE.Scene()
    scene.background = new THREE.Color(0x060a12)
    scene.fog = new THREE.FogExp2(0x060a12, 0.0115)

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 260)
    camera.position.set(mode === 'city' ? 23 : 24, mode === 'city' ? 17 : 13, mode === 'city' ? 26 : 25)

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
    renderer.setSize(width, height)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.12
    container.innerHTML = ''
    container.appendChild(renderer.domElement)

    // Tasteful UnrealBloom Post-Processing
    const composer = new EffectComposer(renderer)
    composer.addPass(new RenderPass(scene, camera))
    const bloomPass = new UnrealBloomPass(new THREE.Vector2(width, height), bloomEnabled ? 0.38 : 0.0, 0.55, 0.72)
    composer.addPass(bloomPass)
    composer.addPass(new OutputPass())

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.055
    controls.autoRotate = autoRotate
    controls.autoRotateSpeed = 0.45
    controls.maxDistance = 72
    controls.minDistance = 7
    controls.target.set(0, mode === 'city' ? 3 : 0.5, 0)

    // Stop preset lerp as soon as user drags
    controls.addEventListener('start', () => {
      camTargetRef.current = null
    })

    // Studio-grade 3-point + hemisphere lighting
    scene.add(new THREE.HemisphereLight(0x93c5fd, 0x0f172a, 0.75))
    const keyLight = new THREE.DirectionalLight(0xf8fafc, 1.4)
    keyLight.position.set(22, 36, 24)
    scene.add(keyLight)
    const fillBlue = new THREE.PointLight(0x3b82f6, 2.2, 75)
    fillBlue.position.set(-22, 16, -18)
    scene.add(fillBlue)
    const fillAmber = new THREE.PointLight(0xf59e0b, 1.1, 60)
    fillAmber.position.set(20, 8, -20)
    scene.add(fillAmber)

    // Ambient Deep-Space Starfield for true 3D depth
    const starCount = 750
    const starPos = new Float32Array(starCount * 3)
    const starCol = new Float32Array(starCount * 3)
    for (let i = 0; i < starCount; i++) {
      const r = 42 + Math.random() * 58
      const theta = Math.random() * Math.PI * 2
      const phi = Math.acos(2 * Math.random() - 1)
      starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta)
      starPos[i * 3 + 1] = r * Math.cos(phi) * 0.75 + 6
      starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta)
      const c = new THREE.Color().setHSL(0.58 + Math.random() * 0.08, 0.5, 0.65 + Math.random() * 0.3)
      starCol[i * 3] = c.r
      starCol[i * 3 + 1] = c.g
      starCol[i * 3 + 2] = c.b
    }
    const starGeo = new THREE.BufferGeometry()
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3))
    starGeo.setAttribute('color', new THREE.BufferAttribute(starCol, 3))
    const stars = new THREE.Points(
      starGeo,
      new THREE.PointsMaterial({ size: 0.24, vertexColors: true, transparent: true, opacity: 0.62 })
    )
    scene.add(stars)

    // Architectural Polar Base Plate + Concentric Hologram Rings
    const floorY = mode === 'city' ? 0 : -6.2
    const disc = new THREE.Mesh(
      new THREE.CylinderGeometry(28, 29, 0.25, 64),
      new THREE.MeshStandardMaterial({ color: 0x0b1120, metalness: 0.78, roughness: 0.32 })
    )
    disc.position.y = floorY - 0.14
    scene.add(disc)

    ;[11, 18, 25.5].forEach((radius, idx) => {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(radius - 0.06, radius + 0.06, 96),
        new THREE.MeshBasicMaterial({
          color: idx === 2 ? 0x3b82f6 : 0x1e293b,
          transparent: true,
          opacity: idx === 2 ? 0.45 : 0.65,
          side: THREE.DoubleSide,
        })
      )
      ring.rotation.x = -Math.PI / 2
      ring.position.y = floorY + 0.01
      scene.add(ring)
    })

    const grid = new THREE.GridHelper(46, 23, 0x1e293b, 0x111a2b)
    grid.position.y = floorY + 0.005
    scene.add(grid)

    const pickables: THREE.Mesh[] = []
    const animatedRings: { mesh: THREE.Mesh; speed: number; baseY: number }[] = []
    const flowParticles: { curve: THREE.QuadraticBezierCurve3; mesh: THREE.Mesh; t: number; speed: number }[] = []
    const nodes = sceneData.nodes

    const isDimmed = (sector: string) => focusSector !== 'ALL' && sector !== focusSector

    if (mode === 'city') {
      const bySector = new Map<string, Node3D[]>()
      nodes.forEach((n) => {
        if (!bySector.has(n.sector)) bySector.set(n.sector, [])
        bySector.get(n.sector)!.push(n)
      })
      const sectorList = Array.from(bySector.keys())
      const maxVal = Math.max(
        1,
        ...nodes.map((n) =>
          metric === 'cap' ? n.total_cap_yi : metric === 'amount' ? Math.max(1, n.amount_yi) : Math.max(0.5, Math.abs(n.change_pct))
        )
      )

      sectorList.forEach((sec, sIdx) => {
        const list = bySector.get(sec)!
        const z = (sIdx - (sectorList.length - 1) / 2) * 3.15
        const secActive = !isDimmed(sec)

        // Glowing sector runway pad under each row
        const padW = list.length * 3.45 + 1.2
        const pad = new THREE.Mesh(
          new THREE.BoxGeometry(padW, 0.12, 2.35),
          new THREE.MeshStandardMaterial({
            color: secActive ? 0x162238 : 0x0b101a,
            emissive: secActive ? 0x1d4ed8 : 0x000000,
            emissiveIntensity: secActive && focusSector === sec ? 0.45 : 0.08,
            metalness: 0.65,
            roughness: 0.35,
          })
        )
        pad.position.set(0, 0.06, z)
        scene.add(pad)

        // Floating sector name plaque on left flank
        const sTag = makeTextTag(sec, secActive ? '#cbd5e1' : '#334155', 4.0, 0.72)
        sTag.position.set(-(padW / 2) - 2.3, 0.8, z)
        scene.add(sTag)

        list.forEach((n, iIdx) => {
          const x = (iIdx - (list.length - 1) / 2) * 3.35
          const raw =
            metric === 'cap' ? n.total_cap_yi : metric === 'amount' ? Math.max(0.5, n.amount_yi) : Math.max(0.35, Math.abs(n.change_pct))
          const h = 1.4 + Math.sqrt(raw / maxVal) * 11.8
          const colorObj = pickTrendColor(n.change_pct, colorScheme)
          const hexStr = `#${colorObj.getHexString()}`

          // 1) Translucent smoked architectural glass outer shell
          const shellGeo = new THREE.BoxGeometry(1.72, h, 1.72)
          const shellMat = new THREE.MeshPhysicalMaterial({
            color: secActive ? colorObj : 0x1e293b,
            emissive: secActive ? colorObj : 0x000000,
            emissiveIntensity: secActive ? 0.18 : 0.0,
            transparent: true,
            opacity: secActive ? 0.42 : 0.12,
            roughness: 0.12,
            metalness: 0.25,
            clearcoat: 1.0,
            clearcoatRoughness: 0.1,
          })
          const shell = new THREE.Mesh(shellGeo, shellMat)
          shell.position.set(x, h / 2 + 0.12, z)
          shell.userData = { node: n, baseEmissive: secActive ? 0.18 : 0.0 }
          scene.add(shell)
          pickables.push(shell)

          // 2) Illuminated inner energy core pillar
          const core = new THREE.Mesh(
            new THREE.BoxGeometry(0.92, h * 0.96, 0.92),
            new THREE.MeshStandardMaterial({
              color: secActive ? colorObj : 0x1e293b,
              emissive: secActive ? colorObj : 0x000000,
              emissiveIntensity: secActive ? 0.62 : 0.0,
              roughness: 0.25,
              metalness: 0.55,
            })
          )
          core.position.set(x, h / 2 + 0.12, z)
          scene.add(core)

          // 3) Crisp wireframe edge outline on tower
          const edges = new THREE.LineSegments(
            new THREE.EdgesGeometry(shellGeo),
            new THREE.LineBasicMaterial({
              color: secActive ? colorObj : 0x1e293b,
              transparent: true,
              opacity: secActive ? 0.72 : 0.16,
            })
          )
          edges.position.copy(shell.position)
          scene.add(edges)

          // 4) Blooming crown halo cap floating on top
          if (secActive) {
            const cap = new THREE.Mesh(
              new THREE.BoxGeometry(1.88, 0.14, 1.88),
              new THREE.MeshBasicMaterial({ color: colorObj.clone().multiplyScalar(1.35) })
            )
            cap.position.set(x, h + 0.22, z)
            scene.add(cap)

            const ring = new THREE.Mesh(
              new THREE.RingGeometry(0.95, 1.06, 4),
              new THREE.MeshBasicMaterial({ color: colorObj, transparent: true, opacity: 0.65, side: THREE.DoubleSide })
            )
            ring.rotation.x = -Math.PI / 2
            ring.rotation.z = Math.PI / 4
            ring.position.set(x, h + 0.35, z)
            scene.add(ring)
            animatedRings.push({ mesh: ring, speed: 0.8 + Math.min(2.2, Math.abs(n.change_pct) * 0.4), baseY: h + 0.35 })
          }

          if (showLabels && secActive) {
            const sp = makePillLabel(n.name_zh, fmtPct(n.change_pct), hexStr, 3.85, 0.96)
            sp.position.set(x, h + 1.35, z)
            scene.add(sp)
          }
        })
      })
    } else if (mode === 'constellation') {
      // Armillary sphere rotating rings
      ;[10.5, 14.2].forEach((r, idx) => {
        const torus = new THREE.Mesh(
          new THREE.TorusGeometry(r, 0.04, 12, 96),
          new THREE.MeshBasicMaterial({ color: idx === 0 ? 0x3b82f6 : 0x6366f1, transparent: true, opacity: 0.25 })
        )
        torus.rotation.x = idx === 0 ? Math.PI / 2.2 : Math.PI / 3.1
        torus.rotation.y = idx === 0 ? 0.2 : -0.4
        scene.add(torus)
        animatedRings.push({ mesh: torus, speed: idx === 0 ? 0.1 : -0.07, baseY: 0 })
      })

      const secList = Array.from(new Set(nodes.map((n) => n.sector)))
      const posMap = new Map<string, THREE.Vector3>()

      nodes.forEach((n, idx) => {
        const sIdx = secList.indexOf(n.sector)
        const active = !isDimmed(n.sector)
        const angle = (idx / nodes.length) * Math.PI * 2
        const ringR = 5.8 + (sIdx % 3) * 4.1
        const y = (sIdx / Math.max(1, secList.length - 1) - 0.5) * 10.5 + Math.sin(idx * 1.9) * 1.4
        const vec = new THREE.Vector3(Math.cos(angle) * ringR, y, Math.sin(angle) * ringR)
        posMap.set(n.symbol, vec)

        const r = 0.42 + Math.min(0.95, Math.sqrt(n.total_cap_yi / 22000) * 0.9)
        const colorObj = pickTrendColor(n.change_pct, colorScheme)
        const hexStr = `#${colorObj.getHexString()}`

        // Glowing star core
        const mesh = new THREE.Mesh(
          new THREE.SphereGeometry(r, 28, 28),
          new THREE.MeshStandardMaterial({
            color: active ? colorObj : 0x1e293b,
            emissive: active ? colorObj : 0x000000,
            emissiveIntensity: active ? 0.85 : 0.0,
            roughness: 0.15,
            metalness: 0.35,
          })
        )
        mesh.position.copy(vec)
        mesh.userData = { node: n, baseEmissive: active ? 0.85 : 0.0 }
        scene.add(mesh)
        pickables.push(mesh)

        // Outer translucent corona halo
        if (active) {
          const halo = new THREE.Mesh(
            new THREE.SphereGeometry(r * 1.48, 20, 20),
            new THREE.MeshBasicMaterial({ color: colorObj, transparent: true, opacity: 0.14 })
          )
          halo.position.copy(vec)
          scene.add(halo)
        }

        if (showLabels && active) {
          const sp = makePillLabel(n.name_zh, fmtPct(n.change_pct), hexStr, 3.2, 0.8)
          sp.position.set(vec.x, vec.y + r + 0.95, vec.z)
          scene.add(sp)
        }
      })

      // Curved luminous correlation arcs + flowing photon particles
      const photonGeo = new THREE.SphereGeometry(0.11, 8, 8)
      const photonMat = new THREE.MeshBasicMaterial({ color: 0xe0f2fe })

      sceneData.edges.forEach((edge, eIdx) => {
        const p1 = posMap.get(edge.source)
        const p2 = posMap.get(edge.target)
        if (!p1 || !p2) return
        const mid = p1.clone().add(p2).multiplyScalar(0.5)
        mid.multiplyScalar(0.68) // gracefully bow inward
        const curve = new THREE.QuadraticBezierCurve3(p1, mid, p2)
        const pts = curve.getPoints(24)
        const line = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(pts),
          new THREE.LineBasicMaterial({
            color: edge.weight >= 0.65 ? 0x60a5fa : 0x38bdf8,
            transparent: true,
            opacity: Math.min(0.62, 0.1 + (edge.weight - 0.4) * 0.78),
          })
        )
        scene.add(line)

        if (edge.weight >= 0.58 && flowParticles.length < 35) {
          const pMesh = new THREE.Mesh(photonGeo, photonMat)
          scene.add(pMesh)
          flowParticles.push({ curve, mesh: pMesh, t: (eIdx * 0.23) % 1, speed: 0.08 + edge.weight * 0.08 })
        }
      })
    } else {
      // 3D Risk-Return-Sharpe Spatial Cube with translucent zero-return glass plane
      const zeroPlane = new THREE.Mesh(
        new THREE.PlaneGeometry(26, 26),
        new THREE.MeshBasicMaterial({ color: 0x3b82f6, transparent: true, opacity: 0.07, side: THREE.DoubleSide })
      )
      zeroPlane.rotation.x = -Math.PI / 2
      zeroPlane.position.y = 0
      scene.add(zeroPlane)

      const cageEdges = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(24, 18, 22)),
        new THREE.LineBasicMaterial({ color: 0x334155, transparent: true, opacity: 0.45 })
      )
      cageEdges.position.y = 3
      scene.add(cageEdges)

      const lblX = makeTextTag('年化波动率 Volatility →', '#60a5fa', 6.5, 1.0)
      lblX.position.set(13, -5.2, 11.5)
      scene.add(lblX)
      const lblY = makeTextTag('年化收益 Return ↑', '#fbbf24', 5.8, 1.0)
      lblY.position.set(-12.5, 12.2, 11.5)
      scene.add(lblY)
      const lblZ = makeTextTag('夏普比率 Sharpe ↗', '#34d399', 5.8, 1.0)
      lblZ.position.set(-12.5, -5.2, -12)
      scene.add(lblZ)

      nodes.forEach((n) => {
        const active = !isDimmed(n.sector)
        const x = Math.max(-10.5, Math.min(10.5, ((n.ann_vol - 28) / 22) * 9.5))
        const y = Math.max(-5, Math.min(10.5, (n.ann_return / 45) * 8.5))
        const z = Math.max(-9.5, Math.min(9.5, (n.sharpe / 2.2) * 8.0))
        const r = 0.48 + Math.min(0.88, Math.sqrt(n.total_cap_yi / 22000) * 0.85)
        const colorObj = pickTrendColor(n.ann_return, colorScheme)
        const hexStr = `#${colorObj.getHexString()}`

        // Faceted glowing crystal octahedron
        const crystalGeo = new THREE.OctahedronGeometry(r, 0)
        const mesh = new THREE.Mesh(
          crystalGeo,
          new THREE.MeshPhysicalMaterial({
            color: active ? colorObj : 0x1e293b,
            emissive: active ? colorObj : 0x000000,
            emissiveIntensity: active ? 0.55 : 0.0,
            roughness: 0.14,
            metalness: 0.65,
            clearcoat: 1.0,
          })
        )
        mesh.position.set(x, y, z)
        mesh.userData = { node: n, baseEmissive: active ? 0.55 : 0.0 }
        scene.add(mesh)
        pickables.push(mesh)
        if (active) {
          animatedRings.push({ mesh, speed: 0.45, baseY: y })

          // Drop guide line + floor target ring
          scene.add(
            new THREE.Line(
              new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(x, y, z), new THREE.Vector3(x, -6.15, z)]),
              new THREE.LineBasicMaterial({ color: colorObj, transparent: true, opacity: 0.35 })
            )
          )
          const foot = new THREE.Mesh(
            new THREE.RingGeometry(0.24, 0.34, 24),
            new THREE.MeshBasicMaterial({ color: colorObj, transparent: true, opacity: 0.5, side: THREE.DoubleSide })
          )
          foot.rotation.x = -Math.PI / 2
          foot.position.set(x, -6.14, z)
          scene.add(foot)
        }

        if (showLabels && active) {
          const sp = makePillLabel(n.name_zh, `夏普 ${n.sharpe.toFixed(2)}`, hexStr, 3.25, 0.8)
          sp.position.set(x, y + r + 0.9, z)
          scene.add(sp)
        }
      })
    }

    // Raycaster Hover & Click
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
        const m = lastHover.material as THREE.MeshStandardMaterial
        m.emissiveIntensity = lastHover.userData.baseEmissive ?? 0.2
        lastHover = null
      }
      if (hits.length > 0) {
        const hitMesh = hits[0].object as THREE.Mesh
        lastHover = hitMesh
        ;(hitMesh.material as THREE.MeshStandardMaterial).emissiveIntensity = 1.15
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

    const clock = new THREE.Clock()
    let rafId = 0
    const animate = () => {
      rafId = requestAnimationFrame(animate)
      const dt = clock.getDelta()
      const t = clock.elapsedTime

      stars.rotation.y += dt * 0.012
      animatedRings.forEach((ar, i) => {
        if (mode === 'city') {
          ar.mesh.position.y = ar.baseY + Math.sin(t * ar.speed + i) * 0.16
        } else {
          ar.mesh.rotation.y += dt * ar.speed
          if (mode === 'scatter') {
            ar.mesh.position.y = ar.baseY + Math.sin(t * 1.4 + i) * 0.12
          }
        }
      })

      flowParticles.forEach((fp) => {
        fp.t = (fp.t + dt * fp.speed) % 1
        fp.mesh.position.copy(fp.curve.getPoint(fp.t))
      })

      if (camTargetRef.current) {
        camera.position.lerp(camTargetRef.current.pos, 0.08)
        controls.target.lerp(camTargetRef.current.target, 0.08)
        if (camera.position.distanceTo(camTargetRef.current.pos) < 0.12) {
          camTargetRef.current = null
        }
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
      controls.dispose()
      composer.dispose()
      renderer.dispose()
    }
  }, [sceneData, mode, metric, colorScheme, autoRotate, bloomEnabled, showLabels, focusSector, onJumpToSymbol])

  return (
    <div className="space-y-3">
      {/* Control Toolbar */}
      <div className="term-card flex flex-wrap items-center justify-between gap-2.5 p-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'city' as const, label: '3D 玻璃塔楼地形', icon: Box },
            { id: 'constellation' as const, label: '3D 相关性光子星云', icon: Network },
            { id: 'scatter' as const, label: '3D 晶格风险收益空间', icon: ScatterChart },
          ].map((t) => {
            const Icon = t.icon
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setMode(t.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-all ${
                  mode === t.id
                    ? 'bg-gradient-to-r from-blue-600/35 to-indigo-600/35 text-blue-200 border border-blue-400/50 shadow-sm shadow-blue-500/20'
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
          {mode === 'city' && (
            <div className="flex rounded-md border border-[#1e2636] bg-[#0b0e14] p-0.5 text-[11px]">
              {[
                { k: 'cap' as const, label: '市值' },
                { k: 'amount' as const, label: '成交额' },
                { k: 'change' as const, label: '涨跌强度' },
              ].map((m) => (
                <button
                  key={m.k}
                  type="button"
                  onClick={() => setMetric(m.k)}
                  className={`rounded px-2 py-0.5 transition-colors ${metric === m.k ? 'bg-blue-600/80 text-white' : 'text-slate-400'}`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          )}

          {/* Camera Presets */}
          <div className="hidden sm:flex items-center gap-1 rounded-md border border-[#1e2636] bg-[#0b0e14] p-0.5 text-[11px]">
            <Camera className="ml-1.5 mr-0.5 h-3 w-3 text-slate-500" />
            <button type="button" onClick={() => triggerCameraPreset('hero')} className="rounded px-2 py-0.5 text-slate-300 hover:bg-[#1a2232]">全景</button>
            <button type="button" onClick={() => triggerCameraPreset('top')} className="rounded px-2 py-0.5 text-slate-300 hover:bg-[#1a2232]">俯瞰</button>
            <button type="button" onClick={() => triggerCameraPreset('low')} className="rounded px-2 py-0.5 text-slate-300 hover:bg-[#1a2232]">仰视</button>
          </div>

          <button
            type="button"
            onClick={() => setBloomEnabled((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] ${
              bloomEnabled ? 'border-amber-500/40 bg-amber-500/15 text-amber-200' : 'border-[#1e2636] text-slate-400'
            }`}
          >
            <Sparkles className="h-3 w-3" /> 泛光
          </button>
          <button
            type="button"
            onClick={() => setShowLabels((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] ${
              showLabels ? 'border-cyan-500/40 bg-cyan-500/15 text-cyan-200' : 'border-[#1e2636] text-slate-400'
            }`}
          >
            <Eye className="h-3 w-3" /> 标签
          </button>
          <button
            type="button"
            onClick={() => setAutoRotate((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] ${
              autoRotate ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300' : 'border-[#1e2636] text-slate-400'
            }`}
          >
            <RotateCw className={`h-3 w-3 ${autoRotate ? 'animate-spin' : ''}`} style={{ animationDuration: '6s' }} />
            旋转
          </button>
        </div>
      </div>

      {/* Main WebGL Viewport */}
      <div
        className="term-card relative overflow-hidden border-[#24324d]"
        style={{ height: 'calc(100vh - 210px)', minHeight: 520 }}
      >
        <div ref={mountRef} className="h-full w-full" />

        {/* Top-Left Title HUD */}
        <div className="pointer-events-none absolute left-4 top-4 rounded-xl border border-white/10 bg-[#070b13]/75 px-3.5 py-2.5 backdrop-blur-md">
          <div className="flex items-center gap-2 text-xs font-semibold text-white">
            <span className="h-2 w-2 rounded-full bg-blue-400 animate-pulse" />
            {mode === 'city'
              ? 'A股行业龙头三维玻璃塔楼 · ACES + Bloom'
              : mode === 'constellation'
              ? 'A股收益相关性光子星云（曲线连线 ≥ 0.42）'
              : '三维量化晶格空间（波动率 × 年化收益 × 夏普）'}
          </div>
          <div className="mt-0.5 text-[10px] text-slate-400">
            左键旋转 · 滚轮缩放 · 右键平移 · 点击柱体/星体直达 K 线 · {sceneData?.nodes.length ?? 0} 个实时节点
          </div>
        </div>

        {/* Top-Right Trend Color Legend */}
        <div className="pointer-events-none absolute right-4 top-4 hidden md:flex items-center gap-2 rounded-lg border border-white/10 bg-[#070b13]/75 px-3 py-1.5 text-[10px] text-slate-300 backdrop-blur-md">
          <span>{colorScheme === 'cn' ? '跌 -4%' : '涨 +4%'}</span>
          <div
            className="h-2 w-24 rounded-full"
            style={{
              background:
                colorScheme === 'cn'
                  ? 'linear-gradient(90deg, #10b981 0%, #64748b 50%, #ef4444 100%)'
                  : 'linear-gradient(90deg, #ef4444 0%, #64748b 50%, #10b981 100%)',
            }}
          />
          <span>{colorScheme === 'cn' ? '涨 +4%' : '跌 -4%'}</span>
        </div>

        {/* Bottom Sector Spotlight Bar */}
        {sectors.length > 0 && (
          <div className="absolute bottom-3.5 left-4 right-4 flex flex-wrap items-center justify-center gap-1.5">
            <button
              type="button"
              onClick={() => setFocusSector('ALL')}
              className={`rounded-full px-2.5 py-1 text-[10px] font-medium backdrop-blur-md transition-all ${
                focusSector === 'ALL'
                  ? 'border border-blue-400/60 bg-blue-500/25 text-white shadow'
                  : 'border border-white/10 bg-[#070b13]/70 text-slate-400 hover:text-white'
              }`}
            >
              全部板块
            </button>
            {sectors.map((sec) => (
              <button
                key={sec}
                type="button"
                onClick={() => setFocusSector(focusSector === sec ? 'ALL' : sec)}
                className={`rounded-full px-2.5 py-1 text-[10px] font-medium backdrop-blur-md transition-all ${
                  focusSector === sec
                    ? 'border border-amber-400/60 bg-amber-500/25 text-amber-100 shadow'
                    : 'border border-white/10 bg-[#070b13]/70 text-slate-400 hover:text-white'
                }`}
              >
                {sec}
              </button>
            ))}
          </div>
        )}

        {/* Hover Glassmorphism Card */}
        {hovered && (
          <div
            className="pointer-events-none absolute z-20 w-60 rounded-xl border border-blue-400/45 bg-[#090f1d]/92 p-3.5 text-xs shadow-2xl shadow-blue-950/60 backdrop-blur-lg"
            style={{
              left: Math.min(hoverPos.x + 18, 860),
              top: Math.max(18, hoverPos.y - 26),
            }}
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold text-white">{hovered.name_zh}</span>
              <span className="rounded bg-blue-500/15 px-1.5 py-0.5 font-mono text-[10px] text-blue-300">
                {hovered.symbol}
              </span>
            </div>
            <div className="mt-1 text-[10px] text-slate-400">{hovered.sector}</div>
            <div className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-1.5 font-mono tabular text-[11px] border-t border-white/10 pt-2">
              <div className="text-slate-400">现价 <strong className="text-white">¥{hovered.price.toFixed(2)}</strong></div>
              <div className="text-slate-400">
                涨跌 <strong className={hovered.change_pct >= 0 ? 'text-up' : 'text-down'}>{fmtPct(hovered.change_pct)}</strong>
              </div>
              <div className="text-slate-400">市值 <strong className="text-slate-100">{hovered.total_cap_yi}亿</strong></div>
              <div className="text-slate-400">换手 <strong className="text-slate-100">{hovered.turnover_rate ? `${hovered.turnover_rate}%` : '—'}</strong></div>
              <div className="text-slate-400">PE <strong className="text-slate-100">{hovered.pe_ttm ?? '—'}</strong></div>
              <div className="text-slate-400">夏普 <strong className="text-amber-300">{hovered.sharpe.toFixed(2)}</strong></div>
            </div>
            <div className="mt-2 text-center text-[10px] text-blue-300/80">点击进入个股深度 K 线研判 →</div>
          </div>
        )}
      </div>
    </div>
  )
}
