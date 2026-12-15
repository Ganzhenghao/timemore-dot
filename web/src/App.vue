<script setup lang="ts">
/**
 * 应用骨架：顶栏（品牌 / 连接状态 / 导航）+ 视图容器。
 * 视图用 tab 切换 + keep-alive 保持称量页的实时状态。
 */
import { computed, onMounted, ref, watch, type Component } from 'vue'
import { useDeviceStore } from './stores/device'
import { usePlansStore } from './stores/plans'
import WeighView from './views/WeighView.vue'
import PlansView from './views/PlansView.vue'
import HistoryView from './views/HistoryView.vue'
import StatsView from './views/StatsView.vue'
import SettingsView from './views/SettingsView.vue'
import AppToast from './components/AppToast.vue'
import DeviceActions from './components/DeviceActions.vue'

type Tab = 'weigh' | 'plans' | 'history' | 'stats' | 'settings'

const device = useDeviceStore()
const plans = usePlansStore()
const validTabs: Tab[] = ['weigh', 'plans', 'history', 'stats', 'settings']
const savedTab = localStorage.getItem('tab')
const tab = ref<Tab>(validTabs.includes(savedTab as Tab) ? (savedTab as Tab) : 'weigh')
watch(tab, (v) => localStorage.setItem('tab', v))

const tabViews: Record<Tab, Component> = {
  weigh: WeighView,
  plans: PlansView,
  history: HistoryView,
  stats: StatsView,
  settings: SettingsView,
}
/** KeepAlive 只接受单一子节点，故用动态组件承载各视图 */
const currentView = computed(() => tabViews[tab.value])

const tabs: { key: Tab; label: string }[] = [
  { key: 'weigh', label: '称量' },
  { key: 'plans', label: '冲煮计划' },
  { key: 'history', label: '历史记录' },
  { key: 'stats', label: '统计' },
  { key: 'settings', label: '设置' },
]

const statusText = computed(() => {
  if (device.connectionState === 'disconnected') return '未连接'
  if (device.connectionState === 'connecting') return '连接中…'
  return device.isSimulator ? '仿真秤' : '已连接'
})

onMounted(() => {
  plans.load()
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
    </header>

    <main class="content">
      <KeepAlive>
        <component :is="currentView" />
      </KeepAlive>
    </main>

    <AppToast />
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
}

.tab {
  padding: 8px 16px;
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

.content {
  flex: 1;
  overflow: auto;
}
</style>
