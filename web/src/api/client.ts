/**
 * 后端 API 客户端：统一 { ok, data, error } 响应处理。
 */
import type { PlanSnapshot } from '../core/planModel'
import type { AppSettings, AppSettingsPatch } from '../core/appSettings'

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly data?: unknown,
  ) {
    super(message)
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const resp = await fetch(url, {
    headers: init?.body ? { 'content-type': 'application/json' } : undefined,
    ...init,
  })
  let body: { ok?: boolean; data?: T; error?: string }
  try {
    body = await resp.json()
  } catch {
    throw new ApiError(`HTTP ${resp.status}`, resp.status)
  }
  if (!body.ok) throw new ApiError(body.error ?? `HTTP ${resp.status}`, resp.status, body.data)
  return body.data as T
}

const post = <T>(url: string, data?: unknown) =>
  request<T>(url, { method: 'POST', body: data === undefined ? undefined : JSON.stringify(data) })

export interface DbConfigView {
  type: 'sqlite' | 'mysql'
  sqlite: { file: string }
  mysql?: { host: string; port: number; user: string; database: string }
  configFile: string
  envOverrides: string[]
}

export interface AppSettingsView {
  initialized: boolean
  revision: number
  updatedAt: number | null
  settings: AppSettings
}

export interface BrewRecordRow {
  id: number
  mode: string
  planId: number | null
  /** 保存时刻的计划名快照；旧记录为 null 时回退实时查询 */
  planName: string | null
  startedAt: number
  endedAt: number | null
  durationMs: number | null
  coffeeWeight: number | null
  waterTotal: number | null
  peakFlow: number | null
  avgFlow: number | null
  deviceName: string | null
  rating: number | null
  notes: string | null
  beanName: string | null
  grindSetting: string | null
  waterTemp: number | null
  dripper: string | null
}

export interface BrewRecordDetail extends BrewRecordRow {
  samples: { t: number[]; w: number[]; f: number[] } | null
  samplesInvalid?: boolean
  planSnapshot: PlanSnapshot | null
}

export interface BrewPlanRow {
  id: number
  name: string
  coffeeWeight: number | null
  ratio: number | null
  steps: { type: 'pour' | 'pause'; label?: string; startS: number; endS: number; targetG?: number }[]
  createdAt: number
  updatedAt: number
}

export interface BrewStats {
  total: number
  averageDurationMs: number | null
  averageRatio: number | null
  averageWaterTotal: number | null
  averagePeakFlow: number | null
  averageRating: number | null
  daily: { date: string; count: number; averageRating: number | null }[]
  byBean: { name: string; count: number; averageDurationMs: number | null; averageRating: number | null }[]
  byPlan: { name: string; count: number; averageDurationMs: number | null; averageRating: number | null }[]
}

export const api = {
  health: () => request<{ db: string }>('/api/health'),
  databaseCurrent: () => request<DbConfigView>('/api/database/current'),
  appSettingsCurrent: () => request<AppSettingsView>('/api/appSetting/getCurrent'),
  appSettingsSave: (expectedRevision: number, patch: AppSettingsPatch) =>
    post<AppSettingsView>('/api/appSetting/save', { expectedRevision, patch }),

  planList: () => request<BrewPlanRow[]>('/api/brewPlan/list'),
  planSave: (plan: unknown) => post<{ id: number }>('/api/brewPlan/save', plan),
  planDelete: (id: number) => post<Record<string, never>>(`/api/brewPlan/delete/${id}`),

  recordPageQuery: (params: {
    page?: number
    size?: number
    mode?: string
    planId?: number
    startDate?: number
    endDate?: number
    beanName?: string
  }) => {
    const q = new URLSearchParams()
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== '') q.set(k, String(v))
    }
    return request<{ total: number; page: number; size: number; list: BrewRecordRow[] }>(
      `/api/brewRecord/pageQuery?${q}`,
    )
  },
  recordStats: (params: { planId?: number; startDate?: number; endDate?: number; beanName?: string }) => {
    const q = new URLSearchParams()
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== '') q.set(key, String(value))
    }
    return request<BrewStats>(`/api/brewRecord/stats?${q}`)
  },
  recordGetById: (id: number) => request<BrewRecordDetail>(`/api/brewRecord/getById/${id}`),
  recordSave: (rec: unknown) => post<{ id: number }>('/api/brewRecord/save', rec),
  recordUpdate: (
    id: number,
    patch: {
      rating?: number | null
      notes?: string
      beanName?: string | null
      grindSetting?: string | null
      waterTemp?: number | null
      dripper?: string | null
    },
  ) => post<Record<string, never>>(`/api/brewRecord/update/${id}`, patch),
  recordDelete: (id: number) => post<Record<string, never>>(`/api/brewRecord/delete/${id}`),
}
