import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import {
  SHORTCUT_DEFINITIONS,
  SHORTCUT_STORAGE_KEY,
  cloneShortcutBinding,
  cloneShortcutMap,
  createDefaultShortcutBindings,
  findShortcutConflict,
  parseStoredShortcutBindings,
  serializeShortcutBindings,
  validateShortcutBinding,
  type ShortcutBinding,
  type ShortcutCommand,
  type ShortcutMap,
} from '../core/shortcuts'

export type ShortcutAssignmentResult =
  | { ok: true }
  | { ok: false; message: string; conflict?: ShortcutCommand }

function loadBindings(): ShortcutMap {
  try {
    return parseStoredShortcutBindings(localStorage.getItem(SHORTCUT_STORAGE_KEY))
  } catch {
    return createDefaultShortcutBindings()
  }
}

export const useShortcutsStore = defineStore('shortcuts', () => {
  const bindings = ref<ShortcutMap>(loadBindings())
  const defaults = createDefaultShortcutBindings()

  function persist(): void {
    try {
      localStorage.setItem(SHORTCUT_STORAGE_KEY, serializeShortcutBindings(bindings.value))
    } catch {
      // 本地存储不可用时仍让本次会话生效，避免阻断冲煮操作。
    }
  }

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
    bindings.value = {
      ...bindings.value,
      [command]: normalized,
    }
    persist()
    return { ok: true }
  }

  function clear(command: ShortcutCommand): void {
    bindings.value = { ...bindings.value, [command]: null }
    persist()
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
    bindings.value = cloneShortcutMap(defaults)
    persist()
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
