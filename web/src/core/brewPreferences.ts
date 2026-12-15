export type AutoStopMode = 'none' | 'planEnd' | 'scaleRemoved'

export interface PreferenceStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

export const REMEMBER_LAST_PLAN_STORAGE_KEY = 'rememberLastPlan'
export const LAST_BREW_PLAN_STORAGE_KEY = 'lastBrewPlanId'
export const AUTO_STOP_MODE_STORAGE_KEY = 'autoStopMode'
export const LEGACY_AUTO_STOP_ON_PLAN_END_STORAGE_KEY = 'autoStopOnPlanEnd'

const AUTO_STOP_MODES: readonly AutoStopMode[] = ['none', 'planEnd', 'scaleRemoved']

function isAutoStopMode(value: string | null): value is AutoStopMode {
  return AUTO_STOP_MODES.includes(value as AutoStopMode)
}

export function loadRememberLastPlan(storage: PreferenceStorage): boolean {
  return storage.getItem(REMEMBER_LAST_PLAN_STORAGE_KEY) !== '0'
}

export function saveRememberLastPlan(storage: PreferenceStorage, enabled: boolean): void {
  storage.setItem(REMEMBER_LAST_PLAN_STORAGE_KEY, enabled ? '1' : '0')
}

export function loadLastBrewPlanId(storage: PreferenceStorage): number | null {
  const raw = storage.getItem(LAST_BREW_PLAN_STORAGE_KEY)
  if (raw == null || !/^\d+$/.test(raw)) return null
  const id = Number(raw)
  return Number.isSafeInteger(id) && id > 0 ? id : null
}

export function saveLastBrewPlanId(storage: PreferenceStorage, planId: number | null): void {
  if (planId == null) {
    storage.removeItem(LAST_BREW_PLAN_STORAGE_KEY)
    return
  }
  storage.setItem(LAST_BREW_PLAN_STORAGE_KEY, String(planId))
}

export function loadAutoStopMode(storage: PreferenceStorage): AutoStopMode {
  const current = storage.getItem(AUTO_STOP_MODE_STORAGE_KEY)
  if (isAutoStopMode(current)) return current
  return storage.getItem(LEGACY_AUTO_STOP_ON_PLAN_END_STORAGE_KEY) === '1' ? 'planEnd' : 'none'
}

export function saveAutoStopMode(storage: PreferenceStorage, mode: AutoStopMode): void {
  storage.setItem(AUTO_STOP_MODE_STORAGE_KEY, mode)
}
