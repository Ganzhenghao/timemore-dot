// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import type { BrewPlanRow } from '../api/client'
import {
  AUTO_STOP_MODE_STORAGE_KEY,
  LAST_BREW_PLAN_STORAGE_KEY,
  LEGACY_AUTO_STOP_ON_PLAN_END_STORAGE_KEY,
} from '../core/brewPreferences'
import { useDeviceStore } from './device'
import { usePlansStore } from './plans'
import { useSessionStore } from './session'

function plan(id: number, name: string): BrewPlanRow {
  return {
    id,
    name,
    coffeeWeight: 15,
    ratio: 16,
    steps: [{ type: 'pour', label: '注水', startS: 0, endS: 10, targetG: 100 }],
    createdAt: 1,
    updatedAt: 1,
  }
}

describe('冲煮会话偏好', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.useFakeTimers()
    vi.setSystemTime(100_000)
    setActivePinia(createPinia())
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('开启记忆时恢复上次开冲的计划', async () => {
    localStorage.setItem(LAST_BREW_PLAN_STORAGE_KEY, '2')
    const session = useSessionStore()
    const plans = usePlansStore()
    plans.list = [plan(1, '第一套'), plan(2, '第二套')]
    plans.loaded = true
    await nextTick()

    expect(session.selectedPlanId).toBe(2)
  })

  it('关闭记忆时保持自由冲煮，失效计划会清除记录', async () => {
    localStorage.setItem('rememberLastPlan', '0')
    localStorage.setItem(LAST_BREW_PLAN_STORAGE_KEY, '2')
    const disabled = useSessionStore()
    const plans = usePlansStore()
    plans.list = [plan(1, '第一套'), plan(2, '第二套')]
    plans.loaded = true
    await nextTick()
    expect(disabled.selectedPlanId).toBeNull()

    setActivePinia(createPinia())
    localStorage.removeItem('rememberLastPlan')
    localStorage.setItem(LAST_BREW_PLAN_STORAGE_KEY, '99')
    const stale = useSessionStore()
    const stalePlans = usePlansStore()
    stalePlans.list = [plan(1, '第一套')]
    stalePlans.loaded = true
    await nextTick()
    expect(stale.selectedPlanId).toBeNull()
    expect(localStorage.getItem(LAST_BREW_PLAN_STORAGE_KEY)).toBeNull()
  })

  it('点选不更新记录，只有计划真正进入冲煮才记住', async () => {
    localStorage.setItem('autoStart', '0')
    const session = useSessionStore()
    const plans = usePlansStore()
    const device = useDeviceStore()
    plans.list = [plan(2, '第二套')]
    plans.loaded = true
    device.unitReady = true
    await nextTick()

    session.selectedPlanId = 2
    await nextTick()
    expect(localStorage.getItem(LAST_BREW_PLAN_STORAGE_KEY)).toBeNull()

    session.startWithPlan(2)
    expect(session.session.state).toBe('running')
    expect(localStorage.getItem(LAST_BREW_PLAN_STORAGE_KEY)).toBe('2')
  })

  it('计划结束的两个停止开关互斥，并迁移旧版配置', () => {
    localStorage.setItem(LEGACY_AUTO_STOP_ON_PLAN_END_STORAGE_KEY, '1')
    const session = useSessionStore()

    expect(session.autoStopOnPlanEnd).toBe(true)
    expect(session.autoStopOnScaleRemoved).toBe(false)
    expect(localStorage.getItem(AUTO_STOP_MODE_STORAGE_KEY)).toBe('planEnd')

    session.autoStopOnScaleRemoved = true
    expect(session.autoStopOnPlanEnd).toBe(false)
    expect(session.autoStopOnScaleRemoved).toBe(true)

    session.autoStopOnScaleRemoved = false
    expect(session.autoStopOnPlanEnd).toBe(false)
    expect(session.autoStopOnScaleRemoved).toBe(false)
  })
})
