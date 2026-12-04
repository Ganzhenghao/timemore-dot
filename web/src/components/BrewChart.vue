<script setup lang="ts">
/**
 * 冲煮曲线图：自绘 canvas。
 * 实际曲线（金色实线 + 渐变填充）、计划目标曲线（虚线）、
 * 步骤与间隙背景、当前步骤高亮、目标节点标注、实时播放头与末点、
 * 可选流速曲线（右轴）、hover 数值提示。
 */
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { stepGaps, weightAt, type PlanStep, type CurvePoint } from '../core/planModel'
import type { SessionSample } from '../core/brewSession'

const props = withDefaults(
  defineProps<{
    samples: SessionSample[]
    /** 可选对比记录采样（历史页双曲线对比） */
    compareSamples?: SessionSample[] | null
    compareLabel?: string
    targetCurve?: CurvePoint[] | null
    steps?: PlanStep[] | null
    live?: boolean
    currentStep?: PlanStep | null
    height?: number
    /** 叠加流速曲线（右轴） */
    showFlow?: boolean
  }>(),
  { compareSamples: null, compareLabel: '对比', live: false, currentStep: null, height: 320, showFlow: false },
)

const canvasRef = ref<HTMLCanvasElement | null>(null)
const wrapRef = ref<HTMLDivElement | null>(null)
const hover = ref<{ x: number; y: number; tS: number; wG: number; fGps: number; compareWG: number | null } | null>(null)

let resizeObserver: ResizeObserver | null = null
let rafId = 0

interface Scale {
  xMax: number
  yMax: number
  tickStep: number
  flowMax: number
  padL: number
  padR: number
  padT: number
  padB: number
  px: (tS: number) => number
  py: (wG: number) => number
  /** 流速 → 右轴纵坐标（占绘图区下方 42%，与注水曲线错开） */
  pfy: (fGps: number) => number
}

function computeScale(w: number, h: number): Scale {
  const lastSampleT = props.samples.length ? props.samples[props.samples.length - 1]!.t / 1000 : 0
  const lastCmpT = props.compareSamples?.length
    ? props.compareSamples[props.compareSamples.length - 1]!.t / 1000
    : 0
  const targetT = props.targetCurve?.length ? props.targetCurve[props.targetCurve.length - 1]!.tS : 0
  const xMax = Math.max(30, lastSampleT, lastCmpT, targetT) * 1.06 + 2
  let wMax = 50
  for (const s of props.samples) if (s.w > wMax) wMax = s.w
  if (props.compareSamples) for (const s of props.compareSamples) if (s.w > wMax) wMax = s.w
  if (props.targetCurve) for (const p of props.targetCurve) if (p.wG > wMax) wMax = p.wG
  // nice ticks：刻度步长取好看值（10/20/25/50/…），保证刻度均匀且为整数
  const raw = wMax * 1.05 + 5
  const niceSteps = [10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000]
  const tickStep = niceSteps.find((s) => s >= raw / 4) ?? 10000
  const yMax = Math.ceil(raw / tickStep) * tickStep
  const padL = 44
  const padR = props.showFlow ? 34 : 14
  const padT = 26
  const padB = 24
  // 流速右轴上限取峰值 ×1.2 并向上取偶数，读数整齐
  let fPeak = 0
  for (const s of props.samples) if (s.f > fPeak) fPeak = s.f
  if (props.compareSamples) for (const s of props.compareSamples) if (s.f > fPeak) fPeak = s.f
  const flowMax = Math.max(5, Math.ceil((fPeak * 1.2) / 2) * 2)
  return {
    xMax,
    yMax,
    tickStep,
    flowMax,
    padL,
    padR,
    padT,
    padB,
    px: (tS) => padL + (tS / xMax) * (w - padL - padR),
    py: (wG) => h - padB - (Math.max(0, wG) / yMax) * (h - padT - padB),
    pfy: (fGps) =>
      h - padB - (Math.min(flowMax, Math.max(0, fGps)) / flowMax) * (h - padT - padB) * 0.42,
  }
}

function draw(): void {
  const cv = canvasRef.value
  const wrap = wrapRef.value
  if (!cv || !wrap) return
  const w = wrap.clientWidth
  const h = props.height
  const dpr = window.devicePixelRatio || 1
  if (cv.width !== w * dpr || cv.height !== h * dpr) {
    cv.width = w * dpr
    cv.height = h * dpr
  }
  const ctx = cv.getContext('2d')
  if (!ctx) return
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, w, h)

  const sc = computeScale(w, h)
  const AC = '#c8a96e'
  const MUT = '#555'
  const FAINT = '#222'
  const top = sc.padT - 2 // 背景带与竖线统一从标签下沿开始
  const bottom = h - sc.padB

  // ── 间隙背景（步骤之间的自然下滤等空档） ────────────────────
  if (props.steps?.length) {
    for (const g of stepGaps(props.steps)) {
      const x0 = sc.px(g.startS)
      const x1 = sc.px(g.endS)
      ctx.fillStyle = 'rgba(122,207,224,0.04)'
      ctx.fillRect(x0, top, x1 - x0, bottom - top)
      ctx.font = '11px system-ui'
      ctx.textAlign = 'left'
      // 标签放不下整条带（或会越出绘图区右缘）时不画，避免窄容器下压到相邻带
      if (x1 - x0 > 40 && x0 + 4 + ctx.measureText('间隙').width <= Math.min(x1 - 2, w - sc.padR)) {
        ctx.fillStyle = MUT
        ctx.fillText('间隙', x0 + 4, 16)
      }
    }
  }

  // ── 步骤背景与分界 ─────────────────────────────────────
  if (props.steps?.length) {
    for (const s of props.steps) {
      const x0 = sc.px(s.startS)
      const x1 = sc.px(s.endS)
      const isCurrent = props.live && props.currentStep === s
      ctx.fillStyle = s.type === 'pour' ? 'rgba(200,169,110,0.05)' : 'rgba(122,207,224,0.04)'
      if (isCurrent) ctx.fillStyle = s.type === 'pour' ? 'rgba(200,169,110,0.13)' : 'rgba(122,207,224,0.10)'
      ctx.fillRect(x0, top, x1 - x0, bottom - top)
      ctx.strokeStyle = FAINT
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(x1 + 0.5, top)
      ctx.lineTo(x1 + 0.5, bottom)
      ctx.stroke()
      // 步骤标签（pour 显示目标克重）
      const label = s.label ?? (s.type === 'pour' ? `注水→${s.targetG}g` : '停顿')
      ctx.font = '11px system-ui'
      ctx.textAlign = 'left'
      // 同间隙带：标签超出带宽或绘图区右缘时不画，窄容器下避免相邻标签互相侵入
      if (x1 - x0 > 40 && x0 + 4 + ctx.measureText(label).width <= Math.min(x1 - 2, w - sc.padR)) {
        ctx.fillStyle = isCurrent ? AC : MUT
        ctx.fillText(label, x0 + 4, 16)
      }
    }
  }

  // ── 网格与坐标 ──────────────────────────────────────────
  ctx.strokeStyle = FAINT
  ctx.lineWidth = 1
  ctx.font = '11px ui-monospace, monospace'
  ctx.fillStyle = MUT
  ctx.textAlign = 'right'
  for (let wG = 0; wG <= sc.yMax; wG += sc.tickStep) {
    const y = sc.py(wG)
    ctx.beginPath()
    ctx.moveTo(sc.padL, y)
    ctx.lineTo(w - sc.padR, y)
    ctx.stroke()
    ctx.fillText(`${wG}`, sc.padL - 6, y + 4)
  }
  ctx.textAlign = 'center'
  const stepSec = sc.xMax > 300 ? 60 : sc.xMax > 120 ? 30 : 15
  for (let t = 0; t <= sc.xMax; t += stepSec) {
    const x = sc.px(t)
    ctx.fillStyle = MUT
    ctx.fillText(`${t}`, x, h - 8)
  }
  // 流速右轴刻度
  if (props.showFlow) {
    ctx.textAlign = 'left'
    ctx.fillStyle = 'rgba(122,207,224,0.6)'
    for (const f of [0, sc.flowMax / 2, sc.flowMax]) {
      const y = sc.pfy(f)
      ctx.fillText(`${Math.round(f)}`, w - sc.padR + 6, y + 4)
    }
  }

  // ── 目标曲线（虚线）+ 注水目标节点标注 ────────────────────
  if (props.targetCurve?.length && props.targetCurve.length >= 2) {
    ctx.strokeStyle = 'rgba(200,169,110,0.55)'
    ctx.lineWidth = 1.5
    ctx.setLineDash([5, 4])
    ctx.beginPath()
    props.targetCurve.forEach((p, i) => {
      const x = sc.px(p.tS)
      const y = sc.py(p.wG)
      if (i === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    })
    ctx.stroke()
    ctx.setLineDash([])

    // 各注水步骤终点 = 累计目标节点；已越过时点亮
    if (props.steps?.length) {
      const lastT = props.samples.length ? props.samples[props.samples.length - 1]!.t / 1000 : 0
      ctx.font = '11px ui-monospace, monospace'
      ctx.textAlign = 'left'
      for (const s of props.steps) {
        if (s.type !== 'pour' || s.targetG == null) continue
        const x = sc.px(s.endS)
        if (x > w - sc.padR - 34) continue
        const y = sc.py(s.targetG)
        const reached = lastT >= s.endS
        ctx.beginPath()
        ctx.arc(x, y, 2.8, 0, Math.PI * 2)
        ctx.fillStyle = reached ? AC : '#5c5548'
        ctx.fill()
        ctx.fillStyle = reached ? '#d5c199' : '#7f786d'
        ctx.fillText(`${s.targetG}g`, x + 5, y - 7)
      }
    }
  }

  // ── 实际曲线 ────────────────────────────────────────────
  const pts = props.samples
  if (pts.length >= 2) {
    const grad = ctx.createLinearGradient(0, sc.padT, 0, bottom)
    grad.addColorStop(0, 'rgba(200,169,110,0.22)')
    grad.addColorStop(1, 'rgba(200,169,110,0)')
    ctx.beginPath()
    pts.forEach((s, i) => {
      const x = sc.px(s.t / 1000)
      const y = sc.py(s.w)
      if (i === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    })
    const lastX = sc.px(pts[pts.length - 1]!.t / 1000)
    const firstX = sc.px(pts[0]!.t / 1000)
    ctx.lineTo(lastX, bottom)
    ctx.lineTo(firstX, bottom)
    ctx.closePath()
    ctx.fillStyle = grad
    ctx.fill()

    // 流速曲线（右轴，弱化以免与注水主曲线抢焦点）
    if (props.showFlow) {
      ctx.beginPath()
      pts.forEach((s, i) => {
        const x = sc.px(s.t / 1000)
        const y = sc.pfy(s.f)
        if (i === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      })
      ctx.strokeStyle = 'rgba(122,207,224,0.7)'
      ctx.lineWidth = 1.4
      ctx.lineJoin = 'round'
      ctx.stroke()
    }

    ctx.beginPath()
    pts.forEach((s, i) => {
      const x = sc.px(s.t / 1000)
      const y = sc.py(s.w)
      if (i === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    })
    ctx.strokeStyle = AC
    ctx.lineWidth = 1.8
    ctx.lineJoin = 'round'
    ctx.stroke()

    // 对比记录曲线（青蓝色实线，不加渐变填充以免与主曲线混淆）
    const cmp = props.compareSamples
    if (cmp && cmp.length) {
      if (props.showFlow) {
        ctx.beginPath()
        cmp.forEach((s, i) => {
          const x = sc.px(s.t / 1000)
          const y = sc.pfy(s.f)
          if (i === 0) ctx.moveTo(x, y)
          else ctx.lineTo(x, y)
        })
        ctx.strokeStyle = 'rgba(130,175,245,0.55)'
        ctx.lineWidth = 1.2
        ctx.setLineDash([3, 3])
        ctx.stroke()
        ctx.setLineDash([])
      }
      ctx.beginPath()
      cmp.forEach((s, i) => {
        const x = sc.px(s.t / 1000)
        const y = sc.py(s.w)
        if (i === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      })
      ctx.strokeStyle = '#6fb8e8'
      ctx.lineWidth = 1.6
      ctx.lineJoin = 'round'
      ctx.stroke()
    }

    if (props.live) {
      const last = pts[pts.length - 1]!
      const x = sc.px(last.t / 1000)
      const y = sc.py(last.w)
      // 播放头：贯穿当前时刻的竖线
      ctx.strokeStyle = 'rgba(200,169,110,0.45)'
      ctx.lineWidth = 1
      ctx.setLineDash([3, 3])
      ctx.beginPath()
      ctx.moveTo(x, top)
      ctx.lineTo(x, bottom)
      ctx.stroke()
      ctx.setLineDash([])
      ctx.beginPath()
      ctx.arc(x, y, 4, 0, Math.PI * 2)
      ctx.fillStyle = AC
      ctx.shadowColor = AC
      ctx.shadowBlur = 10
      ctx.fill()
      ctx.shadowBlur = 0
    }
  }

  // ── hover 提示 ──────────────────────────────────────────
  if (hover.value && pts.length) {
    const hv = hover.value
    ctx.strokeStyle = 'rgba(240,236,228,0.25)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(hv.x, top)
    ctx.lineTo(hv.x, bottom)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(hv.x, hv.y, 3.5, 0, Math.PI * 2)
    ctx.fillStyle = '#f0ece4'
    ctx.fill()
    const cmpPart =
      hv.compareWG != null
        ? `  |  ${props.compareLabel} ${hv.compareWG.toFixed(1)}g (Δ${hv.wG - hv.compareWG >= 0 ? '+' : ''}${(hv.wG - hv.compareWG).toFixed(1)})`
        : ''
    const text = `${Math.floor(hv.tS / 60)}:${String(Math.floor(hv.tS % 60)).padStart(2, '0')}  ${hv.wG.toFixed(1)}g  ${hv.fGps.toFixed(1)}g/s${cmpPart}`
    ctx.font = '12px ui-monospace, monospace'
    const tw = ctx.measureText(text).width + 16
    const bx = Math.min(Math.max(hv.x + 10, sc.padL), w - sc.padR - tw)
    ctx.fillStyle = 'rgba(30,30,30,0.95)'
    ctx.strokeStyle = '#3a3a3a'
    ctx.beginPath()
    ctx.roundRect(bx, 30, tw, 24, 4)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = '#f0ece4'
    ctx.textAlign = 'left'
    ctx.fillText(text, bx + 8, 46)
  }
}

function requestRedraw(): void {
  cancelAnimationFrame(rafId)
  rafId = requestAnimationFrame(draw)
}

function onMove(e: MouseEvent): void {
  const cv = canvasRef.value
  const pts = props.samples
  if (!cv || !pts.length) return
  const rect = cv.getBoundingClientRect()
  const x = e.clientX - rect.left
  const w = rect.width
  const sc = computeScale(w, props.height)
  const tPx = (x - sc.padL) / (w - sc.padL - sc.padR)
  const tMs = tPx * sc.xMax * 1000
  // 找最近样本
  let best = pts[0]!
  let bestD = Infinity
  for (const s of pts) {
    const d = Math.abs(s.t - tMs)
    if (d < bestD) {
      bestD = d
      best = s
    }
  }
  const compareWG =
    props.compareSamples && props.compareSamples.length
      ? weightAt(props.compareSamples, best.t / 1000)
      : null
  hover.value = { x: sc.px(best.t / 1000), y: sc.py(best.w), tS: best.t / 1000, wG: best.w, fGps: best.f, compareWG }
  requestRedraw()
}

function onLeave(): void {
  hover.value = null
  requestRedraw()
}

onMounted(() => {
  resizeObserver = new ResizeObserver(requestRedraw)
  if (wrapRef.value) resizeObserver.observe(wrapRef.value)
  requestRedraw()
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  cancelAnimationFrame(rafId)
})

watch(
  () => [
    props.samples.length,
    props.compareSamples?.length ?? 0,
    props.compareSamples,
    props.targetCurve,
    props.currentStep,
    props.height,
    props.showFlow,
  ],
  requestRedraw,
  { deep: true },
)
</script>

<template>
  <div ref="wrapRef" class="chart-wrap">
    <canvas ref="canvasRef" :style="{ height: `${height}px` }" @mousemove="onMove" @mouseleave="onLeave"></canvas>
  </div>
</template>

<style scoped>
.chart-wrap {
  position: relative;
  width: 100%;
}

canvas {
  display: block;
  width: 100%;
}
</style>
