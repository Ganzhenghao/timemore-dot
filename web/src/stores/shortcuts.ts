import { computed } from 'vue'
import { defineStore } from 'pinia'
import {
  SHORTCUT_DEFINITIONS,
  cloneShortcutBinding,
  cloneShortcutMap,
  createDefaultShortcutBindings,
  findShortcutConflict,
  validateShortcutBinding,
  type ShortcutBinding,
  type ShortcutCommand,
  type ShortcutMap,
} from '../core/shortcuts'
import { useAppSettingsStore } from './appSettings'

export type ShortcutAssignmentResult =
  | { ok: true }
  | { ok: false; message: string; conflict?: ShortcutCommand }

export const useShortcutsStore = defineStore('shortcuts', () => {
  const appSettings = useAppSettingsStore()
  const bindings = computed<ShortcutMap>(() => appSettings.settings.shortcuts)
  const defaults = createDefaultShortcutBindings()

  function assign(command: ShortcutCommand, binding: ShortcutBinding): ShortcutAssignmentResult {
    const normalized = cloneShortcutBinding(binding)!
    const validation = validateShortcutBinding(command, normalized)
    if (!validation.ok) {
      return { ok: false, message: validation.message ?? '该快捷键不可用' }
    }
    const conflict = findShortcutConflict(bindings.value, command, normalized)
    if (conflict) {
      const label = SHORTCUT_DEFINITIONS.find((item) => item.command === conflict)?.label ?? conflict
      return { ok: false, conflict, message: `该按键已用于「${label}」` }
    }
    appSettings.setShortcut(command, normalized)
    return { ok: true }
  }

  function clear(command: ShortcutCommand): void {
    appSettings.setShortcut(command, null)
  }

  function reset(command: ShortcutCommand): ShortcutAssignmentResult {
    const binding = cloneShortcutBinding(defaults[command])
    if (!binding) {
      clear(command)
      return { ok: true }
    }
    return assign(command, binding)
  }

  function resetAll(): void {
    appSettings.setShortcuts(cloneShortcutMap(defaults))
  }

  const helpBinding = computed(() => bindings.value.openHelp)

  return {
    bindings,
    defaults,
    helpBinding,
    assign,
    clear,
    reset,
    resetAll,
  }
})
