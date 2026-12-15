// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import {
  SHORTCUT_STORAGE_KEY,
  createDefaultShortcutBindings,
  parseStoredShortcutBindings,
} from '../core/shortcuts'
import { useShortcutsStore } from './shortcuts'

describe('shortcut store', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('修改立即生效并持久化，重新创建设置后仍可读取', () => {
    const store = useShortcutsStore()
    const binding = { kind: 'chord' as const, mods: ['mod' as const, 'alt' as const], code: 'KeyK' }
    expect(store.assign('goSettings', binding).ok).toBe(true)
    expect(parseStoredShortcutBindings(localStorage.getItem(SHORTCUT_STORAGE_KEY)).goSettings).toEqual(
      binding,
    )

    setActivePinia(createPinia())
    expect(useShortcutsStore().bindings.goSettings).toEqual(binding)
  })

  it('冲突时不覆盖现有配置，清除和恢复默认都能持久化', () => {
    const store = useShortcutsStore()
    const result = store.assign('goSettings', { kind: 'chord', mods: ['alt'], code: 'Digit1' })
    expect(result).toEqual({
      ok: false,
      conflict: 'goWeigh',
      message: '该按键已用于「切换到称量」',
    })
    expect(store.bindings.goSettings).toEqual({ kind: 'chord', mods: ['alt'], code: 'Digit5' })

    store.clear('cycleWeighView')
    expect(store.bindings.cycleWeighView).toBeNull()
    expect(parseStoredShortcutBindings(localStorage.getItem(SHORTCUT_STORAGE_KEY)).cycleWeighView).toBeNull()

    store.resetAll()
    expect(store.bindings).toEqual(createDefaultShortcutBindings())
  })

  it('损坏或重复的本地配置整体回退到默认值', () => {
    localStorage.setItem(SHORTCUT_STORAGE_KEY, '{bad')
    expect(useShortcutsStore().bindings).toEqual(createDefaultShortcutBindings())
  })
})
