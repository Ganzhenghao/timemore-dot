export type ShortcutCommand =
  | 'openHelp'
  | 'goWeigh'
  | 'goPlans'
  | 'goHistory'
  | 'goStats'
  | 'goSettings'
  | 'primaryAction'
  | 'stopAndSave'
  | 'cycleWeighView'
  | 'tare'
  | 'setCoffee'

export type ShortcutScope = 'global' | 'weigh'
export type ShortcutModifier = 'mod' | 'alt' | 'shift'
export type ShortcutPage = 'weigh' | 'plans' | 'history' | 'stats' | 'settings'

export interface ChordShortcut {
  kind: 'chord'
  mods: ShortcutModifier[]
  code: string
}

export interface DoubleShortcut {
  kind: 'double'
  code: string
}

export type ShortcutBinding = ChordShortcut | DoubleShortcut
export type ShortcutMap = Record<ShortcutCommand, ShortcutBinding | null>

export interface ShortcutDefinition {
  command: ShortcutCommand
  label: string
  description: string
  scope: ShortcutScope
}

export const SHORTCUT_STORAGE_KEY = 'shortcuts:v1'
export const SHORTCUT_DOUBLE_PRESS_MS = 600

export const SHORTCUT_DEFINITIONS: readonly ShortcutDefinition[] = [
  {
    command: 'openHelp',
    label: '打开快捷键帮助',
    description: '显示或收起当前快捷键列表',
    scope: 'global',
  },
  { command: 'goWeigh', label: '切换到称量', description: '打开冲煮工作台', scope: 'global' },
  { command: 'goPlans', label: '切换到冲煮计划', description: '管理冲煮计划', scope: 'global' },
  { command: 'goHistory', label: '切换到历史记录', description: '查看冲煮记录', scope: 'global' },
  { command: 'goStats', label: '切换到统计', description: '查看冲煮统计', scope: 'global' },
  { command: 'goSettings', label: '切换到设置', description: '打开设置', scope: 'global' },
  {
    command: 'primaryAction',
    label: '主操作',
    description: '开始或预备、取消预备、暂停或继续',
    scope: 'weigh',
  },
  {
    command: 'stopAndSave',
    label: '停止并保存',
    description: '停止当前冲煮并保存记录',
    scope: 'weigh',
  },
  {
    command: 'cycleWeighView',
    label: '切换冲煮视图',
    description: '在提词导览、分栏驾驶舱和手冲专注之间循环',
    scope: 'weigh',
  },
  { command: 'tare', label: '归零', description: '将当前秤上重量归零', scope: 'weigh' },
  {
    command: 'setCoffee',
    label: '设为咖啡粉量',
    description: '保存当前重量为咖啡粉克重，随后自动去皮',
    scope: 'weigh',
  },
]

const DEFINITION_BY_COMMAND = new Map(
  SHORTCUT_DEFINITIONS.map((definition) => [definition.command, definition]),
)

export function shortcutDefinition(command: ShortcutCommand): ShortcutDefinition {
  return DEFINITION_BY_COMMAND.get(command)!
}

export function createDefaultShortcutBindings(): ShortcutMap {
  return {
    openHelp: { kind: 'chord', mods: ['shift'], code: 'Slash' },
    goWeigh: { kind: 'chord', mods: ['alt'], code: 'Digit1' },
    goPlans: { kind: 'chord', mods: ['alt'], code: 'Digit2' },
    goHistory: { kind: 'chord', mods: ['alt'], code: 'Digit3' },
    goStats: { kind: 'chord', mods: ['alt'], code: 'Digit4' },
    goSettings: { kind: 'chord', mods: ['alt'], code: 'Digit5' },
    primaryAction: { kind: 'chord', mods: ['mod'], code: 'Enter' },
    stopAndSave: { kind: 'chord', mods: ['mod', 'shift'], code: 'Enter' },
    cycleWeighView: { kind: 'chord', mods: ['alt'], code: 'KeyV' },
    tare: { kind: 'double', code: 'Space' },
    setCoffee: { kind: 'double', code: 'KeyS' },
  }
}

export function cloneShortcutBinding(binding: ShortcutBinding | null): ShortcutBinding | null {
  if (!binding) return null
  return binding.kind === 'chord'
    ? {
        kind: 'chord',
        mods: [...new Set(binding.mods)].sort(compareModifiers),
        code: binding.code,
      }
    : { kind: 'double', code: binding.code }
}

export function cloneShortcutMap(bindings: ShortcutMap): ShortcutMap {
  const cloned = {} as ShortcutMap
  for (const definition of SHORTCUT_DEFINITIONS) {
    cloned[definition.command] = cloneShortcutBinding(bindings[definition.command])
  }
  return cloned
}

export function shortcutBindingsEqual(
  left: ShortcutBinding | null,
  right: ShortcutBinding | null,
): boolean {
  return bindingKey(left) === bindingKey(right)
}

export function bindingKey(binding: ShortcutBinding | null): string {
  if (!binding) return 'unset'
  if (binding.kind === 'double') return `double:${binding.code}`
  return `chord:${[...binding.mods].sort(compareModifiers).join('+')}:${binding.code}`
}

export function isModifierCode(code: string): boolean {
  return (
    code === 'ShiftLeft' ||
    code === 'ShiftRight' ||
    code === 'ControlLeft' ||
    code === 'ControlRight' ||
    code === 'AltLeft' ||
    code === 'AltRight' ||
    code === 'MetaLeft' ||
    code === 'MetaRight'
  )
}

export function isMacPlatform(platform = globalThis.navigator?.platform ?? ''): boolean {
  return /Mac|iPhone|iPad|iPod/i.test(platform)
}

export function currentShortcutPlatform(): string {
  return globalThis.navigator?.platform ?? ''
}

export function createChordFromEvent(
  event: KeyboardEvent,
  platform = currentShortcutPlatform(),
): ChordShortcut | null {
  if (!event.code || isModifierCode(event.code)) return null
  const mac = isMacPlatform(platform)
  const primary = mac ? event.metaKey : event.ctrlKey
  const opposite = mac ? event.ctrlKey : event.metaKey
  if (opposite) return null

  const mods: ShortcutModifier[] = []
  if (primary) mods.push('mod')
  if (event.altKey) mods.push('alt')
  if (event.shiftKey) mods.push('shift')
  return { kind: 'chord', mods: mods.sort(compareModifiers), code: event.code }
}

export function matchesChordShortcut(
  binding: ShortcutBinding | null,
  event: KeyboardEvent,
  platform = currentShortcutPlatform(),
): boolean {
  if (!binding || binding.kind !== 'chord' || event.code !== binding.code) return false
  const mac = isMacPlatform(platform)
  const primary = mac ? event.metaKey : event.ctrlKey
  const opposite = mac ? event.ctrlKey : event.metaKey
  if (opposite) return false

  return (
    primary === binding.mods.includes('mod') &&
    event.altKey === binding.mods.includes('alt') &&
    event.shiftKey === binding.mods.includes('shift')
  )
}

export function hasKeyboardModifier(event: KeyboardEvent): boolean {
  return event.ctrlKey || event.metaKey || event.altKey || event.shiftKey
}

export interface ShortcutValidation {
  ok: boolean
  reason?: 'unsupported' | 'reserved' | 'invalid'
  message?: string
}

const RESERVED_MOD_CODES = new Set([
  'KeyA',
  'KeyB',
  'KeyC',
  'KeyD',
  'KeyF',
  'KeyG',
  'KeyH',
  'KeyJ',
  'KeyK',
  'KeyL',
  'KeyN',
  'KeyO',
  'KeyP',
  'KeyQ',
  'KeyR',
  'KeyS',
  'KeyT',
  'KeyU',
  'KeyV',
  'KeyW',
  'KeyX',
  'KeyY',
  'KeyZ',
  'Digit0',
  'Digit1',
  'Digit2',
  'Digit3',
  'Digit4',
  'Digit5',
  'Digit6',
  'Digit7',
  'Digit8',
  'Digit9',
  'Tab',
  'Comma',
  'Minus',
  'Equal',
])

export function validateShortcutBinding(
  command: ShortcutCommand,
  binding: ShortcutBinding,
): ShortcutValidation {
  const definition = shortcutDefinition(command)
  if (!binding.code || binding.code === 'Unidentified' || isModifierCode(binding.code)) {
    return { ok: false, reason: 'invalid', message: '无法识别这个按键' }
  }

  if (binding.kind === 'double') {
    if (definition.scope !== 'weigh') {
      return {
        ok: false,
        reason: 'unsupported',
        message: '连续按键只适用于称量操作，全局快捷键必须包含修饰键',
      }
    }
    if (!/^(Key[A-Z]|Digit[0-9]|Space)$/.test(binding.code)) {
      return {
        ok: false,
        reason: 'unsupported',
        message: '连续按键仅支持空格、字母和数字键',
      }
    }
    return { ok: true }
  }

  const mods = [...new Set(binding.mods)].sort(compareModifiers)
  if (!mods.length) {
    return {
      ok: false,
      reason: 'unsupported',
      message: definition.scope === 'weigh'
        ? '组合键至少需要一个修饰键；无修饰键时请连续按两次'
        : '全局快捷键必须包含修饰键',
    }
  }
  if (binding.code === 'Escape' || binding.code === 'Tab') {
    return { ok: false, reason: 'reserved', message: '该按键保留给关闭弹层或浏览焦点导航' }
  }
  if (binding.code === 'F5' || binding.code === 'F11' || binding.code === 'F12') {
    return { ok: false, reason: 'reserved', message: '该按键由浏览器保留' }
  }
  if (mods.includes('alt') && binding.code === 'F4') {
    return { ok: false, reason: 'reserved', message: '该按键由系统保留' }
  }
  if (
    mods.includes('mod') &&
    !mods.includes('alt') &&
    RESERVED_MOD_CODES.has(binding.code)
  ) {
    return { ok: false, reason: 'reserved', message: '该组合键由浏览器或操作系统保留' }
  }
  return { ok: true }
}

export function findShortcutConflict(
  bindings: ShortcutMap,
  command: ShortcutCommand,
  binding: ShortcutBinding,
): ShortcutCommand | null {
  const key = bindingKey(binding)
  for (const definition of SHORTCUT_DEFINITIONS) {
    if (definition.command === command) continue
    if (bindingKey(bindings[definition.command]) === key) return definition.command
  }
  return null
}

function isShortcutBinding(value: unknown): value is ShortcutBinding {
  if (!value || typeof value !== 'object') return false
  const candidate = value as Partial<ShortcutBinding>
  if (candidate.kind === 'double') {
    return typeof (candidate as Partial<DoubleShortcut>).code === 'string'
  }
  if (candidate.kind !== 'chord') return false
  const chord = candidate as Partial<ChordShortcut>
  return (
    typeof chord.code === 'string' &&
    Array.isArray(chord.mods) &&
    chord.mods.every((mod) => mod === 'mod' || mod === 'alt' || mod === 'shift')
  )
}

export function parseStoredShortcutBindings(raw: string | null): ShortcutMap {
  const defaults = createDefaultShortcutBindings()
  if (raw == null) return defaults
  try {
    const parsed = JSON.parse(raw) as { version?: unknown; bindings?: unknown }
    if (parsed.version !== 1 || !parsed.bindings || typeof parsed.bindings !== 'object') return defaults

    const stored = parsed.bindings as Record<string, unknown>
    const result = {} as ShortcutMap
    const seen = new Set<string>()
    for (const definition of SHORTCUT_DEFINITIONS) {
      const command = definition.command
      if (!(command in stored)) return defaults
      const value = stored[command]
      if (value == null) {
        result[command] = null
        continue
      }
      if (!isShortcutBinding(value)) return defaults
      const normalized = cloneShortcutBinding(value)!
      const validation = validateShortcutBinding(command, normalized)
      if (!validation.ok) return defaults
      const key = bindingKey(normalized)
      if (seen.has(key)) return defaults
      seen.add(key)
      result[command] = normalized
    }
    return result
  } catch {
    return defaults
  }
}

export function serializeShortcutBindings(bindings: ShortcutMap): string {
  return JSON.stringify({ version: 1, bindings: cloneShortcutMap(bindings) })
}

function compareModifiers(left: ShortcutModifier, right: ShortcutModifier): number {
  const order: Record<ShortcutModifier, number> = { mod: 0, alt: 1, shift: 2 }
  return order[left] - order[right]
}

export function formatShortcut(
  binding: ShortcutBinding | null,
  platform = currentShortcutPlatform(),
): string {
  if (!binding) return '未设置'
  const key = formatShortcutKey(binding.code, binding.kind === 'chord' && binding.mods.includes('shift'))
  if (binding.kind === 'double') return binding.code === 'Space' ? '空格 × 2' : `${key} × 2`
  if (
    binding.mods.length === 1 &&
    binding.mods[0] === 'shift' &&
    binding.code === 'Slash'
  ) {
    return '?'
  }

  const mac = isMacPlatform(platform)
  const labels = binding.mods.map((mod) => {
    if (mod === 'mod') return mac ? 'Command' : 'Ctrl'
    if (mod === 'alt') return mac ? 'Option' : 'Alt'
    return 'Shift'
  })
  return [...labels, key].join(' + ')
}

function formatShortcutKey(code: string, shifted: boolean): string {
  if (code === 'Space') return '空格'
  if (code === 'Enter') return 'Enter'
  if (code === 'Slash') return shifted ? '?' : '/'
  if (/^Key[A-Z]$/.test(code)) return code.slice(3)
  if (/^Digit[0-9]$/.test(code)) return code.slice(5)
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) return code
  const labels: Record<string, string> = {
    Backspace: 'Backspace',
    Delete: 'Delete',
    ArrowUp: '↑',
    ArrowDown: '↓',
    ArrowLeft: '←',
    ArrowRight: '→',
    BracketLeft: '[',
    BracketRight: ']',
    Semicolon: ';',
    Quote: "'",
    Comma: ',',
    Period: '.',
    Minus: '-',
    Equal: '=',
    Backquote: '`',
    Backslash: '\\',
  }
  return labels[code] ?? code
}

export type DoublePressResult = 'waiting' | 'fire' | 'blocked'

export class DoublePressMatcher {
  private pending: { command: ShortcutCommand; code: string; at: number } | null = null
  private blockedCode: string | null = null

  constructor(private readonly windowMs = SHORTCUT_DOUBLE_PRESS_MS) {}

  press(command: ShortcutCommand, code: string, now: number): DoublePressResult {
    if (this.blockedCode === code) return 'blocked'
    if (this.blockedCode) this.blockedCode = null
    if (
      this.pending &&
      this.pending.command === command &&
      this.pending.code === code &&
      now - this.pending.at <= this.windowMs
    ) {
      this.pending = null
      this.blockedCode = code
      return 'fire'
    }
    this.pending = { command, code, at: now }
    return 'waiting'
  }

  release(code: string): void {
    if (this.blockedCode === code) this.blockedCode = null
  }

  clear(): void {
    this.pending = null
    this.blockedCode = null
  }
}
