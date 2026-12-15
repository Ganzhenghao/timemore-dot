// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { BrewRecordDetail, BrewRecordRow } from '../api/client'
import { usePlansStore } from '../stores/plans'

const mocks = vi.hoisted(() => ({
  recordPageQuery: vi.fn(),
  recordGetById: vi.fn(),
  recordUpdate: vi.fn(),
  recordDelete: vi.fn(),
}))

vi.mock('../api/client', () => ({ api: mocks }))

// jsdom 没有 ResizeObserver，BrewChart 挂载时需要
class ResizeObserverStub {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}
globalThis.ResizeObserver = ResizeObserverStub as unknown as typeof ResizeObserver

const { default: HistoryView } = await import('./HistoryView.vue')

function row(id: number): BrewRecordRow {
  return {
    id,
    mode: 'pour',
    planId: 1,
    planName: '经典三段式',
    startedAt: 1_796_000_000_000 + id * 1000,
    endedAt: null,
    durationMs: 120_000,
    coffeeWeight: 16,
    waterTotal: 250,
    peakFlow: 20,
    avgFlow: 2,
    deviceName: null,
    rating: null,
    notes: null,
    beanName: null,
    grindSetting: null,
    waterTemp: null,
    dripper: null,
  }
}

function detail(id: number): BrewRecordDetail {
  return { ...row(id), samples: null, planSnapshot: null }
}

function page(total: number, list: BrewRecordRow[], pageNo = 1, size = 10) {
  return { total, page: pageNo, size, list }
}

const lastQuery = () => mocks.recordPageQuery.mock.calls.at(-1)?.[0] as { page: number; size: number }

describe('HistoryView（分页状态与边界）', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    localStorage.clear()
    vi.clearAllMocks()
    mocks.recordPageQuery.mockResolvedValue(page(25, Array.from({ length: 10 }, (_, i) => row(i + 1))))
    mocks.recordGetById.mockImplementation(async (id: number) => detail(id))
    mocks.recordUpdate.mockResolvedValue({})
  })

  it('按默认每页 10 条加载，翻页请求对应页码', async () => {
    const wrapper = mount(HistoryView)
    await flushPromises()
    expect(lastQuery()).toMatchObject({ page: 1, size: 10 })

    await wrapper.get('[aria-label="下一页"]').trigger('click')
    expect(lastQuery()).toMatchObject({ page: 2, size: 10 })
    wrapper.unmount()
  })

  it('切换每页条数回到第 1 页并写入 localStorage', async () => {
    const wrapper = mount(HistoryView)
    await flushPromises()
    await wrapper.get('[aria-label="下一页"]').trigger('click')
    expect(lastQuery()).toMatchObject({ page: 2 })

    await wrapper.get('select[aria-label="每页条数"]').setValue('20')
    expect(lastQuery()).toMatchObject({ page: 1, size: 20 })
    expect(localStorage.getItem('history:pageSize')).toBe('20')
    wrapper.unmount()
  })

  it('读取已持久化的每页条数', async () => {
    localStorage.setItem('history:pageSize', '50')
    const wrapper = mount(HistoryView)
    await flushPromises()
    expect(lastQuery()).toMatchObject({ page: 1, size: 50 })
    wrapper.unmount()
  })

  it('筛选条件只在点击查询后生效', async () => {
    const plans = usePlansStore()
    plans.list = [
      {
        id: 1,
        name: '经典三段式',
        coffeeWeight: 15,
        ratio: 16,
        steps: [],
        createdAt: 1,
        updatedAt: 1,
      },
    ]
    const wrapper = mount(HistoryView)
    await flushPromises()
    const initialCalls = mocks.recordPageQuery.mock.calls.length

    await wrapper.get('select[aria-label="按计划筛选"]').setValue('1')
    await wrapper.get('input[aria-label="按豆名搜索"]').setValue('耶加雪菲')
    await wrapper.get('input[aria-label="开始日期"]').setValue('2026-12-01')
    await wrapper.get('input[aria-label="结束日期"]').setValue('2026-12-15')
    await flushPromises()
    expect(mocks.recordPageQuery).toHaveBeenCalledTimes(initialCalls)

    await wrapper.get('form[role="search"]').trigger('submit')
    await flushPromises()
    expect(lastQuery()).toMatchObject({
      page: 1,
      planId: 1,
      beanName: '耶加雪菲',
      startDate: new Date('2026-12-01T00:00:00').getTime(),
      endDate: new Date('2026-12-15T23:59:59.999').getTime(),
    })
    wrapper.unmount()
  })

  it('右栏空态区分「未选择记录」与「还没有冲煮记录」', async () => {
    mocks.recordPageQuery.mockResolvedValue(page(0, []))
    const wrapper = mount(HistoryView)
    await flushPromises()
    expect(wrapper.get('.detail-empty-title').text()).toBe('还没有冲煮记录')

    // 筛选后无结果时仍提示「未选择」，避免误导为库里没有数据
    mocks.recordPageQuery.mockResolvedValue(page(0, []))
    await wrapper.get('input[aria-label="开始日期"]').setValue('2026-12-01')
    await wrapper.get('form[role="search"]').trigger('submit')
    await flushPromises()
    expect(wrapper.get('.detail-empty-title').text()).toBe('未选择记录')
    wrapper.unmount()
  })

  it('总条数收窄导致页码越界时回退到最后一页重查', async () => {
    const wrapper = mount(HistoryView)
    await flushPromises()
    await wrapper.get('[aria-label="下一页"]').trigger('click')
    await wrapper.get('[aria-label="下一页"]').trigger('click')
    expect(lastQuery()).toMatchObject({ page: 3 })

    // 保存后重新加载：此时总条数收窄为 12 条（2 页），第 3 页已越界
    mocks.recordPageQuery.mockResolvedValue(page(12, [row(1), row(2)], 3))
    await wrapper.get('.table tbody tr .row-select').trigger('click')
    await flushPromises()
    await wrapper.get('.detail-notes .btn.primary').trigger('click')
    await flushPromises()

    expect(mocks.recordPageQuery).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 }))
    expect(wrapper.get('.pager-info').text().replace(/\s+/g, ' ')).toContain('第 2 / 2 页')
    wrapper.unmount()
  })

  it('过期响应不覆盖最新结果', async () => {
    let resolveFirst: (v: unknown) => void = () => {}
    mocks.recordPageQuery.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveFirst = resolve
      }),
    )
    const wrapper = mount(HistoryView)
    await flushPromises()

    // 第一次请求还挂着时提交新开始日期，第二次请求先返回
    mocks.recordPageQuery.mockResolvedValueOnce(page(1, [row(99)]))
    await wrapper.get('input[aria-label="开始日期"]').setValue('2026-12-01')
    await wrapper.get('form[role="search"]').trigger('submit')
    await flushPromises()
    expect(wrapper.findAll('.table tbody tr')).toHaveLength(1)

    // 第一次的旧响应晚到，不应覆盖新结果
    resolveFirst(page(25, Array.from({ length: 10 }, (_, i) => row(i + 1))))
    await flushPromises()
    expect(wrapper.findAll('.table tbody tr')).toHaveLength(1)
    wrapper.unmount()
  })
})
