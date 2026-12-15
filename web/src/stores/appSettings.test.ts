// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import {
  createDefaultAppSettings,
  type AppSettings,
  type AppSettingsPatch,
} from '../core/appSettings'
import { useAppSettingsStore } from './appSettings'

function view(
  settings: AppSettings,
  initialized = true,
  revision = 1,
): {
  initialized: boolean
  revision: number
  updatedAt: number | null
  settings: AppSettings
} {
  return {
    initialized,
    revision,
    updatedAt: initialized ? 1000 + revision : null,
    settings,
  }
}

function response(data: unknown, status = 200): Promise<Response> {
  return Promise.resolve({
    status,
    json: async () => data,
  } as Response)
}

describe('应用设置 store', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('首次初始化时迁移旧浏览器设置并写入数据库', async () => {
    localStorage.setItem('rememberLastPlan', '0')
    localStorage.setItem('audioVolume', '0.4')
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response({ ok: true, data: view(createDefaultAppSettings(), false, 0) }))
      .mockImplementationOnce(async (url: string, init: RequestInit) => {
        const body = JSON.parse(String(init.body)) as {
          expectedRevision: number
          patch: AppSettings
        }
        expect(url).toBe('/api/appSetting/save')
        expect(body.expectedRevision).toBe(0)
        expect(body.patch.brew.rememberLastPlan).toBe(false)
        expect(body.patch.audio.volume).toBe(0.4)
        return response({ ok: true, data: view(body.patch) })
      })
    vi.stubGlobal('fetch', fetchMock)

    const store = useAppSettingsStore()
    await store.load()

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(store.initialized).toBe(true)
    expect(store.revision).toBe(1)
    expect(store.settings.brew.rememberLastPlan).toBe(false)
    expect(store.settings.audio.volume).toBe(0.4)
    expect(store.saveStatus).toBe('saved')
    expect(localStorage.getItem('rememberLastPlan')).toBe('0')
  })

  it('连续修改会合并提交，保存成功后使用数据库快照', async () => {
    const initial = createDefaultAppSettings()
    const saved = createDefaultAppSettings()
    saved.audio.enabled = true
    saved.audio.volume = 0.8
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response({ ok: true, data: view(initial) }))
      .mockImplementationOnce(async (url: string, init: RequestInit) => {
        const body = JSON.parse(String(init.body)) as {
          expectedRevision: number
          patch: AppSettingsPatch
        }
        expect(url).toBe('/api/appSetting/save')
        expect(body.expectedRevision).toBe(1)
        expect(body.patch).toEqual({ audio: { enabled: true, volume: 0.8 } })
        return response({ ok: true, data: view(saved, true, 2) })
      })
    vi.stubGlobal('fetch', fetchMock)

    const store = useAppSettingsStore()
    await store.load()
    store.setAudio({ enabled: true })
    store.setAudio({ volume: 0.8 })
    await vi.advanceTimersByTimeAsync(300)

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(store.revision).toBe(2)
    expect(store.settings.audio).toEqual(saved.audio)
    expect(store.saveStatus).toBe('saved')
  })

  it('版本冲突时基于服务端新快照重放本次修改', async () => {
    const initial = createDefaultAppSettings()
    const server = createDefaultAppSettings()
    server.brew.rememberLastPlan = false
    const merged = createDefaultAppSettings()
    merged.brew.rememberLastPlan = false
    merged.audio.volume = 0.9
    let postCount = 0
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response({ ok: true, data: view(initial) }))
      .mockImplementation(async (_url: string, init: RequestInit) => {
        const body = JSON.parse(String(init.body)) as {
          expectedRevision: number
          patch: AppSettingsPatch
        }
        postCount += 1
        if (postCount === 1) {
          expect(body.expectedRevision).toBe(1)
          return response(
            { ok: false, error: '版本冲突', data: view(server, true, 2) },
            409,
          )
        }
        expect(body.expectedRevision).toBe(2)
        expect(body.patch).toEqual({ audio: { volume: 0.9 } })
        return response({ ok: true, data: view(merged, true, 3) })
      })
    vi.stubGlobal('fetch', fetchMock)

    const store = useAppSettingsStore()
    await store.load()
    store.setAudio({ volume: 0.9 })
    await vi.advanceTimersByTimeAsync(300)

    expect(postCount).toBe(2)
    expect(store.revision).toBe(3)
    expect(store.settings.brew.rememberLastPlan).toBe(false)
    expect(store.settings.audio.volume).toBe(0.9)
  })

  it('保存失败时保留界面值并允许重试', async () => {
    const initial = createDefaultAppSettings()
    const saved = createDefaultAppSettings()
    saved.brew.rememberLastPlan = false
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response({ ok: true, data: view(initial) }))
      .mockResolvedValueOnce(response({ ok: false, error: '数据库暂不可用' }, 500))
      .mockResolvedValueOnce(response({ ok: true, data: view(saved, true, 2) }))
    vi.stubGlobal('fetch', fetchMock)

    const store = useAppSettingsStore()
    await store.load()
    store.setBrew({ rememberLastPlan: false })
    await vi.advanceTimersByTimeAsync(300)

    expect(store.saveStatus).toBe('error')
    expect(store.saveError).toContain('数据库暂不可用')
    expect(store.settings.brew.rememberLastPlan).toBe(false)

    await store.retry()
    expect(store.saveStatus).toBe('saved')
    expect(store.revision).toBe(2)
    expect(store.settings.brew.rememberLastPlan).toBe(false)
  })
})
