/**
 * 应用设置唯一数据源：从数据库加载并自动保存三组用户设置。
 * 界面先应用修改再提交，保存失败时保留当前会话值，避免打断冲煮操作。
 */
import { reactive, ref } from 'vue'
import { defineStore } from 'pinia'
import { ApiError, api, type AppSettingsView } from '../api/client'
import {
  APP_SETTINGS_SAVE_DELAY_MS,
  applyAppSettingsPatch,
  cloneAppSettings,
  createDefaultAppSettings,
  mergeAppSettingsPatches,
  readLegacyAppSettings,
  replaceAppSettings,
  type AppSettingsPatch,
  type AudioSettings,
  type BrewSettings,
} from '../core/appSettings'
import {
  cloneShortcutBinding,
  cloneShortcutMap,
  type ShortcutBinding,
  type ShortcutCommand,
  type ShortcutMap,
} from '../core/shortcuts'

export type SettingsSaveStatus = 'idle' | 'loading' | 'saving' | 'saved' | 'error'

export const useAppSettingsStore = defineStore('appSettings', () => {
  const settings = reactive(createDefaultAppSettings())
  const initialized = ref(false)
  const revision = ref(0)
  const updatedAt = ref<number | null>(null)
  const saveStatus = ref<SettingsSaveStatus>('idle')
  const saveError = ref('')

  let loadStarted = false
  let pendingPatch: AppSettingsPatch | null = null
  let saveTimer: ReturnType<typeof setTimeout> | null = null
  let inFlight: Promise<void> | null = null

  async function load(): Promise<void> {
    loadStarted = true
    saveStatus.value = 'loading'
    saveError.value = ''
    try {
      const current = await api.appSettingsCurrent()
      if (current.initialized) {
        adoptView(current)
        saveStatus.value = 'saved'
        return
      }

      // 首次升级时以本地键作为种子，仅由首个完成初始化的页面写入数据库。
      const legacy = readLegacyAppSettings()
      replaceAppSettings(settings, legacy)
      try {
        const saved = await api.appSettingsSave(0, fullSettingsPatch())
        adoptView(saved)
        saveStatus.value = 'saved'
      } catch (e) {
        const conflict = conflictView(e)
        if (!conflict) throw e
        adoptView(conflict)
        saveStatus.value = 'saved'
      }
    } catch (e) {
      saveStatus.value = 'error'
      saveError.value = errorText(e, '读取设置失败')
    }
  }

  function setBrew(patch: Partial<BrewSettings>): void {
    queuePatch({ brew: { ...patch } })
  }

  function setAudio(patch: Partial<AudioSettings>): void {
    queuePatch({ audio: { ...patch } })
  }

  function setShortcut(command: ShortcutCommand, binding: ShortcutBinding | null): void {
    queuePatch({ shortcuts: { [command]: cloneShortcutBinding(binding) } })
  }

  function setShortcuts(bindings: ShortcutMap): void {
    queuePatch({ shortcuts: cloneShortcutMap(bindings) })
  }

  function queuePatch(patch: AppSettingsPatch): void {
    applyAppSettingsPatch(settings, patch)
    if (!loadStarted) return

    pendingPatch = mergeAppSettingsPatches(pendingPatch, patch)
    saveStatus.value = 'saving'
    saveError.value = ''
    if (saveTimer) clearTimeout(saveTimer)
    saveTimer = setTimeout(() => {
      saveTimer = null
      void flush()
    }, APP_SETTINGS_SAVE_DELAY_MS)
  }

  async function retry(): Promise<void> {
    if (inFlight) return inFlight
    if (pendingPatch) {
      saveStatus.value = 'saving'
      saveError.value = ''
      return flush()
    }
    return load()
  }

  function flush(): Promise<void> {
    if (inFlight) return inFlight
    if (saveTimer) {
      clearTimeout(saveTimer)
      saveTimer = null
    }
    inFlight = drainSaves().finally(() => {
      inFlight = null
    })
    return inFlight
  }

  async function drainSaves(): Promise<void> {
    let retriedConflict = false
    while (pendingPatch) {
      const userPatch = pendingPatch
      pendingPatch = null
      const requestPatch = !initialized.value && revision.value === 0
        ? fullSettingsPatch()
        : userPatch
      saveStatus.value = 'saving'

      try {
        const saved = await api.appSettingsSave(revision.value, requestPatch)
        const newer = pendingPatch
        replaceAppSettings(settings, saved.settings)
        if (newer) applyAppSettingsPatch(settings, newer)
        adoptMeta(saved)
      } catch (e) {
        const conflict = conflictView(e)
        if (conflict && !retriedConflict) {
          const newer = pendingPatch
          const rebased = mergeAppSettingsPatches(userPatch, newer)
          replaceAppSettings(settings, conflict.settings)
          if (rebased) applyAppSettingsPatch(settings, rebased)
          adoptMeta(conflict)
          pendingPatch = rebased
          retriedConflict = true
          continue
        }

        pendingPatch = mergeAppSettingsPatches(userPatch, pendingPatch)
        saveStatus.value = 'error'
        saveError.value = errorText(e, '保存设置失败')
        return
      }
    }
    if (saveStatus.value !== 'error') saveStatus.value = 'saved'
  }

  function fullSettingsPatch(): AppSettingsPatch {
    const copy = cloneAppSettings(settings)
    return {
      brew: copy.brew,
      shortcuts: copy.shortcuts,
      audio: copy.audio,
    }
  }

  function adoptView(view: AppSettingsView): void {
    replaceAppSettings(settings, view.settings)
    adoptMeta(view)
  }

  function adoptMeta(view: AppSettingsView): void {
    initialized.value = view.initialized
    revision.value = view.revision
    updatedAt.value = view.updatedAt
  }

  return {
    settings,
    initialized,
    revision,
    updatedAt,
    saveStatus,
    saveError,
    load,
    retry,
    flush,
    setBrew,
    setAudio,
    setShortcut,
    setShortcuts,
  }
})

function conflictView(error: unknown): AppSettingsView | null {
  if (!(error instanceof ApiError) || error.status !== 409 || !isSettingsView(error.data)) return null
  return error.data
}

function isSettingsView(value: unknown): value is AppSettingsView {
  if (!value || typeof value !== 'object') return false
  const view = value as Partial<AppSettingsView>
  return (
    typeof view.initialized === 'boolean' &&
    typeof view.revision === 'number' &&
    (view.updatedAt === null || typeof view.updatedAt === 'number') &&
    !!view.settings &&
    typeof view.settings === 'object'
  )
}

function errorText(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback
}
