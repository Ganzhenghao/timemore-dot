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

const sections: { key: SettingsSection; label: string; num: string }[] = [
  { key: 'brew', label: '冲煮行为', num: '01' },
  { key: 'shortcuts', label: '快捷键', num: '02' },
  { key: 'audio', label: '语音与提示音', num: '03' },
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
      <span class="head-rule" aria-hidden="true"></span>
      <div
        v-if="saveText"
        class="save-state"
        :class="appSettings.saveStatus"
        :role="appSettings.saveStatus === 'error' ? 'alert' : 'status'"
      >
        <svg
          v-if="appSettings.saveStatus === 'saved'"
          class="state-check"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M20 6 9 17l-5-5" />
        </svg>
        <span v-else class="state-dot" aria-hidden="true"></span>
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
          <span class="num nav-num">{{ item.num }}</span>
          <span>{{ item.label }}</span>
        </button>
      </nav>

      <div class="settings-content">
        <section v-if="props.section === 'brew'" class="settings-section" aria-labelledby="brew-title">
          <h2 id="brew-title" class="section-title">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M12 3v3M7 21h10M5 8h14l-2 9H7L5 8z" />
            </svg>
            <span>冲煮行为</span>
          </h2>
          <p class="section-desc">控制计划选择和一次冲煮结束后的保存方式。</p>

          <div class="setting-card">
            <div class="setting-copy">
              <div class="setting-title">默认沿用上次的计划</div>
              <div class="setting-desc">打开称量工作台时，自动选中最近一次使用的冲煮计划。</div>
            </div>
            <ToggleSwitch v-model="session.rememberLastPlan" label="默认沿用上次的计划" hide-label />
          </div>

          <div class="setting-card card-group">
            <div class="setting-copy">
              <div class="setting-title">计划结束</div>
              <div class="setting-desc">一次冲煮完成时的自动停止与保存。</div>
            </div>
          </div>
          <div class="setting-card card-sub">
            <div class="setting-copy">
              <div class="setting-title">结束后立即停止</div>
              <div class="setting-desc">计划的最后一步结束后，立即停止计时并保存冲煮记录。</div>
            </div>
            <ToggleSwitch v-model="session.autoStopOnPlanEnd" label="结束后立即停止" hide-label />
          </div>
          <div class="setting-card card-sub">
            <div class="setting-copy">
              <div class="setting-title">器具离秤即停止</div>
              <div class="setting-desc">咖啡器具从秤上拿下的瞬间停止冲煮并保存。</div>
            </div>
            <ToggleSwitch v-model="session.autoStopOnScaleRemoved" label="器具离秤即停止" hide-label />
          </div>
        </section>

        <ShortcutSettings v-else-if="props.section === 'shortcuts'" />

        <section v-else class="settings-section" aria-labelledby="audio-title">
          <h2 id="audio-title" class="section-title">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M11 5 6 9H3v6h3l5 4V5z" />
              <path d="M15.5 8.5a5 5 0 0 1 0 7" />
              <path d="M18.5 6a9 9 0 0 1 0 12" />
            </svg>
            <span>语音与提示音</span>
          </h2>
          <p class="section-desc">
            按计划手冲时，在步骤即将切换与到达起点时提供提示音或语音播报，减少盯屏。
          </p>

          <div class="setting-card">
            <div class="setting-copy">
              <div class="setting-title">启用冲煮阶段提醒</div>
              <div class="setting-desc">关闭后，下面的提示方式全部停用。</div>
            </div>
            <ToggleSwitch v-model="audio.enabled" label="启用冲煮阶段提醒" hide-label />
          </div>

          <div class="audio-slaves" :class="{ 'is-off': !audio.enabled }">
            <div class="setting-card">
              <div class="setting-copy">
                <div class="setting-title">提示音</div>
                <div class="setting-desc">倒数滴答与阶段切换音。</div>
              </div>
              <ToggleSwitch v-model="audio.beepEnabled" label="提示音" :disabled="!audio.enabled" hide-label />
            </div>
            <div class="setting-card">
              <div class="setting-copy">
                <div class="setting-title">语音播报</div>
                <div class="setting-desc">中文播报步骤名称与目标克重。</div>
              </div>
              <ToggleSwitch v-model="audio.ttsEnabled" label="语音播报" :disabled="!audio.enabled" hide-label />
            </div>
            <div class="setting-card">
              <div class="setting-copy">
                <div class="setting-title">提前提醒</div>
                <div class="setting-desc">在步骤切换前多久开始提醒。</div>
              </div>
              <select
                v-model.number="audio.leadSeconds"
                class="audio-select"
                :disabled="!audio.enabled"
                aria-label="提前提醒秒数"
              >
                <option :value="0">不提前</option>
                <option :value="3">提前 3 秒</option>
                <option :value="5">提前 5 秒</option>
              </select>
            </div>
            <div class="setting-card">
              <div class="setting-copy">
                <div class="setting-title">音量</div>
                <div class="setting-desc">提示音与语音播报的播放音量。</div>
              </div>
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
            <div class="setting-card">
              <div class="setting-copy">
                <div class="setting-title">试听</div>
                <div class="setting-desc">以当前设置播放一段示例提醒。</div>
              </div>
              <button class="test-btn" type="button" @click="audio.testCue()">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M8 5v14l11-7z" />
                </svg>
                <span>试听提醒</span>
              </button>
            </div>
          </div>
        </section>
      </div>
    </div>
  </div>
</template>

<style scoped>
.settings {
  width: min(100%, 1160px);
  margin: 0 auto;
  padding: 26px 32px 44px;
}

.page-head {
  display: flex;
  align-items: center;
  gap: 18px;
  margin-bottom: 24px;
}

h1 {
  font-family: Georgia, 'Times New Roman', serif;
  font-size: 22px;
  font-weight: 400;
  letter-spacing: 0.14em;
  color: var(--ac-bright);
}

.head-rule {
  flex: 1 1 auto;
  height: 1px;
  background: linear-gradient(90deg, rgba(200, 169, 110, 0.55), transparent 70%);
}

.save-state {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  padding: 5px 12px;
  border: 1px solid var(--bd-strong);
  border-radius: 999px;
  color: var(--tx-mute);
  font-size: 12px;
  white-space: nowrap;
}

.save-state.saved {
  border-color: rgba(94, 196, 122, 0.28);
  background: rgba(94, 196, 122, 0.08);
  color: var(--ok);
}

.save-state.error {
  border-color: rgba(224, 85, 85, 0.35);
  background: rgba(224, 85, 85, 0.08);
  color: var(--err);
}

.state-dot {
  width: 7px;
  height: 7px;
  flex-shrink: 0;
  border-radius: 50%;
  background: currentColor;
}

.state-check {
  width: 13px;
  height: 13px;
  flex-shrink: 0;
}

.save-state.saving .state-dot,
.save-state.loading .state-dot {
  animation: blink 0.8s infinite;
}

.retry-btn {
  flex-shrink: 0;
  padding: 2px 8px;
  border: 1px solid currentColor;
  border-radius: 999px;
  color: var(--err);
  font-size: 11px;
}

.retry-btn:hover {
  background: rgba(224, 85, 85, 0.12);
}

@keyframes blink {
  50% {
    opacity: 0.3;
  }
}

.settings-layout {
  display: grid;
  grid-template-columns: 200px minmax(0, 1fr);
  align-items: start;
  gap: 34px;
}

.settings-nav {
  position: sticky;
  top: 20px;
  z-index: 2;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.nav-item {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 10px 12px;
  border-radius: 7px;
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
  background: rgba(200, 169, 110, 0.08);
}

.nav-num {
  font-size: 11px;
  color: var(--tx-faint);
}

.nav-item.active .nav-num {
  color: var(--ac);
}

.nav-item.active::before {
  content: '';
  position: absolute;
  left: -12px;
  top: 9px;
  bottom: 9px;
  width: 2px;
  border-radius: 2px;
  background: linear-gradient(180deg, var(--ac-bright), rgba(200, 169, 110, 0.3));
}

.settings-content {
  min-width: 0;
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
  margin: 4px 0 14px;
  color: var(--tx-mute);
  font-size: 12.5px;
  line-height: 1.6;
}

.setting-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 18px;
  min-width: 0;
  margin-bottom: 8px;
  padding: 13px 16px;
  border: 1px solid var(--bd);
  border-radius: 9px;
  background: var(--bg-soft);
  transition:
    border-color 0.15s,
    background 0.15s;
}

.setting-card:hover {
  border-color: rgba(200, 169, 110, 0.35);
}

.setting-copy {
  min-width: 0;
  flex: 1 1 auto;
}

.setting-title {
  font-size: 13.5px;
  color: var(--tx);
}

.setting-desc {
  margin-top: 2px;
  color: var(--tx-mute);
  font-size: 12px;
  line-height: 1.55;
}

.card-group {
  border-color: rgba(200, 169, 110, 0.28);
  background: rgba(200, 169, 110, 0.05);
}

.card-sub {
  margin-left: 16px;
  border-left: 2px solid rgba(200, 169, 110, 0.5);
  background: rgba(255, 255, 255, 0.015);
}

.card-sub:hover {
  border-color: rgba(200, 169, 110, 0.35);
  border-left-color: var(--ac);
}

.audio-slaves {
  transition: opacity 0.2s;
}

.audio-slaves.is-off {
  opacity: 0.45;
}

.audio-select {
  flex-shrink: 0;
  min-height: 32px;
  padding: 4px 10px;
  border: 1px solid var(--bd-strong);
  border-radius: 6px;
  background: var(--bg-raise);
  color: var(--tx);
  font-size: 12px;
}

.volume-control {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
  min-width: 0;
}

.audio-range {
  width: min(200px, 34vw);
  accent-color: var(--ac);
}

.volume-value {
  min-width: 38px;
  color: var(--ac-bright);
  font-size: 12px;
  text-align: right;
}

.test-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
  padding: 6px 12px;
  border: 1px solid var(--bd-strong);
  border-radius: 6px;
  color: var(--tx-mute);
  font-size: 12px;
}

.test-btn:hover {
  color: var(--tx);
  background: var(--bg-raise);
}

.test-btn svg {
  width: 12px;
  height: 12px;
}

@media (prefers-reduced-motion: reduce) {
  .save-state.saving .state-dot,
  .save-state.loading .state-dot {
    animation: none;
  }
}

@media (max-width: 900px) {
  .settings {
    padding: 18px;
  }

  .page-head {
    flex-wrap: wrap;
  }

  .head-rule {
    display: none;
  }

  .settings-layout {
    grid-template-columns: 1fr;
    gap: 14px;
  }

  .settings-nav {
    position: static;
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

  .nav-item.active::before {
    display: none;
  }

  .setting-card {
    flex-direction: column;
    align-items: flex-start;
    gap: 10px;
  }

  .card-sub {
    margin-left: 0;
  }
}
</style>
