import { describe, expect, it } from 'vitest'
import { BrewCueTracker } from './brewAudio'
import type { PlanStep } from './planModel'

const steps: PlanStep[] = [
  { type: 'pour', label: '闷蒸注水', startS: 0, endS: 10, targetG: 45 },
  { type: 'pause', label: '闷蒸', startS: 10, endS: 30 },
  { type: 'pour', label: '第二段注水', startS: 30, endS: 45, targetG: 120 },
]

describe('BrewCueTracker', () => {
  it('触发步骤开始、提前倒数与计划完成，且同事件不重复触发', () => {
    const tracker = new BrewCueTracker()

    // t=0: 触发第一步开始
    const e0 = tracker.evaluate(0.1, steps, 3)
    expect(e0).toHaveLength(1)
    expect(e0[0]?.kind).toBe('step')
    expect(e0[0]?.text).toContain('闷蒸注水')

    // 同一时间窗再次 tick 不重复触发
    expect(tracker.evaluate(0.2, steps, 3)).toHaveLength(0)

    // t=7.2: 距离第 2 步 (10s) 还有 2.8s → 触发 3 秒倒数
    const eCd3 = tracker.evaluate(7.2, steps, 3)
    expect(eCd3.some((e) => e.kind === 'countdown' && e.text.includes('闷蒸'))).toBe(true)

    // t=8.2: 距离 10s 还有 1.8s → 触发 2 秒倒数（无语音文本，仅提示音）
    const eCd2 = tracker.evaluate(8.2, steps, 3)
    expect(eCd2.some((e) => e.kind === 'countdown' && e.text === '')).toBe(true)

    // t=10.0: 触发第 2 步开始
    const eStep2 = tracker.evaluate(10.0, steps, 3)
    expect(eStep2.some((e) => e.kind === 'step' && e.text.includes('闷蒸'))).toBe(true)

    // t=45.0: 触发完成
    const eDone = tracker.evaluate(45.0, steps, 3)
    expect(eDone.some((e) => e.kind === 'done')).toBe(true)
    expect(tracker.evaluate(46.0, steps, 3)).toHaveLength(0)

    // reset 后可再次触发
    tracker.reset()
    expect(tracker.evaluate(0.1, steps, 3)).toHaveLength(1)
  })
})
