<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  SHORTCUT_DEFINITIONS,
  SHORTCUT_DOUBLE_PRESS_MS,
  createChordFromEvent,
  currentShortcutPlatform,
  formatShortcut,
  isModifierCode,
  shortcutBindingsEqual,
  type ShortcutBinding,
  type ShortcutCommand,
} from '../core/shortcuts'
import { useShortcutsStore } from '../stores/shortcuts'

const shortcuts = useShortcutsStore()
const platform = currentShortcutPlatform()
const recording = ref<ShortcutCommand | null>(null)
const pendingDouble = ref<{ code: string; at: number } | null>(null)
const feedback = ref<{ command: ShortcutCommand | null; text: string; error: boolean }>({
  command: null,
  text: '',
  error: false,
})

const groups = computed(() => [
  {
    label: '全局操作',
    rows: SHORTCUT_DEFINITIONS.filter((item) => item.scope === 'global'),
  },
  {
    label: '称量工作台',
    rows: SHORTCUT_DEFINITIONS.filter((item) => item.scope === 'weigh'),
  },
])

function beginRecording(command: ShortcutCommand): void {
  recording.value = command
  pendingDouble.value = null
  feedback.value = {
    command,
    text:
      SHORTCUT_DEFINITIONS.find((item) => item.command === command)?.scope === 'weigh'
        ? '按下带修饰键的组合，或连续按两次同一个空格、字母或数字键'
        : '按下包含 Ctrl、Command、Alt 或 Shift 的组合键',
    error: false,
  }
}

function endRecording(): void {
  recording.value = null
  pendingDouble.value = null
}

function onRecorderBlur(command: ShortcutCommand): void {
  if (recording.value === command) endRecording()
}

function onRecorderKeydown(event: KeyboardEvent, command: ShortcutCommand): void {
  if (recording.value !== command) return
  event.preventDefault()
  event.stopPropagation()
  if (event.repeat) return
  if (event.code === 'Escape') {
    endRecording()
    feedback.value = { command: null, text: '', error: false }
    return
  }
  if (isModifierCode(event.code)) return

  const definition = SHORTCUT_DEFINITIONS.find((item) => item.command === command)!
  const chord = createChordFromEvent(event, platform)
  if (!chord) {
    feedback.value = {
      command,
      text: platform.toLowerCase().includes('mac')
        ? '请使用 Command 作为主修饰键；Control 组合由浏览器保留'
        : '不要同时使用 Ctrl 与 Meta',
      error: true,
    }
    return
  }

  if (chord.mods.length > 0) {
    assign(command, chord)
    return
  }

  if (definition.scope !== 'weigh') {
    feedback.value = {
      command,
      text: '全局快捷键必须包含修饰键',
      error: true,
    }
    return
  }
  if (!/^(Key[A-Z]|Digit[0-9]|Space)$/.test(event.code)) {
    feedback.value = {
      command,
      text: '连续按键仅支持空格、字母和数字键',
      error: true,
    }
    return
  }

  const now = Date.now()
  if (
    pendingDouble.value?.code === event.code &&
    now - pendingDouble.value.at <= SHORTCUT_DOUBLE_PRESS_MS
  ) {
    assign(command, { kind: 'double', code: event.code })
    return
  }
  pendingDouble.value = { code: event.code, at: now }
  feedback.value = {
    command,
    text: `再按一次 ${formatShortcut({ kind: 'double', code: event.code }, platform).replace(' × 2', '')} 完成录制`,
    error: false,
  }
}

function assign(command: ShortcutCommand, binding: ShortcutBinding): void {
  const result = shortcuts.assign(command, binding)
  if (!result.ok) {
    similarError(command, result.message)
    endRecording()
    return
  }
  endRecording()
  feedback.value = {
    command,
    text: `已设为 ${formatShortcut(binding, platform)}`,
    error: false,
  }
}

function similarError(command: ShortcutCommand, message: string): void {
  feedback.value = { command, text: message, error: true }
}

function clear(command: ShortcutCommand): void {
  if (recording.value === command) endRecording()
  shortcuts.clear(command)
  feedback.value = {
    command,
    text: '已清除该快捷键',
    error: false,
  }
}

function reset(command: ShortcutCommand): void {
  if (recording.value === command) endRecording()
  const result = shortcuts.reset(command)
  feedback.value = result.ok
    ? {
        command,
        text: `已恢复默认：${formatShortcut(shortcuts.bindings[command], platform)}`,
        error: false,
      }
    : { command, text: result.message, error: true }
}

function resetAll(): void {
  endRecording()
  shortcuts.resetAll()
  feedback.value = { command: null, text: '已恢复全部默认快捷键', error: false }
}
</script>

<template>
  <section class="shortcuts-card" aria-labelledby="shortcuts-title">
    <header class="card-head">
      <div>
        <h2 id="shortcuts-title">快捷键与手势</h2>
        <p class="card-desc">
          称量操作可录制组合键，也可连续按两次同一个键。设置立即生效并自动保存到数据库。
        </p>
      </div>
      <button type="button" class="reset-all" @click="resetAll">恢复全部默认</button>
    </header>

    <div v-if="feedback.command === null && feedback.text" class="global-feedback" role="status">
      {{ feedback.text }}
    </div>

    <section v-for="group in groups" :key="group.label" class="shortcut-group">
      <h3>{{ group.label }}</h3>
      <div class="binding-list">
        <div v-for="definition in group.rows" :key="definition.command" class="binding-row">
          <div class="binding-copy">
            <span class="binding-label">{{ definition.label }}</span>
            <span class="binding-desc">{{ definition.description }}</span>
          </div>

          <div class="binding-controls">
            <button
              type="button"
              class="record-btn"
              :class="{ recording: recording === definition.command }"
              :aria-pressed="recording === definition.command"
              :data-shortcut-command="definition.command"
              @click="beginRecording(definition.command)"
              @keydown="onRecorderKeydown($event, definition.command)"
              @blur="onRecorderBlur(definition.command)"
            >
              {{
                recording === definition.command
                  ? '请按快捷键…'
                  : formatShortcut(shortcuts.bindings[definition.command], platform)
              }}
            </button>
            <button
              type="button"
              class="text-btn"
              :disabled="shortcuts.bindings[definition.command] == null"
              @click="clear(definition.command)"
            >
              清除
            </button>
            <button
              type="button"
              class="text-btn"
              :disabled="
                shortcutBindingsEqual(
                  shortcuts.bindings[definition.command],
                  shortcuts.defaults[definition.command],
                )
              "
              @click="reset(definition.command)"
            >
              默认
            </button>
          </div>

          <p
            v-if="feedback.command === definition.command && feedback.text"
            class="binding-feedback"
            :class="{ error: feedback.error }"
            :role="feedback.error ? 'alert' : 'status'"
          >
            {{ feedback.text }}
          </p>
        </div>
      </div>
    </section>
  </section>
</template>

<style scoped>
.shortcuts-card {
  border: 1px solid var(--bd);
  border-radius: 6px;
  background: var(--bg-soft);
  padding: 20px 24px 14px;
}

.shortcuts-card h2 {
  margin-bottom: 8px;
  font-size: 15px;
  font-weight: 500;
}

.shortcuts-card .card-desc {
  color: var(--tx-mute);
  font-size: 13px;
  line-height: 1.7;
}

.card-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 20px;
}

.card-head .card-desc {
  margin-bottom: 10px;
}

.reset-all {
  flex-shrink: 0;
  color: var(--tx-mute);
  border: 1px solid var(--bd-strong);
  border-radius: 4px;
  padding: 5px 10px;
  font-size: 11px;
}

.reset-all:hover {
  color: var(--tx);
  background: var(--bg-raise);
}

.global-feedback {
  color: var(--ok);
  font-size: 12px;
  margin: 6px 0 2px;
}

.shortcut-group {
  margin-top: 18px;
}

.shortcut-group h3 {
  color: var(--ac);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.08em;
}

.binding-list {
  margin-top: 6px;
  border-top: 1px solid var(--bd);
}

.binding-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 6px 16px;
  align-items: center;
  padding: 11px 0;
  border-bottom: 1px solid var(--bd);
}

.binding-copy {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.binding-label {
  font-size: 13px;
}

.binding-desc {
  color: var(--tx-mute);
  font-size: 11px;
  line-height: 1.5;
}

.binding-controls {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 5px;
}

.record-btn {
  min-width: 138px;
  max-width: 240px;
  min-height: 32px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--ac-bright);
  background: var(--bg-raise);
  border: 1px solid var(--bd-strong);
  border-radius: 4px;
  padding: 5px 10px;
  font: 12px var(--num-font);
}

.record-btn:hover,
.record-btn.recording {
  border-color: var(--ac);
}

.record-btn.recording {
  color: var(--tx);
  border-style: dashed;
}

.text-btn {
  min-height: 30px;
  color: var(--tx-mute);
  border-radius: 4px;
  padding: 4px 6px;
  font-size: 11px;
}

.text-btn:hover:not(:disabled) {
  color: var(--tx);
  background: var(--bg-raise);
}

.text-btn:disabled {
  color: var(--tx-faint);
  cursor: default;
}

.binding-feedback {
  grid-column: 1 / -1;
  color: var(--ok);
  font-size: 11px;
}

.binding-feedback.error {
  color: var(--err);
}

@media (max-width: 620px) {
  .card-head,
  .binding-row {
    grid-template-columns: 1fr;
  }

  .card-head {
    display: flex;
    flex-direction: column;
  }

  .binding-controls {
    justify-content: flex-start;
    flex-wrap: wrap;
  }

  .record-btn {
    flex: 1 1 150px;
  }
}
</style>
