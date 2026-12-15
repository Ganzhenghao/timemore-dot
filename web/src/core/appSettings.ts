import {
  AUTO_STOP_MODE_STORAGE_KEY,
  LEGACY_AUTO_STOP_ON_PLAN_END_STORAGE_KEY,
  REMEMBER_LAST_PLAN_STORAGE_KEY,
  loadAutoStopMode,
  loadRememberLastPlan,
  type AutoStopMode,
  type PreferenceStorage,
} from './brewPreferences'
import {
  SHORTCUT_STORAGE_KEY,
  cloneShortcutMap,
  createDefaultShortcutBindings,
  parseStoredShortcutBindings,
  type ShortcutMap,
} from './shortcuts'

export const APP_SETTINGS_SAVE_DELAY_MS = 300

export interface BrewSettings {
  rememberLastPlan: boolean
  autoStopMode: AutoStopMode
}

export interface AudioSettings {
  enabled: boolean
  beepEnabled: boolean
  ttsEnabled: boolean
  leadSeconds: number
  volume: number
}

export interface AppSettings {
  brew: BrewSettings
  shortcuts: ShortcutMap
  audio: AudioSettings
}

export interface AppSettingsPatch {
  brew?: Partial<BrewSettings>
  shortcuts?: Partial<ShortcutMap>
  audio?: Partial<AudioSettings>
}

export function createDefaultAppSettings(): AppSettings {
  return {
    brew: {
      rememberLastPlan: true,
      autoStopMode: 'none',
    },
    shortcuts: createDefaultShortcutBindings(),
    audio: {
      enabled: false,
      beepEnabled: true,
      ttsEnabled: true,
      leadSeconds: 3,
      volume: 0.7,
    },
  }
}

export function cloneAppSettings(settings: AppSettings): AppSettings {
  return {
    brew: { ...settings.brew },
    shortcuts: cloneShortcutMap(settings.shortcuts),
    audio: { ...settings.audio },
  }
}

export function replaceAppSettings(target: AppSettings, source: AppSettings): void {
  target.brew = { ...source.brew }
  target.shortcuts = cloneShortcutMap(source.shortcuts)
  target.audio = { ...source.audio }
}

export function applyAppSettingsPatch(target: AppSettings, patch: AppSettingsPatch): void {
  if (patch.brew) Object.assign(target.brew, patch.brew)
  if (patch.audio) Object.assign(target.audio, patch.audio)
  if (patch.shortcuts) Object.assign(target.shortcuts, patch.shortcuts)
}

export function mergeAppSettingsPatches(
  first: AppSettingsPatch | null,
  second: AppSettingsPatch | null,
): AppSettingsPatch | null {
  if (!first && !second) return null
  return {
    ...(first?.brew || second?.brew ? { brew: { ...first?.brew, ...second?.brew } } : {}),
    ...(first?.audio || second?.audio ? { audio: { ...first?.audio, ...second?.audio } } : {}),
    ...(first?.shortcuts || second?.shortcuts
      ? { shortcuts: { ...first?.shortcuts, ...second?.shortcuts } }
      : {}),
  }
}

export function readLegacyAppSettings(
  storage: PreferenceStorage | null | undefined = globalThis.localStorage,
): AppSettings {
  const defaults = createDefaultAppSettings()
  if (!storage) return defaults
  return {
    brew: {
      rememberLastPlan: loadRememberLastPlan(storage),
      autoStopMode: loadAutoStopMode(storage),
    },
    shortcuts: parseStoredShortcutBindings(storage.getItem(SHORTCUT_STORAGE_KEY)),
    audio: {
      enabled: readBool(storage, 'audioEnabled', defaults.audio.enabled),
      beepEnabled: readBool(storage, 'audioBeep', defaults.audio.beepEnabled),
      ttsEnabled: readBool(storage, 'audioTts', defaults.audio.ttsEnabled),
      leadSeconds: readLeadSeconds(storage, defaults.audio.leadSeconds),
      volume: readVolume(storage, defaults.audio.volume),
    },
  }
}

function readBool(storage: PreferenceStorage, key: string, fallback: boolean): boolean {
  const raw = storage.getItem(key)
  return raw === null ? fallback : raw === '1'
}

function readLeadSeconds(storage: PreferenceStorage, fallback: number): number {
  const stored = storage.getItem('audioLeadS')
  if (stored === null) return fallback
  const raw = Number(stored)
  return raw === 0 || raw === 3 || raw === 5 ? raw : fallback
}

function readVolume(storage: PreferenceStorage, fallback: number): number {
  const raw = storage.getItem('audioVolume')
  if (raw === null) return fallback
  const value = Number(raw)
  if (!Number.isFinite(value)) return fallback
  return Math.round(Math.min(1, Math.max(0.1, value)) * 100) / 100
}

// 保留这些键供迁移和旧版本回退识别；设置入库后新版本不再读取它们。
export const LEGACY_SETTING_KEYS = [
  REMEMBER_LAST_PLAN_STORAGE_KEY,
  AUTO_STOP_MODE_STORAGE_KEY,
  LEGACY_AUTO_STOP_ON_PLAN_END_STORAGE_KEY,
  SHORTCUT_STORAGE_KEY,
  'audioEnabled',
  'audioBeep',
  'audioTts',
  'audioLeadS',
  'audioVolume',
] as const
