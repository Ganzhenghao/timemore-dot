<script setup lang="ts">
/**
 * 应用骨架：顶栏（品牌 / 连接状态 / 导航）+ 视图容器。
 * 视图用 tab 切换 + keep-alive 保持称量页的实时状态。
 */
import { computed, onBeforeUnmount, onMounted, ref, watch, type Component } from 'vue'
import { useDeviceStore } from './stores/device'
import { usePlansStore } from './stores/plans'
import { useShortcutsStore } from './stores/shortcuts'
import WeighView from './views/WeighView.vue'
import PlansView from './views/PlansView.vue'
import HistoryView from './views/HistoryView.vue'
import StatsView from './views/StatsView.vue'
import SettingsView from './views/SettingsView.vue'
import AboutView from './views/AboutView.vue'
import AppToast from './components/AppToast.vue'
import DeviceActions from './components/DeviceActions.vue'
import ShortcutHelpDialog from './components/ShortcutHelpDialog.vue'
import {
  DoublePressMatcher,
  SHORTCUT_DEFINITIONS,
  currentShortcutPlatform,
  formatShortcut,
  hasKeyboardModifier,
  matchesChordShortcut,
  shortcutDefinition,
  type ShortcutCommand,
  type ShortcutPage,
} from './core/shortcuts'
import { canRunShortcutAction, runShortcutAction } from './core/shortcutRuntime'
import type { SettingsSection } from './core/settingsNavigation'

type Tab = ShortcutPage | 'about'

const device = useDeviceStore()
const plans = usePlansStore()
const shortcuts = useShortcutsStore()
const validTabs: Tab[] = ['weigh', 'plans', 'history', 'stats', 'settings', 'about']
const savedTab = localStorage.getItem('tab')
const tab = ref<Tab>(validTabs.includes(savedTab as Tab) ? (savedTab as Tab) : 'weigh')
const settingsSection = ref<SettingsSection>('brew')
watch(tab, (v) => localStorage.setItem('tab', v))

const tabViews: Record<Tab, Component> = {
  weigh: WeighView,
  plans: PlansView,
  history: HistoryView,
  stats: StatsView,
  settings: SettingsView,
  about: AboutView,
}
/** KeepAlive 只接受单一子节点，故用动态组件承载各视图 */
const currentView = computed(() => tabViews[tab.value])
const currentViewProps = computed(() =>
  tab.value === 'settings'
    ? {
        section: settingsSection.value,
        'onUpdate:section': (section: SettingsSection) => {
          settingsSection.value = section
        },
      }
    : {},
)
const shortcutPlatform = currentShortcutPlatform()
const helpOpen = ref(false)
const helpHint = computed(() => {
  const binding = shortcuts.bindings.openHelp
  return binding ? `快捷键帮助（${formatShortcut(binding, shortcutPlatform)}）` : '快捷键帮助'
})

const tabs: { key: Tab; label: string }[] = [
  { key: 'weigh', label: '称量' },
  { key: 'plans', label: '冲煮计划' },
  { key: 'history', label: '历史记录' },
  { key: 'stats', label: '统计' },
  { key: 'settings', label: '设置' },
  { key: 'about', label: '关于' },
]

const statusText = computed(() => {
  if (device.connectionState === 'disconnected') return '未连接'
  if (device.connectionState === 'connecting') return '连接中…'
  return device.isSimulator ? '仿真秤' : '已连接'
})

const EDITABLE_SELECTOR = [
  'input',
  'textarea',
  'select',
  '[contenteditable=""]',
  '[contenteditable="true"]',
  '[role="textbox"]',
  '[role="combobox"]',
  '[role="slider"]',
  '[role="spinbutton"]',
  '[role="switch"]',
].join(',')
const INTERACTIVE_SELECTOR = [
  'button',
  'a',
  'summary',
  'label',
  '[role="button"]',
  '[role="tab"]',
  '[role="switch"]',
  '[role="menuitem"]',
  '[role="option"]',
].join(',')

function isElementTarget(target: EventTarget | null): target is Element {
  return target instanceof Element
}

function isEditableTarget(target: EventTarget | null): boolean {
  return isElementTarget(target) && !!target.closest(EDITABLE_SELECTOR)
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  return isElementTarget(target) && !!target.closest(INTERACTIVE_SELECTOR)
}

function hasBlockingOverlay(): boolean {
  return !!document.querySelector('dialog[open], [aria-modal="true"], [data-shortcut-overlay]')
}

function commandActiveInCurrentPage(command: ShortcutCommand): boolean {
  const definition = shortcutDefinition(command)
  return definition.scope === 'global' || tab.value === 'weigh'
}

let statefulActionRunning = false
const doubleMatcher = new DoublePressMatcher()

function dispatchShortcut(command: ShortcutCommand): void {
  if (command === 'openHelp') {
    helpOpen.value = true
    return
  }
  if (command === 'goWeigh') {
    tab.value = 'weigh'
    return
  }
  if (command === 'goPlans') {
    tab.value = 'plans'
    return
  }
  if (command === 'goHistory') {
    tab.value = 'history'
    return
  }
  if (command === 'goStats') {
    tab.value = 'stats'
    return
  }
  if (command === 'goSettings') {
    tab.value = 'settings'
    return
  }

  const stateful = command === 'stopAndSave' || command === 'tare' || command === 'setCoffee'
  if (stateful) {
    if (statefulActionRunning) return
    statefulActionRunning = true
    void runShortcutAction(command).finally(() => {
      statefulActionRunning = false
    })
    return
  }
  void runShortcutAction(command)
}

function findMatchingChord(event: KeyboardEvent): ShortcutCommand | null {
  for (const definition of SHORTCUT_DEFINITIONS) {
    if (matchesChordShortcut(shortcuts.bindings[definition.command], event, shortcutPlatform)) {
      return definition.command
    }
  }
  return null
}

function findDoubleCommand(code: string): ShortcutCommand | null {
  for (const definition of SHORTCUT_DEFINITIONS) {
    const binding = shortcuts.bindings[definition.command]
    if (binding?.kind === 'double' && binding.code === code) return definition.command
  }
  return null
}

function onShortcutKeydown(event: KeyboardEvent): void {
  if (
    event.defaultPrevented ||
    event.repeat ||
    event.isComposing ||
    event.keyCode === 229 ||
    hasBlockingOverlay() ||
    isEditableTarget(event.target)
  ) {
    return
  }

  const chordCommand = findMatchingChord(event)
  if (chordCommand) {
    if (!commandActiveInCurrentPage(chordCommand)) return
    event.preventDefault()
    doubleMatcher.clear()
    dispatchShortcut(chordCommand)
    return
  }

  if (hasKeyboardModifier(event)) {
    doubleMatcher.clear()
    return
  }
  const doubleCommand = findDoubleCommand(event.code)
  if (
    !doubleCommand ||
    tab.value !== 'weigh' ||
    isInteractiveTarget(event.target) ||
    !canRunShortcutAction(doubleCommand)
  ) {
    doubleMatcher.clear()
    return
  }

  const result = doubleMatcher.press(doubleCommand, event.code, Date.now())
  event.preventDefault()
  if (result === 'fire') dispatchShortcut(doubleCommand)
}

function onShortcutKeyup(event: KeyboardEvent): void {
  doubleMatcher.release(event.code)
}

function resetDoublePress(): void {
  doubleMatcher.clear()
}

function openShortcutSettings(): void {
  tab.value = 'settings'
  settingsSection.value = 'shortcuts'
}

onMounted(() => {
  plans.load()
  window.addEventListener('keydown', onShortcutKeydown)
  window.addEventListener('keyup', onShortcutKeyup)
  window.addEventListener('pointerdown', resetDoublePress)
  window.addEventListener('blur', resetDoublePress)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onShortcutKeydown)
  window.removeEventListener('keyup', onShortcutKeyup)
  window.removeEventListener('pointerdown', resetDoublePress)
  window.removeEventListener('blur', resetDoublePress)
})
</script>

<template>
  <div class="app">
    <header class="topbar">
      <div class="brand">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M12 3v3M7 21h10M5 8h14l-2 9H7L5 8z" stroke="var(--ac)" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
        <span class="brand-name">Timemore Dot</span>
        <span class="brand-sub">网页电子秤</span>
      </div>

      <div class="conn" :data-state="device.connectionState">
        <span class="conn-dot" aria-hidden="true"></span>
        <span class="conn-text">{{ statusText }}</span>
        <template v-if="device.isConnected">
          <span v-if="device.signalLost" class="conn-warn">信号丢失</span>
          <span v-else class="battery" :title="device.batteryTitle">
            <svg width="18" height="12" viewBox="0 0 20 12" aria-hidden="true">
              <rect x="0.5" y="0.5" width="16" height="11" rx="2" stroke="var(--tx-mute)" fill="none" />
              <rect x="17" y="3.5" width="2.5" height="5" rx="1" fill="var(--tx-mute)" />
              <rect x="2.5" y="2.5" :width="device.batteryFillWidth" height="7" rx="1" :fill="device.batteryColor" />
            </svg>
            <span class="num">{{ device.batteryText }}</span>
          </span>
        </template>
      </div>

      <DeviceActions v-if="device.isConnected" />

      <nav class="tabs" aria-label="视图导航">
        <button
          v-for="t in tabs"
          :key="t.key"
          type="button"
          class="tab"
          :class="{ active: tab === t.key }"
          :aria-current="tab === t.key ? 'page' : undefined"
          @click="tab = t.key"
        >
          {{ t.label }}
        </button>
      </nav>

      <button
        type="button"
        class="shortcut-trigger"
        :title="helpHint"
        aria-label="打开快捷键帮助"
        @click="helpOpen = true"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <rect x="2.5" y="5" width="19" height="14" rx="2.5" />
          <path d="M6.5 9h.01M10 9h.01M13.5 9h.01M17 9h.01M6.5 12.5h.01M10 12.5h.01M13.5 12.5h4M7.5 16h9" />
        </svg>
      </button>
    </header>

    <main class="content">
      <KeepAlive>
        <component :is="currentView" v-bind="currentViewProps" />
      </KeepAlive>
    </main>

    <AppToast />
    <ShortcutHelpDialog
      v-model:open="helpOpen"
      :active-tab="tab"
      @open-settings="openShortcutSettings"
    />
  </div>
</template>

<style scoped>
.app {
  display: flex;
  flex-direction: column;
  height: 100vh;
  overflow: hidden;
}

.topbar {
  display: flex;
  align-items: center;
  gap: 20px;
  padding: 0 20px;
  height: 52px;
  border-bottom: 1px solid var(--bd);
  background: var(--bg-soft);
  flex-shrink: 0;
}

.brand {
  display: flex;
  align-items: baseline;
  gap: 8px;
}

.brand-name {
  font-family: Georgia, 'Times New Roman', serif;
  letter-spacing: 0.12em;
  color: var(--ac);
  font-size: 14px;
}

.brand-sub {
  color: var(--tx-faint);
  font-size: 11px;
  letter-spacing: 0.2em;
}

.conn {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: var(--tx-mute);
}

.conn-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--tx-faint);
}

.conn[data-state='connected'] .conn-dot {
  background: var(--ok);
  box-shadow: 0 0 8px rgba(94, 196, 122, 0.6);
}

.conn[data-state='connecting'] .conn-dot {
  background: var(--ac);
  animation: blink 0.8s infinite;
}

@keyframes blink {
  50% {
    opacity: 0.3;
  }
}

.conn-warn {
  color: var(--err);
}

.battery {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
}

.tabs {
  display: flex;
  gap: 4px;
  margin-left: auto;
  white-space: nowrap;
}

.tab {
  padding: 8px 16px;
  flex-shrink: 0;
  white-space: nowrap;
  font-size: 13px;
  color: var(--tx-mute);
  border-radius: 4px;
  border: 1px solid transparent;
}

.tab:hover {
  color: var(--tx);
  background: var(--bg-raise);
}

.tab.active {
  color: var(--ac);
  border-color: var(--bd);
  background: var(--bg-raise);
}

.shortcut-trigger {
  width: 34px;
  height: 34px;
  display: grid;
  place-items: center;
  flex-shrink: 0;
  color: var(--tx-mute);
  border: 1px solid transparent;
  border-radius: 4px;
}

.shortcut-trigger:hover {
  color: var(--ac);
  background: var(--bg-raise);
  border-color: var(--bd);
}

.content {
  flex: 1;
  overflow: auto;
}

@media (max-width: 980px) {
  .topbar {
    gap: 12px;
    padding: 0 14px;
  }

  .brand-sub {
    display: none;
  }

  .tab {
    padding: 8px 10px;
  }
}

@media (max-width: 760px) {
  .topbar {
    gap: 8px;
    overflow: hidden;
  }

  .brand-name,
  .brand-sub,
  .conn {
    display: none;
  }

  .tabs {
    flex: 1;
    min-width: 0;
    margin-left: 0;
    overflow-x: auto;
    scrollbar-width: none;
  }

  .tabs::-webkit-scrollbar {
    display: none;
  }
}
</style>
