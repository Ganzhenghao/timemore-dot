// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import AboutView from './AboutView.vue'

describe('关于页', () => {
  let pinia: ReturnType<typeof createPinia>

  beforeEach(() => {
    pinia = createPinia()
    setActivePinia(pinia)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('集中展示数据存储、设备与项目说明', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        status: 200,
        json: async () => ({
          ok: true,
          data: {
            type: 'sqlite',
            sqlite: { file: '/tmp/timemore.db' },
            configFile: '/tmp/config/database.json',
            envOverrides: [],
          },
        }),
      } as Response),
    )

    const wrapper = mount(AboutView, {
      global: { plugins: [pinia] },
    })
    await flushPromises()

    expect(wrapper.text()).toContain('数据存储')
    expect(wrapper.text()).toContain('设备')
    expect(wrapper.text()).toContain('项目说明')
    expect(wrapper.text()).toContain('/tmp/timemore.db')
  })
})
