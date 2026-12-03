import { describe, expect, it } from 'vitest'
import { defaultPlan } from './planModel'
import {
  beanPresetOptions,
  buildPlanTimeline,
  buildScaleSummary,
  buildScaledPourRows,
  parsePourConfigMode,
  pushRecentBean,
} from './pourConfig'

describe('parsePourConfigMode', () => {
  it('默认回退为 drawer，仅识别 stage', () => {
    expect(parsePourConfigMode(null)).toBe('drawer')
    expect(parsePourConfigMode('unknown')).toBe('drawer')
    expect(parsePourConfigMode('drawer')).toBe('drawer')
    expect(parsePourConfigMode('stage')).toBe('stage')
  })
})

describe('buildPlanTimeline', () => {
  it('补齐步骤间空档并汇总段数、目标与时长', () => {
    const plan = defaultPlan()
    const tl = buildPlanTimeline(plan.steps)
    expect(tl).not.toBeNull()
    expect(tl!.pours).toBe(3)
    expect(tl!.targetG).toBe(240)
    expect(tl!.totalS).toBe(130)
    // 70–105s 之间存在空档，应被补成停顿分段
    expect(tl!.segs.some((s) => s.type === 'pause' && s.startS === 70 && s.endS === 105)).toBe(true)
  })

  it('空步骤返回 null', () => {
    expect(buildPlanTimeline([])).toBeNull()
  })
})

describe('buildScaledPourRows & buildScaleSummary', () => {
  const plan = defaultPlan() // 15g 粉，总目标 240g

  it('开启换算且粉量变化时生成逐段对比与换算摘要', () => {
    const rows = buildScaledPourRows(plan, 18, true)
    expect(rows).toHaveLength(3)
    expect(rows[0]).toMatchObject({ origTargetG: 45, effectiveTargetG: 54, scaled: true })
    expect(rows[2]).toMatchObject({ origTargetG: 240, effectiveTargetG: 288, scaled: true })

    const sum = buildScaleSummary(plan, 18, true)
    expect(sum.active).toBe(true)
    expect(sum.origTotalG).toBe(240)
    expect(sum.effectiveTotalG).toBe(288)
    expect(sum.text).toContain('×1.20')
  })

  it('关闭换算时保持原目标克重', () => {
    const rows = buildScaledPourRows(plan, 18, false)
    expect(rows[2]).toMatchObject({ origTargetG: 240, effectiveTargetG: 240, scaled: false })
    const sum = buildScaleSummary(plan, 18, false)
    expect(sum.active).toBe(false)
    expect(sum.effectiveTotalG).toBe(240)
  })

  it('未选计划时返回自由冲煮提示', () => {
    expect(buildScaledPourRows(null, 15, true)).toEqual([])
    const sum = buildScaleSummary(null, 15, true)
    expect(sum.active).toBe(false)
    expect(sum.text).toContain('自由冲煮')
  })
})

describe('recentBeans 工具', () => {
  it('去重、置顶并限制上限', () => {
    const list = pushRecentBean(['A', 'B', 'C'], 'B', 3)
    expect(list).toEqual(['B', 'A', 'C'])
    expect(pushRecentBean(list, 'D', 3)).toEqual(['D', 'B', 'A'])
    expect(pushRecentBean(list, '   ', 3)).toEqual(['B', 'A', 'C'])
  })

  it('近期豆名不足时用经典参考补齐且不重复', () => {
    const opts = beanPresetOptions(['耶加雪菲 水洗', '自定义瑰夏'], 4)
    expect(opts[0]).toBe('耶加雪菲 水洗')
    expect(opts[1]).toBe('自定义瑰夏')
    expect(opts).toHaveLength(4)
    expect(new Set(opts).size).toBe(4)
  })
})
