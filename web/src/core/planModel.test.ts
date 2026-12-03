import { describe, expect, it } from 'vitest'
import {
  PLAN_TEMPLATES,
  defaultPlan,
  effectiveSteps,
  exportPlanJson,
  formatClock,
  idealFlowGps,
  parseImportedPlans,
  planDurationS,
  scaleFor,
  scaledSteps,
  stepAt,
  stepGaps,
  stepIncG,
  stepLevelG,
  targetAt,
  targetCurve,
  validateSteps,
  weightAt,
  type PlanStep,
} from './planModel'

describe('validateSteps', () => {
  it('合法计划通过', () => {
    expect(validateSteps(defaultPlan().steps)).toBeNull()
  })
  it('空步骤报错', () => {
    expect(validateSteps([])).toContain('至少')
  })
  it('区间重叠报错', () => {
    const steps: PlanStep[] = [
      { type: 'pour', startS: 0, endS: 10, targetG: 45 },
      { type: 'pause', startS: 5, endS: 20 },
    ]
    expect(validateSteps(steps)).toContain('重叠')
  })
  it('注水目标不递增报错', () => {
    const steps: PlanStep[] = [
      { type: 'pour', startS: 0, endS: 10, targetG: 45 },
      { type: 'pour', startS: 10, endS: 20, targetG: 40 },
    ]
    expect(validateSteps(steps)).toContain('递增')
  })
  it('时间无效报错', () => {
    expect(validateSteps([{ type: 'pause', startS: 10, endS: 5 }])).toContain('无效')
    expect(validateSteps([{ type: 'pause', startS: -1, endS: 5 }])).toContain('无效')
  })
})

describe('targetCurve / targetAt', () => {
  const steps = defaultPlan().steps
  it('目标曲线节点正确', () => {
    const pts = targetCurve(steps)
    expect(pts[0]).toEqual({ tS: 0, wG: 0 })
    // 第一段注水 0-10s 至 45g
    expect(pts).toContainEqual({ tS: 10, wG: 45 })
    // 闷蒸 10-30s 保持 45
    expect(pts).toContainEqual({ tS: 30, wG: 45 })
    // 第二段 30-45s 至 120
    expect(pts).toContainEqual({ tS: 45, wG: 120 })
    // 第三段 55-70s 至 240
    expect(pts).toContainEqual({ tS: 70, wG: 240 })
  })
  it('注水中线性插值', () => {
    expect(targetAt(steps, 5)).toBeCloseTo(22.5, 5)
    // 第三段 55-70s 从 120 至 240：t=67.5 → 120 + 12.5/15*120 = 220
    expect(targetAt(steps, 67.5)).toBeCloseTo(220, 5)
  })
  it('停顿中保持水平', () => {
    expect(targetAt(steps, 20)).toBe(45)
    expect(targetAt(steps, 50)).toBe(120)
  })
  it('步骤间隙与结束', () => {
    // 70-105s 为间隙，保持 240
    expect(targetAt(steps, 80)).toBe(240)
    expect(targetAt(steps, 999)).toBe(240)
    expect(targetAt(steps, -1)).toBe(0)
  })
})

describe('stepAt', () => {
  const steps = defaultPlan().steps
  it('定位当前与下一步', () => {
    const r = stepAt(steps, 5)
    expect(r.current?.type).toBe('pour')
    expect(r.current?.targetG).toBe(45)
    expect(r.next?.label).toBe('闷蒸')
    expect(r.done).toBe(false)
  })
  it('步骤间隙', () => {
    const r = stepAt(steps, 80)
    expect(r.current).toBeNull()
    expect(r.next?.label).toBe('结束萃取')
  })
  it('结束', () => {
    const r = stepAt(steps, 140)
    expect(r.done).toBe(true)
    expect(r.next).toBeNull()
  })
})

describe('视图助手 stepIncG / idealFlowGps / stepGaps / weightAt', () => {
  const steps = defaultPlan().steps

  it('stepIncG：首段为目标本身，后续段为与上一注水目标之差', () => {
    expect(stepIncG(steps, steps[0])).toBe(45) // 45 - 0
    expect(stepIncG(steps, steps[2])).toBe(75) // 120 - 45
    expect(stepIncG(steps, steps[4])).toBe(120) // 240 - 120
    expect(stepIncG(steps, steps[1])).toBe(0) // 停顿为 0
  })

  it('stepIncG：未知步骤返回 0', () => {
    expect(stepIncG(steps, { type: 'pour', startS: 999, endS: 1000, targetG: 500 })).toBe(0)
  })

  it('idealFlowGps：段注水量 / 段时长', () => {
    expect(idealFlowGps(steps, steps[0])).toBeCloseTo(4.5, 10) // 45g / 10s
    expect(idealFlowGps(steps, steps[4])).toBeCloseTo(8, 10) // 120g / 15s
    expect(idealFlowGps(steps, steps[1])).toBe(0)
  })

  it('stepGaps：默认计划只有 70-105s 自然下滤间隙', () => {
    const gaps = stepGaps(steps)
    expect(gaps).toEqual([{ startS: 70, endS: 105 }])
  })

  it('stepGaps：计划开始前与步骤间的空档都计入', () => {
    const gaps = stepGaps([
      { type: 'pour', startS: 5, endS: 10, targetG: 30 },
      { type: 'pour', startS: 20, endS: 30, targetG: 60 },
    ])
    expect(gaps).toEqual([
      { startS: 0, endS: 5 },
      { startS: 10, endS: 20 },
    ])
  })

  it('stepLevelG：步骤开始时的累计水位（停顿回看上一注水目标）', () => {
    expect(stepLevelG(steps, steps[0])).toBe(0)
    expect(stepLevelG(steps, steps[1])).toBe(45) // 闷蒸维持 45g
    expect(stepLevelG(steps, steps[2])).toBe(45)
    expect(stepLevelG(steps, steps[3])).toBe(120)
    expect(stepLevelG(steps, steps[5])).toBe(240)
    // 未知步骤返回计划最终水位
    expect(stepLevelG(steps, { type: 'pause', startS: 999, endS: 1000 })).toBe(240)
  })

  it('weightAt：命中样本时间点及区间插值边界', () => {
    const samples = [
      { t: 0, w: 0 },
      { t: 1000, w: 10.5 },
      { t: 2000, w: 20.2 },
    ]
    expect(weightAt([], 500)).toBeNull()
    expect(weightAt(samples, -1)).toBeNull()
    expect(weightAt(samples, 0)).toBe(0)
    expect(weightAt(samples, 999)).toBe(0) // 落在首样本后取 floor
    expect(weightAt(samples, 1000)).toBe(10.5)
    expect(weightAt(samples, 1500)).toBe(10.5)
    expect(weightAt(samples, 2000)).toBe(20.2)
    expect(weightAt(samples, 99999)).toBe(20.2) // 超出后取最后一个
  })
})

describe('工具', () => {
  it('计划总时长', () => {
    expect(planDurationS(defaultPlan().steps)).toBe(130)
  })
  it('时钟格式', () => {
    expect(formatClock(75)).toBe('01:15')
    expect(formatClock(0)).toBe('00:00')
  })
})

describe('按实际粉量动态换算', () => {
  const plan = defaultPlan() // 15g → 45 / 120 / 240g

  it('scaleFor：正常计算缩放系数', () => {
    expect(scaleFor(plan, 30, true)).toBe(2)
    expect(scaleFor(plan, 15, true)).toBe(1)
    expect(scaleFor(plan, 7.5, true)).toBe(0.5)
  })

  it('scaleFor：开关关闭或缺少有效粉量基准返回 null', () => {
    expect(scaleFor(plan, 30, false)).toBeNull()
    expect(scaleFor(plan, null, true)).toBeNull()
    expect(scaleFor(plan, 0, true)).toBeNull()
    expect(scaleFor(plan, -5, true)).toBeNull()
    expect(scaleFor({ coffeeWeight: null }, 30, true)).toBeNull()
    expect(scaleFor({ coffeeWeight: 0 }, 30, true)).toBeNull()
    expect(scaleFor(null, 30, true)).toBeNull()
  })

  it('scaledSteps：按 2 倍缩放注水目标，停顿与时间轴不变且不篡改原数组', () => {
    const out = scaledSteps(plan.steps, 2)
    expect(out[0]?.targetG).toBe(90)
    expect(out[1]?.type).toBe('pause')
    expect(out[1]?.targetG).toBeUndefined()
    expect(out[2]?.targetG).toBe(240)
    expect(out[4]?.targetG).toBe(480)
    expect(out[0]?.startS).toBe(0)
    expect(out[0]?.endS).toBe(10)
    expect(plan.steps[0]?.targetG).toBe(45)
  })

  it('scaledSteps：非整数系数保留 1 位小数', () => {
    const out = scaledSteps(plan.steps, 1.23)
    // 45 * 1.23 = 55.35 → 55.4；120 * 1.23 = 147.6；240 * 1.23 = 295.2
    expect(out[0]?.targetG).toBe(55.4)
    expect(out[2]?.targetG).toBe(147.6)
    expect(out[4]?.targetG).toBe(295.2)
  })

  it('effectiveSteps 与 targetCurve / targetAt / stepAt 组合联动', () => {
    const scaled = effectiveSteps(plan, 30, true)
    expect(targetCurve(scaled)).toContainEqual({ tS: 10, wG: 90 })
    expect(targetCurve(scaled)).toContainEqual({ tS: 70, wG: 480 })
    expect(targetAt(scaled, 5)).toBeCloseTo(45, 5)
    expect(targetAt(scaled, 67.5)).toBeCloseTo(440, 5)

    const { current } = stepAt(scaled, 5)
    expect(current?.targetG).toBe(90)
    // 引用与 scaled 数组元素一致，保证 BrewChart 高亮判定成立
    expect(current).toBe(scaled[0])

    // 开关关闭回退原步骤
    const raw = effectiveSteps(plan, 30, false)
    expect(raw).toBe(plan.steps)
    expect(targetAt(raw, 5)).toBeCloseTo(22.5, 5)
  })
})

describe('内置模板与 JSON 导入导出', () => {
  it('所有内置模板均通过步骤校验', () => {
    expect(PLAN_TEMPLATES.length).toBeGreaterThanOrEqual(4)
    for (const tpl of PLAN_TEMPLATES) {
      expect(tpl.name.length).toBeGreaterThan(0)
      expect(validateSteps(tpl.steps)).toBeNull()
    }
  })

  it('exportPlanJson 与 parseImportedPlans 往返一致（单条与数组）', () => {
    const one = exportPlanJson(defaultPlan())
    const r1 = parseImportedPlans(one)
    expect(r1.error).toBeUndefined()
    expect(r1.plans).toHaveLength(1)
    expect(r1.plans[0]?.name).toBe('经典三段式')

    const many = exportPlanJson([...PLAN_TEMPLATES])
    const r2 = parseImportedPlans(many)
    expect(r2.error).toBeUndefined()
    expect(r2.plans).toHaveLength(PLAN_TEMPLATES.length)
  })

  it('parseImportedPlans 拒绝非法 JSON 与无效步骤', () => {
    expect(parseImportedPlans('{bad').error).toBeTruthy()
    expect(parseImportedPlans('[]').error).toBeTruthy()
    expect(parseImportedPlans(JSON.stringify({ name: '', steps: [] })).error).toBeTruthy()
    expect(
      parseImportedPlans(
        JSON.stringify({
          name: '坏计划',
          steps: [{ type: 'pour', startS: 10, endS: 5, targetG: 40 }],
        }),
      ).error,
    ).toBeTruthy()
  })
})
