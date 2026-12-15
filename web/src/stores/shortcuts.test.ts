// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { createDefaultShortcutBindings } from '../core/shortcuts'
import { useShortcutsStore } from './shortcuts'
import { useAppSettingsStore } from './appSettings'

describe('shortcut store', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('修改立即生效并同步到应用设置', () => {
    const store = useShortcutsStore()
    const appSettings = useAppSettingsStore()
    const binding = { kind: 'chord' as const, mods: ['mod' as const, 'alt' as const], code: 'KeyK' }
    expect(store.assign('goSettings', binding).ok).toBe(true)
    expect(appSettings.settings.shortcuts.goSettings).toEqual(binding)
  })

  it('冲突时不覆盖现有配置，清除和恢复默认都会同步到应用设置', () => {
    const store = useShortcutsStore()
    const appSettings = useAppSettingsStore()
    const result = store.assign('goSettings', { kind: 'chord', mods: ['alt'], code: 'Digit1' })
    expect(result).toEqual({
      ok: false,
      conflict: 'goWeigh',
      message: '该按键已用于「切换到称量」',
    })
    expect(store.bindings.goSettings).toEqual({ kind: 'chord', mods: ['alt'], code: 'Digit5' })

    store.clear('cycleWeighView')
    expect(store.bindings.cycleWeighView).toBeNull()
    expect(appSettings.settings.shortcuts.cycleWeighView).toBeNull()

    store.resetAll()
    expect(store.bindings).toEqual(createDefaultShortcutBindings())
  })

  it('没有数据库设置时使用默认快捷键', () => {
    expect(useShortcutsStore().bindings).toEqual(createDefaultShortcutBindings())
  })
})
