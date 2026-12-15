// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import SettingsView from './SettingsView.vue'

describe('设置页分类导航', () => {
  let pinia: ReturnType<typeof createPinia>

  beforeEach(() => {
    localStorage.clear()
    pinia = createPinia()
    setActivePinia(pinia)
  })

  it('默认显示冲煮行为，并通过侧栏发出分组切换', async () => {
    const wrapper = mount(SettingsView, {
      props: { section: 'brew' },
      global: { plugins: [pinia] },
    })

    expect(wrapper.findAll('[data-settings-section]')).toHaveLength(3)
    expect(wrapper.find('#brew-title').exists()).toBe(true)
    expect(wrapper.text()).not.toContain('数据存储')

    await wrapper.get('[data-settings-section="audio"]').trigger('click')
    expect(wrapper.emitted('update:section')?.[0]).toEqual(['audio'])
  })

  it('切换到快捷键分组时保留可录制控件', () => {
    const wrapper = mount(SettingsView, {
      props: { section: 'shortcuts' },
      global: { plugins: [pinia] },
    })
    expect(wrapper.find('[data-shortcut-command="openHelp"]').exists()).toBe(true)
  })

  it('音频分组展示音量、提醒和试听控件', () => {
    const wrapper = mount(SettingsView, {
      props: { section: 'audio' },
      global: { plugins: [pinia] },
    })
    expect(wrapper.find('#audio-title').exists()).toBe(true)
    expect(wrapper.find('input[type="range"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('试听提醒')
  })
})
