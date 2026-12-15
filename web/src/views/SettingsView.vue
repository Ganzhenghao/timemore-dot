<script setup lang="ts">
/** 设置：按分类切换可编辑配置，保存状态由统一设置 store 管理。 */
import { computed } from 'vue'
import { useAppSettingsStore } from '../stores/appSettings'
import { useAudioStore } from '../stores/audio'
import { useSessionStore } from '../stores/session'
import ToggleSwitch from '../components/ToggleSwitch.vue'
import ShortcutSettings from '../components/ShortcutSettings.vue'
import type { SettingsSection } from '../core/settingsNavigation'

const props = defineProps<{
  section: SettingsSection
}>()

const emit = defineEmits<{
  'update:section': [section: SettingsSection]
}>()

const appSettings = useAppSettingsStore()
const audio = useAudioStore()
const session = useSessionStore()

const sections: { key: SettingsSection; label: string }[] = [
  { key: 'brew', label: '冲煮行为' },
  { key: 'shortcuts', label: '快捷键' },
  { key: 'audio', label: '语音与提示音' },
]

const saveText = computed(() => {
  if (appSettings.saveStatus === 'loading') return '正在读取设置…'
  if (appSettings.saveStatus === 'saving') return '正在保存…'
  if (appSettings.saveStatus === 'saved') return '已保存'
  if (appSettings.saveStatus === 'error') return appSettings.saveError || '设置保存失败'
  return ''
})

function selectSection(section: SettingsSection): void {
  emit('update:section', section)
}
</script>

<template>
  <div class="settings">
    <header class="page-head">
      <h1>设置</h1>
      <div
        v-if="saveText"
        class="save-state"
        :class="appSettings.saveStatus"
        :role="appSettings.saveStatus === 'error' ? 'alert' : 'status'"
      >
        <span class="state-dot" aria-hidden="true"></span>
        <span>{{ saveText }}</span>
        <button
          v-if="appSettings.saveStatus === 'error'"
          type="button"
          class="retry-btn"
          @click="appSettings.retry"
        >
          重试
        </button>
      </div>
    </header>

    <div class="settings-layout">
      <nav class="settings-nav" aria-label="设置分类">
        <button
          v-for="item in sections"
          :key="item.key"
          type="button"
          class="nav-item"
          :class="{ active: props.section === item.key }"
          :aria-current="props.section === item.key ? 'page' : undefined"
          :data-settings-section="item.key"
          @click="selectSection(item.key)"
        >
          {{ item.label }}
        </button>
      </nav>

      <div class="settings-content">
        <section v-if="props.section === 'brew'" class="panel-card" aria-labelledby="brew-title">
          <h2 id="brew-title">冲煮行为</h2>
          <p class="panel-desc">控制计划选择和一次冲煮结束后的保存方式。</p>
          <div class="setting-list">
            <div class="setting-row">
              <span class="k">冲煮计划</span>
              <ToggleSwitch v-model="session.rememberLastPlan" label="默认选择上次的计划" />
            </div>
            <div class="setting-row align-start">
              <span class="k">计划结束</span>
              <div class="switch-stack">
                <ToggleSwitch v-model="session.autoStopOnPlanEnd" label="最后一步结束后立即停止并保存" />
                <ToggleSwitch v-model="session.autoStopOnScaleRemoved" label="咖啡器具从秤上拿下时停止并保存" />
              </div>
            </div>
          </div>
        </section>

        <ShortcutSettings v-else-if="props.section === 'shortcuts'" />

        <section v-else class="panel-card" aria-labelledby="audio-title">
          <h2 id="audio-title">语音与提示音</h2>
          <p class="panel-desc">
            按计划手冲时，在步骤即将切换与到达起点时提供提示音或语音播报，减少盯屏。
          </p>

          <div class="setting-list">
            <div class="setting-row">
              <span class="k">总开关</span>
              <ToggleSwitch v-model="audio.enabled" label="启用冲煮阶段提醒" />
            </div>
            <div class="setting-row">
              <span class="k">合成提示音</span>
              <ToggleSwitch v-model="audio.beepEnabled" label="倒数滴答与阶段切换音" :disabled="!audio.enabled" />
            </div>
            <div class="setting-row">
              <span class="k">语音播报</span>
              <ToggleSwitch v-model="audio.ttsEnabled" label="中文播报步骤名称与目标克重" :disabled="!audio.enabled" />
            </div>
            <div class="setting-row">
              <span class="k">提前提醒</span>
              <select v-model.number="audio.leadSeconds" class="audio-select" :disabled="!audio.enabled" aria-label="提前提醒秒数">
                <option :value="0">不提前</option>
                <option :value="3">提前 3 秒</option>
                <option :value="5">提前 5 秒</option>
              </select>
            </div>
            <div class="setting-row">
              <span class="k">音量</span>
              <div class="volume-control">
                <input
                  v-model.number="audio.volume"
                  class="audio-range"
                  type="range"
                  min="0.1"
                  max="1"
                  step="0.1"
                  :disabled="!audio.enabled"
                  aria-label="提示音音量"
                />
                <span class="num volume-value">{{ Math.round(audio.volume * 100) }}%</span>
              </div>
            </div>
            <div class="setting-row">
              <span class="k">测试</span>
              <button class="test-btn" type="button" @click="audio.testCue()">试听提醒</button>
            </div>
          </div>
        </section>
      </div>
    </div>
  </div>
</template>

<style scoped>
.settings {
  width: min(100%, 1060px);
  margin: 0 auto;
  padding: 24px 32px 40px;
}

.page-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 18px;
  min-height: 34px;
  margin-bottom: 20px;
}

h1 {
  font-size: 20px;
  font-weight: 400;
}

.save-state {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 7px;
  min-width: 0;
  color: var(--tx-mute);
  font-size: 12px;
}

.save-state.error {
  color: var(--err);
}

.state-dot {
  width: 7px;
  height: 7px;
  flex-shrink: 0;
  border-radius: 50%;
  background: currentColor;
}

.save-state.saving .state-dot,
.save-state.loading .state-dot {
  animation: blink 0.8s infinite;
}

.save-state.saved {
  color: var(--ok);
}

.retry-btn {
  flex-shrink: 0;
  padding: 3px 8px;
  border: 1px solid currentColor;
  border-radius: 4px;
  color: var(--err);
  font-size: 11px;
}

.retry-btn:hover {
  background: rgba(224, 85, 85, 0.1);
}

.settings-layout {
  display: grid;
  grid-template-columns: 168px minmax(0, 760px);
  align-items: start;
  gap: 28px;
}

.settings-nav {
  position: sticky;
  top: 16px;
  z-index: 2;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 6px;
  border: 1px solid var(--bd);
  border-radius: 6px;
  background: var(--bg-soft);
}

.nav-item {
  width: 100%;
  padding: 10px 12px;
  border-radius: 4px;
  color: var(--tx-mute);
  text-align: left;
  font-size: 13px;
}

.nav-item:hover {
  color: var(--tx);
  background: var(--bg-raise);
}

.nav-item.active {
  color: var(--ac-bright);
  background: var(--bg-raise);
}

.settings-content {
  min-width: 0;
}

.panel-card {
  padding: 20px 24px;
  border: 1px solid var(--bd);
  border-radius: 6px;
  background: var(--bg-soft);
}

.panel-card h2 {
  margin-bottom: 8px;
  font-size: 15px;
  font-weight: 500;
}

.panel-desc {
  margin-bottom: 18px;
  color: var(--tx-mute);
  font-size: 13px;
  line-height: 1.7;
}

.setting-list {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.setting-row {
  display: flex;
  align-items: center;
  gap: 14px;
  min-width: 0;
  font-size: 13px;
}

.setting-row.align-start {
  align-items: flex-start;
}

.setting-row .k {
  width: 72px;
  flex-shrink: 0;
  color: var(--tx-mute);
}

.switch-stack {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}

.audio-select {
  min-height: 32px;
  padding: 4px 8px;
  border: 1px solid var(--bd-strong);
  border-radius: 4px;
  background: var(--bg-raise);
  color: var(--tx);
  font-size: 12px;
}

.volume-control {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.audio-range {
  width: min(240px, 42vw);
  accent-color: var(--ac);
}

.volume-value {
  min-width: 38px;
  color: var(--ac);
  font-size: 12px;
}

.test-btn {
  padding: 5px 10px;
  border: 1px solid var(--bd-strong);
  border-radius: 4px;
  color: var(--tx-mute);
  font-size: 12px;
}

.test-btn:hover {
  color: var(--tx);
  background: var(--bg-raise);
}

@keyframes blink {
  50% {
    opacity: 0.3;
  }
}

@media (max-width: 760px) {
  .settings {
    padding: 18px;
  }

  .page-head {
    align-items: flex-start;
  }

  .save-state {
    max-width: 62%;
    text-align: right;
  }

  .settings-layout {
    grid-template-columns: 1fr;
    gap: 14px;
  }

  .settings-nav {
    top: 0;
    flex-direction: row;
    overflow-x: auto;
    scrollbar-width: none;
  }

  .settings-nav::-webkit-scrollbar {
    display: none;
  }

  .nav-item {
    width: auto;
    flex: 0 0 auto;
    white-space: nowrap;
  }

  .panel-card {
    padding: 16px 18px;
  }
}
</style>
