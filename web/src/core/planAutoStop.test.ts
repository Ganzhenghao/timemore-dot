import { describe, expect, it } from 'vitest'
import {
  ScaleRemovalDetector,
  SCALE_REMOVAL_HOLD_MS,
  type ScaleRemovalSample,
} from './planAutoStop'

const eligible: ScaleRemovalSample = {
  nowMs: 0,
  running: true,
  planBound: true,
  weightG: 10,
  peakWeightG: 6,
  weightAvailable: true,
}

describe('取下器具检测', () => {
  it('计划执行中重量曾大于 5g 且降到 0g 或以下，持续确认后只触发一次', () => {
    const detector = new ScaleRemovalDetector()
    expect(detector.sample({ ...eligible, nowMs: 0 })).toBe(false)
    expect(detector.sample({ ...eligible, nowMs: 1_000, weightG: 0 })).toBe(false)
    expect(detector.sample({ ...eligible, nowMs: 1_000 + SCALE_REMOVAL_HOLD_MS - 1, weightG: -0.1 })).toBe(false)
    expect(detector.sample({ ...eligible, nowMs: 1_000 + SCALE_REMOVAL_HOLD_MS, weightG: 0 })).toBe(true)
    expect(detector.sample({ ...eligible, nowMs: 2_000, weightG: 0 })).toBe(false)
  })

  it('未绑定计划、重量未超过 5g 或暂停时不会触发', () => {
    const detector = new ScaleRemovalDetector()
    expect(detector.sample({ ...eligible, nowMs: 0, planBound: false, weightG: 0 })).toBe(false)
    expect(detector.sample({ ...eligible, nowMs: 1_000, peakWeightG: 5, weightG: 0 })).toBe(false)
    expect(detector.sample({ ...eligible, nowMs: 2_000, running: false, weightG: 0 })).toBe(false)
  })

  it('短暂起伏或重量读数暂不可用时重新计时', () => {
    const detector = new ScaleRemovalDetector()
    expect(detector.sample({ ...eligible, nowMs: 0, weightG: 0 })).toBe(false)
    expect(detector.sample({ ...eligible, nowMs: 300, weightG: 0.1 })).toBe(false)
    expect(detector.sample({ ...eligible, nowMs: 400, weightG: 0 })).toBe(false)
    expect(detector.sample({ ...eligible, nowMs: 500, weightG: 0, weightAvailable: false })).toBe(false)
    expect(detector.sample({ ...eligible, nowMs: 600, weightG: 0 })).toBe(false)
    expect(detector.sample({ ...eligible, nowMs: 1_100, weightG: 0 })).toBe(true)
  })

  it('取消保持时间后需要重新累计，完整重置后可再次触发', () => {
    const detector = new ScaleRemovalDetector()
    detector.sample({ ...eligible, nowMs: 0, weightG: 0 })
    detector.cancelHold()
    expect(detector.sample({ ...eligible, nowMs: 600, weightG: 0 })).toBe(false)
    expect(detector.sample({ ...eligible, nowMs: 1_100, weightG: 0 })).toBe(true)

    detector.reset()
    expect(detector.sample({ ...eligible, nowMs: 2_000, weightG: 0 })).toBe(false)
    expect(detector.sample({ ...eligible, nowMs: 2_500, weightG: 0 })).toBe(true)
  })
})
