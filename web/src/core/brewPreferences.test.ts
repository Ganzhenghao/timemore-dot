import { describe, expect, it } from 'vitest'
import {
  AUTO_STOP_MODE_STORAGE_KEY,
  LAST_BREW_PLAN_STORAGE_KEY,
  LEGACY_AUTO_STOP_ON_PLAN_END_STORAGE_KEY,
  loadAutoStopMode,
  loadLastBrewPlanId,
  loadRememberLastPlan,
  saveAutoStopMode,
  saveLastBrewPlanId,
  type PreferenceStorage,
} from './brewPreferences'

function memoryStorage(initial: Record<string, string> = {}): PreferenceStorage & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial))
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  }
}

describe('冲煮偏好', () => {
  it('上次计划记忆默认开启，也可关闭', () => {
    expect(loadRememberLastPlan(memoryStorage())).toBe(true)
    expect(loadRememberLastPlan(memoryStorage({ rememberLastPlan: '0' }))).toBe(false)
  })

  it('只接受正整数计划 ID，并支持清除', () => {
    expect(loadLastBrewPlanId(memoryStorage({ [LAST_BREW_PLAN_STORAGE_KEY]: '12' }))).toBe(12)
    expect(loadLastBrewPlanId(memoryStorage({ [LAST_BREW_PLAN_STORAGE_KEY]: '0' }))).toBeNull()
    expect(loadLastBrewPlanId(memoryStorage({ [LAST_BREW_PLAN_STORAGE_KEY]: 'abc' }))).toBeNull()

    const storage = memoryStorage({ [LAST_BREW_PLAN_STORAGE_KEY]: '12' })
    saveLastBrewPlanId(storage, null)
    expect(storage.data.has(LAST_BREW_PLAN_STORAGE_KEY)).toBe(false)
  })

  it('结束停止模式可持久化，并迁移旧版立即停止配置', () => {
    const storage = memoryStorage({ [LEGACY_AUTO_STOP_ON_PLAN_END_STORAGE_KEY]: '1' })
    expect(loadAutoStopMode(storage)).toBe('planEnd')

    saveAutoStopMode(storage, 'scaleRemoved')
    expect(storage.getItem(AUTO_STOP_MODE_STORAGE_KEY)).toBe('scaleRemoved')
    expect(loadAutoStopMode(storage)).toBe('scaleRemoved')
    expect(loadAutoStopMode(memoryStorage())).toBe('none')
  })
})
