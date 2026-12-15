import { shallowReactive } from 'vue'
import type { ShortcutCommand } from './shortcuts'

export interface ShortcutAction {
  canRun: () => boolean
  run: () => void | Promise<void>
}

const actions = shallowReactive<Partial<Record<ShortcutCommand, ShortcutAction>>>({})

export function registerShortcutAction(command: ShortcutCommand, action: ShortcutAction): () => void {
  actions[command] = action
  return () => {
    if (actions[command] === action) delete actions[command]
  }
}

export function canRunShortcutAction(command: ShortcutCommand): boolean {
  return actions[command]?.canRun() ?? false
}

export async function runShortcutAction(command: ShortcutCommand): Promise<boolean> {
  const action = actions[command]
  if (!action || !action.canRun()) return false
  await action.run()
  return true
}

export function resetShortcutActions(): void {
  for (const command of Object.keys(actions) as ShortcutCommand[]) delete actions[command]
}
