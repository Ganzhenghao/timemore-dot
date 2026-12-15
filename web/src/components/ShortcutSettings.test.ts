// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import ShortcutSettings from './ShortcutSettings.vue'
import { useShortcutsStore } from '../stores/shortcuts'
import { SHORTCUT_STORAGE_KEY, parseStoredShortcutBindings } from '../core/shortcuts'

function press(element: Element, init: KeyboardEventInit): void {
  element.dispatchEvent(
    new KeyboardEvent('keydown', {
      bubbles: true,
      cancelable: true,
      ...init,
    }),
  )
}

describe('ShortcutSettings', () => {
  let pinia: ReturnType<typeof createPinia>

  beforeEach(() => {
    localStorage.clear()
    pinia = createPinia()
    setActivePinia(pinia)
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-15T12:00:00'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('可在称量操作中录制连续按键并立即持久化', async () => {
    const wrapper = mount(ShortcutSettings, {
      global: { plugins: [pinia] },
    })
    const button = wrapper.get('[data-shortcut-command="tare"]')
    await button.trigger('click')
    press(button.element, { code: 'KeyD' })
    vi.advanceTimersByTime(200)
    press(button.element, { code: 'KeyD' })
    await wrapper.vm.$nextTick()

    expect(useShortcutsStore().bindings.tare).toEqual({ kind: 'double', code: 'KeyD' })
    expect(parseStoredShortcutBindings(localStorage.getItem(SHORTCUT_STORAGE_KEY)).tare).toEqual({
      kind: 'double',
      code: 'KeyD',
    })
    expect(wrapper.text()).toContain('已设为 D × 2')
  })

  it('录制到冲突组合时指出占用项并保持原配置', async () => {
    const wrapper = mount(ShortcutSettings, {
      global: { plugins: [pinia] },
    })
    const button = wrapper.get('[data-shortcut-command="goSettings"]')
    await button.trigger('click')
    press(button.element, { code: 'Digit1', altKey: true })
    await wrapper.vm.$nextTick()

    expect(useShortcutsStore().bindings.goSettings).toEqual({
      kind: 'chord',
      mods: ['alt'],
      code: 'Digit5',
    })
    expect(wrapper.text()).toContain('该按键已用于「切换到称量」')
  })
})
