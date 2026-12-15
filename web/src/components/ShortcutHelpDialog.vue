<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  SHORTCUT_DEFINITIONS,
  currentShortcutPlatform,
  formatShortcut,
  matchesChordShortcut,
  type ShortcutPage,
} from '../core/shortcuts'
import { canRunShortcutAction } from '../core/shortcutRuntime'
import { useShortcutsStore } from '../stores/shortcuts'

const props = defineProps<{
  open: boolean
  activeTab: ShortcutPage | 'about'
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  openSettings: []
}>()

const shortcuts = useShortcutsStore()
const dialogEl = ref<HTMLDialogElement | null>(null)
const platform = currentShortcutPlatform()

watch(
  () => props.open,
  (open) => {
    const dialog = dialogEl.value
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    else if (!open && dialog.open) dialog.close()
  },
)

function close(): void {
  emit('update:open', false)
}

function onClose(): void {
  emit('update:open', false)
}

function onKeydown(event: KeyboardEvent): void {
  if (event.isComposing || !props.open) return
  if (!matchesChordShortcut(shortcuts.bindings.openHelp, event, platform)) return
  event.preventDefault()
  event.stopPropagation()
  close()
}

function openSettings(): void {
  close()
  emit('openSettings')
}

function availability(command: (typeof SHORTCUT_DEFINITIONS)[number]['command']): string {
  const definition = SHORTCUT_DEFINITIONS.find((item) => item.command === command)!
  if (!shortcuts.bindings[command]) return '未设置'
  if (definition.scope === 'global') return '任意页面'
  if (props.activeTab !== 'weigh') return '仅称量页'
  return canRunShortcutAction(command) ? '当前可用' : '当前不可用'
}

const groups = computed(() => [
  {
    label: '全局',
    rows: SHORTCUT_DEFINITIONS.filter((item) => item.scope === 'global').map((definition) => ({
      ...definition,
      shortcut: formatShortcut(shortcuts.bindings[definition.command], platform),
      available: availability(definition.command),
    })),
  },
  {
    label: '称量工作台',
    rows: SHORTCUT_DEFINITIONS.filter((item) => item.scope === 'weigh').map((definition) => ({
      ...definition,
      shortcut: formatShortcut(shortcuts.bindings[definition.command], platform),
      available: availability(definition.command),
    })),
  },
])
</script>

<template>
  <dialog
    ref="dialogEl"
    class="shortcut-dialog"
    aria-labelledby="shortcut-help-title"
    @close="onClose"
    @keydown="onKeydown"
  >
    <header class="dialog-head">
      <div>
        <h2 id="shortcut-help-title">键盘快捷键</h2>
        <p>按键在当前页面获得焦点时生效；输入内容和弹窗打开时暂停。</p>
      </div>
      <button type="button" class="icon-btn" aria-label="关闭快捷键帮助" autofocus @click="close">×</button>
    </header>

    <div class="groups">
      <section v-for="group in groups" :key="group.label" :aria-labelledby="`shortcut-${group.label}`">
        <h3 :id="`shortcut-${group.label}`">{{ group.label }}</h3>
        <dl>
          <div v-for="row in group.rows" :key="row.command" class="shortcut-row">
            <dt>
              <span>{{ row.label }}</span>
              <small>{{ row.description }}</small>
            </dt>
            <dd>
              <kbd :class="{ unset: row.shortcut === '未设置' }">{{ row.shortcut }}</kbd>
              <span class="availability" :class="{ off: row.available.includes('不可用') }">
                {{ row.available }}
              </span>
            </dd>
          </div>
        </dl>
      </section>
    </div>

    <footer>
      <button type="button" class="settings-btn" @click="openSettings">配置快捷键</button>
      <button type="button" class="close-btn" @click="close">完成</button>
    </footer>
  </dialog>
</template>

<style scoped>
.shortcut-dialog {
  position: fixed;
  inset: 0;
  margin: auto;
  width: min(680px, calc(100vw - 32px));
  max-width: none;
  max-height: min(760px, calc(100vh - 32px));
  max-height: min(760px, calc(100dvh - 32px));
  overflow: auto;
  background: var(--bg-soft);
  color: var(--tx);
  border: 1px solid var(--bd-strong);
  border-radius: 8px;
  padding: 24px;
  box-shadow: 0 16px 48px rgba(0, 0, 0, 0.6);
}

.shortcut-dialog::backdrop {
  background: rgba(0, 0, 0, 0.6);
  backdrop-filter: blur(2px);
}

.shortcut-dialog:modal {
  overscroll-behavior: contain;
}

.dialog-head,
footer {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
}

h2 {
  font-size: 18px;
  font-weight: 500;
}

.dialog-head p {
  color: var(--tx-mute);
  font-size: 12px;
  margin-top: 4px;
}

.icon-btn {
  width: 30px;
  height: 30px;
  border-radius: 4px;
  color: var(--tx-mute);
  font-size: 20px;
  line-height: 1;
}

.icon-btn:hover {
  color: var(--tx);
  background: var(--bg-raise);
}

.groups {
  display: flex;
  flex-direction: column;
  gap: 22px;
  margin-top: 22px;
}

h3 {
  color: var(--ac);
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.08em;
  margin-bottom: 7px;
}

dl {
  border-top: 1px solid var(--bd);
}

.shortcut-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(190px, auto);
  gap: 20px;
  align-items: center;
  min-height: 54px;
  padding: 8px 0;
  border-bottom: 1px solid var(--bd);
}

dt {
  display: flex;
  flex-direction: column;
  min-width: 0;
  font-size: 13px;
}

dt small {
  color: var(--tx-mute);
  font-size: 11px;
  margin-top: 2px;
}

dd {
  display: flex;
  align-items: flex-end;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

kbd {
  color: var(--ac-bright);
  background: var(--bg-raise);
  border: 1px solid var(--bd-strong);
  border-radius: 4px;
  padding: 3px 8px;
  font: 12px var(--num-font);
  white-space: nowrap;
}

kbd.unset {
  color: var(--tx-faint);
  border-style: dashed;
}

.availability {
  color: var(--ok);
  font-size: 10px;
}

.availability.off {
  color: var(--tx-faint);
}

footer {
  align-items: center;
  margin-top: 22px;
}

.settings-btn,
.close-btn {
  min-height: 34px;
  border-radius: 4px;
  padding: 6px 14px;
  font-size: 12px;
}

.settings-btn {
  color: var(--tx-mute);
  border: 1px solid var(--bd-strong);
}

.settings-btn:hover {
  color: var(--tx);
  background: var(--bg-raise);
}

.close-btn {
  color: #141414;
  background: var(--ac);
  font-weight: 600;
  margin-left: auto;
}

@media (max-width: 560px) {
  .shortcut-row {
    grid-template-columns: 1fr;
    gap: 7px;
    padding: 10px 0;
  }

  dd {
    align-items: flex-start;
  }
}
</style>
