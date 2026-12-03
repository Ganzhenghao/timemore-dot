/**
 * 冲煮计划模型：步骤定义、校验、目标曲线计算、步骤定位。
 * 目标曲线纵轴为注水量（g），从 0 开始累积。
 */

export interface PlanStep {
  type: 'pour' | 'pause'
  /** 步骤标签，如 闷蒸/第二段/结束萃取 */
  label?: string
  startS: number
  endS: number
  /** 注水步骤的目标注水总量 g（递增） */
  targetG?: number
}

export interface BrewPlan {
  id?: number
  name: string
  coffeeWeight?: number | null
  ratio?: number | null
  steps: PlanStep[]
  createdAt?: number
  updatedAt?: number
}

/**
 * 冲煮记录保存的计划快照：保存时刻的计划副本（无 id/时间戳）。
 * 历史对比以快照为准，不随计划的后续修改/删除失真。
 */
export interface PlanSnapshot {
  name: string
  coffeeWeight: number | null
  ratio: number | null
  steps: PlanStep[]
}

/**
 * 校验步骤列表，返回 null 表示合法，否则返回错误信息。
 * 规则：非空、按 startS 升序、区间不重叠、endS > startS ≥ 0、
 * 注水步骤 targetG 必填且严格递增。
 */
export function validateSteps(steps: PlanStep[]): string | null {
  if (!Array.isArray(steps) || steps.length === 0) return '至少需要一个步骤'
  let prevEnd: number | null = null
  let prevTarget = 0
  for (const s of steps) {
    if (s.type !== 'pour' && s.type !== 'pause') return '步骤类型必须为 注水 或 停顿'
    const { startS, endS } = s
    if (!Number.isFinite(startS) || !Number.isFinite(endS) || startS < 0 || endS <= startS) {
      return '步骤起止时间无效：需 startS ≥ 0 且 endS > startS'
    }
    if (prevEnd !== null && startS < prevEnd) return '步骤时间区间有重叠'
    if (s.type === 'pour') {
      if (!Number.isFinite(s.targetG) || (s.targetG ?? 0) <= prevTarget) {
        return '注水步骤的目标克重必须递增'
      }
      prevTarget = s.targetG!
    }
    prevEnd = endS
  }
  return null
}

/**
 * 缩放系数：实际粉量 / 计划粉量。
 * 换算关闭、计划未设粉量或实际未设粉量（无基准）时返回 null。
 */
export function scaleFor(
  plan: Pick<BrewPlan, 'coffeeWeight'> | null | undefined,
  actualCoffee: number | null | undefined,
  enabled = true,
): number | null {
  if (!enabled) return null
  const base = plan?.coffeeWeight
  if (base == null || !Number.isFinite(base) || base <= 0) return null
  if (actualCoffee == null || !Number.isFinite(actualCoffee) || actualCoffee <= 0) return null
  return actualCoffee / base
}

/** 按系数缩放注水步骤的目标克重（保留 1 位小数），时间轴与停顿步骤不变 */
export function scaledSteps(steps: PlanStep[], scale: number): PlanStep[] {
  if (!Number.isFinite(scale) || scale <= 0 || scale === 1) return steps
  return steps.map((s) => {
    if (s.type !== 'pour' || s.targetG == null || !Number.isFinite(s.targetG)) return { ...s }
    return { ...s, targetG: Math.round(s.targetG * scale * 10) / 10 }
  })
}

/** 生效步骤：换算开启且有粉量基准时按比例缩放，否则原样返回 plan.steps */
export function effectiveSteps(
  plan: Pick<BrewPlan, 'coffeeWeight' | 'steps'>,
  actualCoffee: number | null | undefined,
  enabled = true,
): PlanStep[] {
  const scale = scaleFor(plan, actualCoffee, enabled)
  return scale == null ? plan.steps : scaledSteps(plan.steps, scale)
}

/** 计划总时长（秒） */
export function planDurationS(steps: PlanStep[]): number {
  return steps.reduce((m, s) => Math.max(m, s.endS), 0)
}

export interface CurvePoint {
  tS: number
  wG: number
}

/**
 * 目标注水曲线：注水步骤线性爬升到目标，停顿水平。
 * 返回折线点序列（含 t=0 起点）。
 */
export function targetCurve(steps: PlanStep[]): CurvePoint[] {
  const pts: CurvePoint[] = [{ tS: 0, wG: 0 }]
  let level = 0
  for (const s of steps) {
    if (s.type === 'pour') {
      pts.push({ tS: s.startS, wG: level })
      level = s.targetG ?? level
      pts.push({ tS: s.endS, wG: level })
    } else {
      pts.push({ tS: s.startS, wG: level })
      pts.push({ tS: s.endS, wG: level })
    }
  }
  return pts
}

/** 时刻 tS 处的目标注水量（g），线性插值 */
export function targetAt(steps: PlanStep[], tS: number): number {
  const curve = targetCurve(steps)
  if (tS <= 0) return 0
  for (let i = 1; i < curve.length; i++) {
    const a = curve[i - 1]!
    const b = curve[i]!
    if (tS <= b.tS) {
      if (b.tS === a.tS) return b.wG
      const r = (tS - a.tS) / (b.tS - a.tS)
      return a.wG + r * (b.wG - a.wG)
    }
  }
  return curve[curve.length - 1]!.wG
}

/** 注水步骤的段注水量 g（该目标与上一注水目标之差；停顿或未知步骤为 0） */
export function stepIncG(steps: PlanStep[], step: PlanStep): number {
  if (step.type !== 'pour') return 0
  let prev = 0
  for (const s of steps) {
    if (s.type !== 'pour' || s.targetG == null) continue
    if (s === step) return Math.max(0, s.targetG - prev)
    prev = s.targetG
  }
  return 0
}

/** 步骤开始时的累计注水目标 g（停顿步骤无自身目标，展示需回看上一注水目标） */
export function stepLevelG(steps: PlanStep[], step: PlanStep): number {
  let level = 0
  for (const s of steps) {
    if (s === step) return level
    if (s.type === 'pour' && s.targetG != null) level = s.targetG
  }
  return level
}

/** 注水步骤的建议平均流速 g/s（段注水量 / 段时长） */
export function idealFlowGps(steps: PlanStep[], step: PlanStep): number {
  if (step.type !== 'pour') return 0
  const durS = step.endS - step.startS
  return durS > 0 ? stepIncG(steps, step) / durS : 0
}

/** 步骤之间的空档区间（含计划开始前的空档），用于图表底色与时间轴 */
export function stepGaps(steps: PlanStep[]): { startS: number; endS: number }[] {
  const gaps: { startS: number; endS: number }[] = []
  let prevEnd = 0
  for (const s of steps) {
    if (s.startS > prevEnd) gaps.push({ startS: prevEnd, endS: s.startS })
    prevEnd = Math.max(prevEnd, s.endS)
  }
  return gaps
}

/**
 * 二分查找：tMs 及之前最近一个样本的重量 g。
 * 无样本或 tMs 早于首个样本时返回 null（供阶段复盘取「该时刻实际注水量」）。
 */
export function weightAt(samples: { t: number; w: number }[], tMs: number): number | null {
  if (!samples.length || tMs < samples[0]!.t) return null
  let lo = 0
  let hi = samples.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (samples[mid]!.t <= tMs) lo = mid
    else hi = mid - 1
  }
  return samples[lo]!.w
}

/** 定位当前与下一步骤；tS 超出计划范围时 current 为 null、done 为 true */
export function stepAt(
  steps: PlanStep[],
  tS: number,
): { current: PlanStep | null; next: PlanStep | null; done: boolean } {
  let current: PlanStep | null = null
  let next: PlanStep | null = null
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i]!
    if (tS >= s.startS && tS < s.endS) {
      current = s
      next = steps[i + 1] ?? null
      return { current, next, done: false }
    }
  }
  // 计划间隙（步骤之间的空档）或结束后：找到下一个未开始的步骤
  for (const s of steps) {
    if (tS < s.startS) {
      return { current: null, next: s, done: false }
    }
  }
  return { current: null, next: null, done: true }
}

/** 默认模板：示例中的三段式 */
export function defaultPlan(): BrewPlan {
  return {
    name: '经典三段式',
    coffeeWeight: 15,
    ratio: 16,
    steps: [
      { type: 'pour', label: '第一段注水', startS: 0, endS: 10, targetG: 45 },
      { type: 'pause', label: '闷蒸', startS: 10, endS: 30 },
      { type: 'pour', label: '第二段注水', startS: 30, endS: 45, targetG: 120 },
      { type: 'pause', label: '停顿', startS: 45, endS: 55 },
      { type: 'pour', label: '第三段注水', startS: 55, endS: 70, targetG: 240 },
      { type: 'pause', label: '结束萃取', startS: 105, endS: 130 },
    ],
  }
}

/** 秒 → mm:ss */
export function formatClock(s: number): string {
  const m = Math.floor(s / 60)
  const ss = Math.floor(s % 60)
  return `${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}`
}
