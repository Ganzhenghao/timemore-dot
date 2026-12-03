/**
 * 手冲模式计划选择与参数配置共用模型：
 * - 配置模式（方案 A 轻抽屉 / 方案 B 双态工作台）解析
 * - 连续时间轴分段构建（用于摘要卡、计划卡片与进度播放头）
 * - 分段注水换算对比明细与摘要文案
 * - 近期咖啡豆快捷列表维护与常用手冲预设
 */
import { effectiveSteps, planDurationS, scaleFor, type BrewPlan, type PlanStep } from './planModel'

export type PourConfigMode = 'drawer' | 'stage'

export const POUR_CONFIG_MODE_STORAGE_KEY = 'pourConfigMode'
export const RECENT_BEANS_STORAGE_KEY = 'recentBeans'

export const DOSE_PRESETS: readonly number[] = [15, 18, 20]
export const DRIPPER_PRESETS: readonly string[] = ['V60', '折纸 Origami', 'Kalita 185', '聪明杯', '辛鹿甜甜圈']
export const RECENT_BEAN_FALLBACKS: readonly string[] = ['耶加雪菲 水洗', '哥伦比亚 瑰夏', '肯尼亚 AA']

export interface PlanTimelineSegment {
  type: 'pour' | 'pause'
  startS: number
  endS: number
  label?: string
  targetG?: number
}

export interface PlanTimelineSummary {
  totalS: number
  pours: number
  targetG: number
  segs: PlanTimelineSegment[]
}

export interface ScaledPourRow {
  index: number
  label: string
  startS: number
  endS: number
  origTargetG: number
  effectiveTargetG: number
  scaled: boolean
}

export interface ScaleSummary {
  active: boolean
  factor: number | null
  origTotalG: number
  effectiveTotalG: number
  text: string
}

/** 校验并解析本地存储的配置模式，默认回退到方案 A（drawer） */
export function parsePourConfigMode(raw: string | null | undefined): PourConfigMode {
  return raw === 'stage' ? 'stage' : 'drawer'
}

/** 把步骤之间的空档补成停顿，生成连续分段条所需数据 */
export function buildPlanTimeline(steps: PlanStep[]): PlanTimelineSummary | null {
  if (!steps.length) return null
  const totalS = planDurationS(steps)
  if (totalS <= 0) return null

  const segs: PlanTimelineSegment[] = []
  let t = 0
  for (const s of steps) {
    if (s.startS > t) segs.push({ type: 'pause', startS: t, endS: s.startS })
    const start = Math.max(t, s.startS)
    if (s.endS > start) {
      segs.push({ type: s.type, startS: start, endS: s.endS, label: s.label, targetG: s.targetG })
    }
    t = Math.max(t, s.endS)
  }

  const pours = steps.filter((s) => s.type === 'pour').length
  let targetG = 0
  for (let i = steps.length - 1; i >= 0; i--) {
    const st = steps[i]!
    if (st.type === 'pour' && st.targetG != null) {
      targetG = st.targetG
      break
    }
  }
  return { totalS, pours, targetG, segs }
}

/** 计算原计划总目标水量（g） */
export function planTargetWaterG(steps: PlanStep[]): number {
  for (let i = steps.length - 1; i >= 0; i--) {
    const st = steps[i]!
    if (st.type === 'pour' && st.targetG != null) return st.targetG
  }
  return 0
}

/** 生成每段注水的原目标与换算后目标明细（用于方案 B 分段换算表） */
export function buildScaledPourRows(
  plan: Pick<BrewPlan, 'coffeeWeight' | 'steps'> | null | undefined,
  actualCoffee: number | null | undefined,
  scaleEnabled: boolean,
): ScaledPourRow[] {
  if (!plan || !plan.steps.length) return []
  const eff = effectiveSteps(plan, actualCoffee, scaleEnabled)
  const factor = scaleFor(plan, actualCoffee, scaleEnabled)
  const isScaled = factor != null && Math.abs(factor - 1) > 1e-6

  const rows: ScaledPourRow[] = []
  let pourIdx = 0
  for (let i = 0; i < plan.steps.length; i++) {
    const orig = plan.steps[i]!
    if (orig.type !== 'pour' || orig.targetG == null) continue
    const effStep = eff[i]
    pourIdx += 1
    rows.push({
      index: pourIdx,
      label: orig.label?.trim() || `第 ${pourIdx} 段注水`,
      startS: orig.startS,
      endS: orig.endS,
      origTargetG: orig.targetG,
      effectiveTargetG: effStep?.targetG ?? orig.targetG,
      scaled: isScaled,
    })
  }
  return rows
}

/** 汇总当前动态换算状态，供方案 A/B 卡片与配置面板复用 */
export function buildScaleSummary(
  plan: Pick<BrewPlan, 'coffeeWeight' | 'steps'> | null | undefined,
  actualCoffee: number | null | undefined,
  scaleEnabled: boolean,
): ScaleSummary {
  if (!plan || !plan.steps.length) {
    return {
      active: false,
      factor: null,
      origTotalG: 0,
      effectiveTotalG: 0,
      text: '自由冲煮 · 仅记录重量与流速',
    }
  }

  const origTotalG = planTargetWaterG(plan.steps)
  const effSteps = effectiveSteps(plan, actualCoffee, scaleEnabled)
  const effectiveTotalG = planTargetWaterG(effSteps)
  const factor = scaleFor(plan, actualCoffee, scaleEnabled)

  if (!scaleEnabled) {
    return {
      active: false,
      factor: null,
      origTotalG,
      effectiveTotalG: origTotalG,
      text: plan.coffeeWeight ? `已关换算 · 沿用基准 ${plan.coffeeWeight}g` : '已关换算 · 沿用原目标',
    }
  }
  if (plan.coffeeWeight == null || plan.coffeeWeight <= 0) {
    return {
      active: false,
      factor: null,
      origTotalG,
      effectiveTotalG: origTotalG,
      text: '计划未设基准粉量 · 沿用原目标',
    }
  }
  if (actualCoffee == null || actualCoffee <= 0) {
    return {
      active: false,
      factor: null,
      origTotalG,
      effectiveTotalG: origTotalG,
      text: `设粉量后按 ${plan.coffeeWeight}g 基准自动换算`,
    }
  }
  if (factor != null && Math.abs(factor - 1) > 1e-6) {
    return {
      active: true,
      factor,
      origTotalG,
      effectiveTotalG,
      text: `动态换算 ×${factor.toFixed(2)}（原基准 ${plan.coffeeWeight}g）`,
    }
  }
  return {
    active: false,
    factor: 1,
    origTotalG,
    effectiveTotalG,
    text: `与计划基准 ${plan.coffeeWeight}g 一致`,
  }
}

/** 记录近期使用过的咖啡豆名：去空白、去重并置顶，保留最多 max 条 */
export function pushRecentBean(list: readonly string[], rawBean: string, max = 5): string[] {
  const bean = rawBean.trim()
  if (!bean) return [...list].slice(0, max)
  const next = [bean, ...list.filter((item) => item.trim() && item.trim() !== bean)]
  return next.slice(0, max)
}

/** 返回给 UI 展示的豆名快捷芯片（优先近期使用记录，空时提供经典参考项） */
export function beanPresetOptions(recentBeans: readonly string[], limit = 4): string[] {
  const cleaned = recentBeans.map((b) => b.trim()).filter(Boolean)
  if (cleaned.length >= limit) return cleaned.slice(0, limit)
  const merged = [...cleaned]
  for (const fb of RECENT_BEAN_FALLBACKS) {
    if (merged.length >= limit) break
    if (!merged.includes(fb)) merged.push(fb)
  }
  return merged
}
