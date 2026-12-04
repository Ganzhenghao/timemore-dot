// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import HistoryPager from './HistoryPager.vue'

function mountPager(props: Partial<{ page: number; size: number; total: number; loading: boolean }> = {}) {
  return mount(HistoryPager, { props: { page: 1, size: 10, total: 128, ...props } })
}

const pageNumbers = (wrapper: ReturnType<typeof mountPager>) =>
  wrapper.findAll('.pager-pages .pager-btn.num').map((b) => b.text())

describe('HistoryPager（页大小 + 页码窗口 + 跳页）', () => {
  it('按当前页生成页码窗口，首末页必显、其余折叠为省略号', () => {
    expect(pageNumbers(mountPager({ page: 1 }))).toEqual(['1', '2', '13'])
    expect(mountPager({ page: 1 }).findAll('.pager-gap')).toHaveLength(1)

    expect(pageNumbers(mountPager({ page: 7 }))).toEqual(['1', '6', '7', '8', '13'])
    expect(mountPager({ page: 7 }).findAll('.pager-gap')).toHaveLength(2)

    expect(pageNumbers(mountPager({ page: 13 }))).toEqual(['1', '12', '13'])
    expect(pageNumbers(mountPager({ total: 30 }))).toEqual(['1', '2', '3'])
    expect(mountPager({ total: 30 }).findAll('.pager-gap')).toHaveLength(0)
    expect(pageNumbers(mountPager({ total: 0 }))).toEqual(['1'])
  })

  it('展示总数与总页数，并标记当前页', () => {
    const wrapper = mountPager({ page: 2, size: 20, total: 128 })
    expect(wrapper.get('.pager-info').text().replace(/\s+/g, ' ')).toContain('共 128 条 · 第 2 / 7 页')
    expect(wrapper.get('[aria-current="page"]').text()).toBe('2')
  })

  it('点击页码与上下页抛出目标页码，当前页不重复抛出', async () => {
    const wrapper = mountPager({ page: 2 })
    const pageBtn = (text: string) =>
      wrapper.findAll('.pager-pages .pager-btn.num').find((b) => b.text() === text)!

    await pageBtn('3').trigger('click')
    await wrapper.get('[aria-label="上一页"]').trigger('click')
    await wrapper.get('[aria-label="下一页"]').trigger('click')
    await wrapper.get('[aria-current="page"]').trigger('click')

    expect(wrapper.emitted('change')).toEqual([[{ page: 3 }], [{ page: 1 }], [{ page: 3 }]])
  })

  it('切换每页条数抛出 size，重复选择当前值不抛事件', async () => {
    const wrapper = mountPager({ size: 10 })
    await wrapper.get('select').setValue('20')
    await wrapper.get('select').setValue('10')
    expect(wrapper.emitted('change')).toEqual([[{ size: 20 }]])
  })

  it('跳页只接受 1–总页数 的整数，其余就地提示且不抛事件', async () => {
    const wrapper = mountPager({ page: 1 })
    const input = wrapper.get('input')
    const form = wrapper.get('form')

    await input.setValue('7')
    await form.trigger('submit')
    expect(wrapper.emitted('change')).toEqual([[{ page: 7 }]])
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)

    for (const bad of ['', 'abc', '1.5', '0', '99']) {
      await input.setValue(bad)
      await form.trigger('submit')
      expect(wrapper.find('[role="alert"]').text()).toContain('请输入 1–13 之间的整数页码')
    }
    expect(wrapper.emitted('change')).toHaveLength(1)

    // 合法跳页后清除提示
    await input.setValue('3')
    await form.trigger('submit')
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    expect(wrapper.emitted('change')).toHaveLength(2)
  })

  it('首末页与加载中禁用控件', () => {
    const first = mountPager({ page: 1 })
    expect((first.get('[aria-label="上一页"]').element as HTMLButtonElement).disabled).toBe(true)
    expect((first.get('[aria-label="下一页"]').element as HTMLButtonElement).disabled).toBe(false)

    const last = mountPager({ page: 13 })
    expect((last.get('[aria-label="上一页"]').element as HTMLButtonElement).disabled).toBe(false)
    expect((last.get('[aria-label="下一页"]').element as HTMLButtonElement).disabled).toBe(true)

    const loading = mountPager({ page: 2, loading: true })
    for (const btn of loading.findAll('.pager-btn')) {
      expect((btn.element as HTMLButtonElement).disabled).toBe(true)
    }
    expect((loading.get('select').element as HTMLSelectElement).disabled).toBe(true)
    expect((loading.get('input').element as HTMLInputElement).disabled).toBe(true)
  })
})
