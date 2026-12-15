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

/** 把 formatShortcut 的输出拆成键帽片段：组合键按“ + ”分隔，连按键带 × 2 后缀。 */
function keycapParts(binding: ShortcutBinding | null): { keys: string[]; times2: boolean } {
  const text = formatShortcut(binding, platform)
  if (text.endsWith(' × 2')) {
    return { keys: [text.slice(0, -4)], times2: true }
  }
  return { keys: text.split(' + '), times2: false }
}

const groups = computed(() => [
  {
    label: '全局操作',
    rows: SHORTCUT_DEFINITIONS.filter((item) => item.scope === 'global').map((item) => ({
      definition: item,
      binding: shortcuts.bindings[item.command],
      keycaps: keycapParts(shortcuts.bindings[item.command]),
    })),
  },
  {
    label: '称量工作台',
    rows: SHORTCUT_DEFINITIONS.filter((item) => item.scope === 'weigh').map((item) => ({
      definition: item,
      binding: shortcuts.bindings[item.command],
      keycaps: keycapParts(shortcuts.bindings[item.command]),
    })),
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
  <section class="shortcuts-section" aria-labelledby="shortcuts-title">
    <header class="section-head">
      <div class="section-head-text">
        <h2 id="shortcuts-title" class="section-title">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <rect x="2.5" y="5" width="19" height="14" rx="2.5" />
            <path d="M6.5 9h.01M10 9h.01M13.5 9h.01M17 9h.01M6.5 12.5h.01M10 12.5h.01M13.5 12.5h4M7.5 16h9" />
          </svg>
          <span>快捷键与手势</span>
        </h2>
        <p class="section-desc">
          称量操作可录制组合键，也可连续按两次同一个键。设置立即生效并自动保存到数据库。
        </p>
      </div>
      <button type="button" class="reset-all" @click="resetAll">恢复全部默认</button>
    </header>

    <div v-if="feedback.command === null && feedback.text" class="global-feedback" role="status">
      {{ feedback.text }}
    </div>

    <section v-for="group in groups" :key="group.label" class="shortcut-group">
      <h3 class="group-eyebrow">{{ group.label }}</h3>
      <div v-for="row in group.rows" :key="row.definition.command" class="binding-row">
        <div class="binding-copy">
          <div class="binding-label">{{ row.definition.label }}</div>
          <div class="binding-desc">{{ row.definition.description }}</div>
        </div>

        <div class="binding-controls">
          <button
            type="button"
            class="record-btn"
            :class="{ recording: recording === row.definition.command }"
            :aria-pressed="recording === row.definition.command"
            :data-shortcut-command="row.definition.command"
            @click="beginRecording(row.definition.command)"
            @keydown="onRecorderKeydown($event, row.definition.command)"
            @blur="onRecorderBlur(row.definition.command)"
          >
            <span v-if="recording === row.definition.command" class="recording-hint">请按快捷键…</span>
            <span v-else-if="row.binding" class="kbd-keys">
              <kbd v-for="key in row.keycaps.keys" :key="key">{{ key }}</kbd>
              <span v-if="row.keycaps.times2" class="kbd-times">× 2</span>
            </span>
            <span v-else class="kbd-empty">未设置</span>
          </button>
          <button
            type="button"
            class="text-btn"
            :disabled="row.binding == null"
            @click="clear(row.definition.command)"
          >
            清除
          </button>
          <button
            type="button"
            class="text-btn"
            :disabled="
              shortcutBindingsEqual(row.binding, shortcuts.defaults[row.definition.command])
            "
            @click="reset(row.definition.command)"
          >
            默认
          </button>
        </div>

        <p
          v-if="feedback.command === row.definition.command && feedback.text"
          class="binding-feedback"
          :class="{ error: feedback.error }"
          :role="feedback.error ? 'alert' : 'status'"
        >
          {{ feedback.text }}
        </p>
      </div>
    </section>
  </section>
</template>

<style scoped>
.section-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
}

.section-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-family: Georgia, 'Times New Roman', serif;
  font-size: 16px;
  font-weight: 400;
  letter-spacing: 0.1em;
  color: var(--ac-bright);
}

.section-title svg {
  width: 15px;
  height: 15px;
  color: var(--ac);
}

.section-desc {
  margin-top: 4px;
  color: var(--tx-mute);
  font-size: 12.5px;
  line-height: 1.6;
}

.reset-all {
  flex-shrink: 0;
  padding: 6px 12px;
  border: 1px solid var(--bd-strong);
  border-radius: 6px;
  color: var(--tx-mute);
  font-size: 12px;
}

.reset-all:hover {
  color: var(--tx);
  background: var(--bg-raise);
}

.global-feedback {
  margin-top: 10px;
  color: var(--ok);
  font-size: 12px;
}

.shortcut-group {
  margin-top: 18px;
}

.group-eyebrow {
  margin-bottom: 8px;
  color: var(--ac);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.08em;
}

.binding-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 6px 16px;
  align-items: center;
  min-width: 0;
  margin-bottom: 8px;
  padding: 13px 16px;
  border: 1px solid var(--bd);
  border-radius: 9px;
  background: var(--bg-soft);
  transition: border-color 0.15s;
}

.binding-row:hover {
  border-color: rgba(200, 169, 110, 0.35);
}

.binding-copy {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.binding-label {
  font-size: 13.5px;
  color: var(--tx);
}

.binding-desc {
  margin-top: 2px;
  color: var(--tx-mute);
  font-size: 11px;
  line-height: 1.5;
}

.binding-controls {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
}

.record-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 110px;
  max-width: 240px;
  min-height: 32px;
  overflow: hidden;
  padding: 3px 10px;
  border: 1px solid var(--bd-strong);
  border-radius: 7px;
  background: var(--bg);
  cursor: pointer;
}

.record-btn:hover,
.record-btn.recording {
  border-color: var(--ac);
}

.record-btn.recording {
  border-style: dashed;
  animation: breathe 1.1s ease-in-out infinite;
}

.recording-hint {
  color: var(--ac-bright);
  font-size: 11.5px;
  white-space: nowrap;
}

.kbd-keys {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.record-btn kbd {
  min-width: 21px;
  padding: 2px 6px;
  text-align: center;
  background: var(--bg-raise);
  border: 1px solid var(--bd-strong);
  border-bottom-width: 2px;
  border-radius: 5px;
  color: var(--ac-bright);
  font: 11px var(--num-font);
}

.kbd-times {
  margin-left: 2px;
  color: var(--tx-mute);
  font-size: 11px;
}

.kbd-empty {
  color: var(--tx-faint);
  font-size: 12px;
}

@keyframes breathe {
  50% {
    border-color: rgba(200, 169, 110, 0.35);
  }
}

.text-btn {
  min-height: 30px;
  padding: 4px 6px;
  border-radius: 5px;
  color: var(--tx-mute);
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

@media (prefers-reduced-motion: reduce) {
  .record-btn.recording {
    animation: none;
  }
}

@media (max-width: 620px) {
  .section-head {
    flex-direction: column;
  }

  .binding-row {
    grid-template-columns: 1fr;
  }

  .binding-controls {
    justify-content: flex-start;
    flex-wrap: wrap;
  }

  .record-btn {
    flex: 1 1 150px;
    max-width: none;
  }
}
</style>
