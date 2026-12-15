// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import {
  AUTO_STOP_MODE_STORAGE_KEY,
  REMEMBER_LAST_PLAN_STORAGE_KEY,
  type PreferenceStorage,
} from './brewPreferences'
import {
  createDefaultAppSettings,
  mergeAppSettingsPatches,
  readLegacyAppSettings,
} from './appSettings'
import {
  SHORTCUT_STORAGE_KEY,
  serializeShortcutBindings,
  createDefaultShortcutBindings,
} from './shortcuts'

function memoryStorage(initial: Record<string, string> = {}): PreferenceStorage {
  const data = new Map(Object.entries(initial))
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  }
}

describe('应用设置迁移与合并', () => {
  it('把旧浏览器中的三组设置转换为数据库初始快照', () => {
    const shortcuts = createDefaultShortcutBindings()
    shortcuts.goSettings = { kind: 'chord', mods: ['mod', 'alt'], code: 'KeyG' }
    const settings = readLegacyAppSettings(
      memoryStorage({
        [REMEMBER_LAST_PLAN_STORAGE_KEY]: '0',
        [AUTO_STOP_MODE_STORAGE_KEY]: 'scaleRemoved',
        [SHORTCUT_STORAGE_KEY]: serializeShortcutBindings(shortcuts),
        audioEnabled: '1',
        audioBeep: '0',
        audioTts: '1',
        audioLeadS: '5',
        audioVolume: '0.4',
      }),
    )

    expect(settings.brew).toEqual({ rememberLastPlan: false, autoStopMode: 'scaleRemoved' })
    expect(settings.shortcuts.goSettings).toEqual({ kind: 'chord', mods: ['mod', 'alt'], code: 'KeyG' })
    expect(settings.audio).toEqual({
      enabled: true,
      beepEnabled: false,
      ttsEnabled: true,
      leadSeconds: 5,
      volume: 0.4,
    })
  })

  it('无本地设置时使用默认值，非法提醒秒数不会进入数据库', () => {
    expect(readLegacyAppSettings(memoryStorage()).audio.leadSeconds).toBe(3)
    const settings = readLegacyAppSettings(memoryStorage({ audioLeadS: '9', audioVolume: '3' }))
    expect(settings.brew).toEqual(createDefaultAppSettings().brew)
    expect(settings.audio.leadSeconds).toBe(3)
    expect(settings.audio.volume).toBe(1)
  })

  it('合并连续修改时保留不同分组，并以较新的同字段值为准', () => {
    const patch = mergeAppSettingsPatches(
      { brew: { rememberLastPlan: false }, audio: { volume: 0.4 } },
      { audio: { volume: 0.8 }, shortcuts: { goSettings: null } },
    )
    expect(patch).toEqual({
      brew: { rememberLastPlan: false },
      audio: { volume: 0.8 },
      shortcuts: { goSettings: null },
    })
  })
})
