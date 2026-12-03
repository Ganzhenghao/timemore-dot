// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { reactive } from 'vue'
import { defaultPlan } from '../core/planModel'
import type { BrewPlanRow } from '../api/client'
import PourRecipeCard from './PourRecipeCard.vue'
import PourConfigForm from './PourConfigForm.vue'
import PourConfigDrawer from './PourConfigDrawer.vue'

const base = defaultPlan()
const samplePlan: BrewPlanRow = {
  ...base,
  id: 1,
  coffeeWeight: base.coffeeWeight ?? null,
  ratio: base.ratio ?? null,
  createdAt: 1,
  updatedAt: 1,
}

describe('PourRecipeCard（方案 A/B 切换与摘要展示）', () => {
  it('支持在抽屉与工作台模式间切换，并展示换算摘要与参数芯片', async () => {
    const wrapper = mount(PourRecipeCard, {
      props: {
        configMode: 'drawer',
        plan: samplePlan,
        steps: samplePlan.steps,
        coffeeWeight: 18,
        scaleTarget: true,
        brewMeta: { beanName: '耶加雪菲', grindSetting: 'C40 24格', waterTemp: 92, dripper: 'V60' },
        canEdit: true,
        progressActive: false,
        elapsedS: 0,
        liveWeightG: 16.5,
      },
    })

    expect(wrapper.text()).toContain('经典三段式')
    expect(wrapper.text()).toContain('耶加雪菲')
    expect(wrapper.text()).toContain('92°C')
    expect(wrapper.text()).toContain('称取 16.5g')

    // 点击「配置」按钮触发 openConfig
    await wrapper.get('.rs-action-btn').trigger('click')
    expect(wrapper.emitted('openConfig')).toHaveLength(1)

    // 切换到「工作台」模式
    const tabs = wrapper.findAll('[role="tab"]')
    await tabs[1]!.trigger('click')
    expect(wrapper.emitted('update:configMode')?.[0]).toEqual(['stage'])
  })

  it('冲煮进行中锁定配置操作并隐藏称取按钮', () => {
    const wrapper = mount(PourRecipeCard, {
      props: {
        configMode: 'drawer',
        plan: samplePlan,
        steps: samplePlan.steps,
        coffeeWeight: 15,
        scaleTarget: true,
        brewMeta: { beanName: '', grindSetting: '', waterTemp: null, dripper: '' },
        canEdit: false,
        progressActive: true,
        elapsedS: 35,
        liveWeightG: 80,
      },
    })

    expect((wrapper.get('.rs-action-btn').element as HTMLButtonElement).disabled).toBe(true)
    expect(wrapper.text()).toContain('已锁定')
    expect(wrapper.find('.rs-weigh-btn').exists()).toBe(false)
  })
})

describe('PourConfigForm & PourConfigDrawer', () => {
  it('选择计划、预设粉量、步进水温与滤杯芯片正确联动', async () => {
    const meta = reactive({ beanName: '', grindSetting: '', waterTemp: null as number | null, dripper: '' })
    const wrapper = mount(PourConfigForm, {
      props: {
        layout: 'stage',
        plans: [samplePlan],
        selectedPlanId: 1,
        coffeeWeight: 18,
        scaleTarget: true,
        brewMeta: meta,
        recentBeans: [],
        liveWeightG: 0,
      },
    })

    // 动态换算对比明细表展示 18g 换算后的 288g
    expect(wrapper.text()).toContain('288g')
    expect(wrapper.text()).toContain('240g')

    // 点击自由冲煮
    await wrapper.get('.free-card').trigger('click')
    expect(wrapper.emitted('update:selectedPlanId')?.[0]).toEqual([null])

    // 点击 20g 预设粉量
    const preset20 = wrapper.findAll('.preset-btn').find((b) => b.text() === '20g')!
    await preset20.trigger('click')
    expect(wrapper.emitted('updateCoffee')?.[0]).toEqual([20])

    // 水温空值点击 + 从 92°C 步进到 93°C
    await wrapper.get('button[aria-label="升高水温"]').trigger('click')
    expect(meta.waterTemp).toBe(93)

    // 点击 V60 滤杯芯片
    const v60 = wrapper.findAll('.chip-btn').find((b) => b.text() === 'V60')!
    await v60.trigger('click')
    expect(meta.dripper).toBe('V60')
  })

  it('抽屉打开时点击完成按钮或按 Escape 触发关闭', async () => {
    const wrapper = mount(PourConfigDrawer, {
      props: { open: true },
      slots: { default: '<p>drawer body</p>' },
    })

    expect(wrapper.text()).toContain('drawer body')
    await wrapper.get('.drawer-done').trigger('click')
    expect(wrapper.emitted('close')).toHaveLength(1)

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(wrapper.emitted('close')).toHaveLength(2)
    wrapper.unmount()
  })
})
