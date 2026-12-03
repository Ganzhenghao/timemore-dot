<script setup lang="ts">
/**
 * 左栏紧凑配方摘要卡：同时服务方案 A（轻抽屉）与方案 B（双态工作台）。
 * 保持左栏高度紧凑不滚动，避免把主操作按钮挤出首屏。
 */
import { computed } from 'vue'
import { formatClock, type BrewPlan, type PlanStep } from '../core/planModel'
import type { BrewMeta } from '../core/brewSession'
import {
  buildPlanTimeline,
  buildScaleSummary,
  type PlanTimelineSegment,
  type PourConfigMode,
} from '../core/pourConfig'

const props = defineProps<{
  configMode: PourConfigMode
  plan: BrewPlan | null
  steps: PlanStep[]
  coffeeWeight: number | null
  scaleTarget: boolean
  brewMeta: BrewMeta
  canEdit: boolean
  progressActive: boolean
  elapsedS: number
  /** 当前秤上显示重量，用于提示一键称取 */
  liveWeightG: number
}>()

const emit = defineEmits<{
  'update:configMode': [mode: PourConfigMode]
  openConfig: []
  weighCoffee: []
}>()

const timeline = computed(() => buildPlanTimeline(props.steps))
const scaleSummary = computed(() =>
  buildScaleSummary(props.plan, props.coffeeWeight, props.scaleTarget),
)

const planTitle = computed(() => props.plan?.name ?? '自由冲煮')

const planStats = computed(() => {
  const parts: string[] = []
  parts.push(props.coffeeWeight != null ? `${props.coffeeWeight.toFixed(1)}g 粉` : '未设粉量')
  if (timeline.value) {
    parts.push(`目标 ${timeline.value.targetG}g`)
    parts.push(formatClock(timeline.value.totalS))
  } else {
    parts.push('仅计时')
  }
  return parts.join(' · ')
})

const playheadPct = computed(() => {
  const tl = timeline.value
  if (!tl || !props.progressActive) return 0
  return Math.min(props.elapsedS / tl.totalS, 1) * 100
})

const barAriaLabel = computed(() => {
  const tl = timeline.value
  if (!tl || !props.plan) return '自由冲煮'
  return `${props.plan.name}：${tl.pours} 段注水，目标 ${tl.targetG} 克，总时长 ${formatClock(tl.totalS)}`
})

function segDone(seg: PlanTimelineSegment): boolean {
  return props.progressActive && seg.endS <= props.elapsedS
}

function segTitle(seg: PlanTimelineSegment): string {
  const kind = seg.type === 'pour' ? '注水' : '停顿'
  const range = `${formatClock(seg.startS)}–${formatClock(seg.endS)}`
  return seg.targetG != null ? `${kind} ${range} → ${seg.targetG} g` : `${kind} ${range}`
}

const metaChips = computed(() => [
  { key: 'bean', text: props.brewMeta.beanName.trim() || '+ 咖啡豆', filled: !!props.brewMeta.beanName.trim() },
  { key: 'grind', text: props.brewMeta.grindSetting.trim() || '+ 研磨度', filled: !!props.brewMeta.grindSetting.trim() },
  {
    key: 'temp',
    text: props.brewMeta.waterTemp != null ? `${props.brewMeta.waterTemp}°C` : '+ 水温',
    filled: props.brewMeta.waterTemp != null,
  },
  { key: 'dripper', text: props.brewMeta.dripper.trim() || '+ 滤杯', filled: !!props.brewMeta.dripper.trim() },
])

const weighBtnText = computed(() => {
  if (props.liveWeightG > 0.05) return `称取 ${props.liveWeightG.toFixed(1)}g`
  return '称取当前粉量'
})
</script>

<template>
  <div class="recipe-summary" :class="{ locked: !canEdit }">
    <!-- 顶部栏：标题 + 方案 A/B 即时切换 -->
    <div class="rs-head">
      <span class="rs-title">冲煮配方</span>
      <div class="mode-seg" role="tablist" aria-label="配方配置模式">
        <button
          type="button"
          role="tab"
          class="mode-opt"
          :class="{ on: configMode === 'drawer' }"
          :aria-selected="configMode === 'drawer'"
          @click="emit('update:configMode', 'drawer')"
        >
          抽屉
        </button>
        <button
          type="button"
          role="tab"
          class="mode-opt"
          :class="{ on: configMode === 'stage' }"
          :aria-selected="configMode === 'stage'"
          @click="emit('update:configMode', 'stage')"
        >
          工作台
        </button>
      </div>
    </div>

    <!-- 计划与核心操作 -->
    <div class="rs-main">
      <div class="rs-info">
        <div class="rs-plan-name">{{ planTitle }}</div>
        <div class="rs-plan-stats num">{{ planStats }}</div>
      </div>

      <!-- 方案 A：抽屉触发按钮；方案 B：右侧可调 / 执行中状态锚点 -->
      <button
        v-if="configMode === 'drawer'"
        type="button"
        class="rs-action-btn"
        :disabled="!canEdit"
        @click="emit('openConfig')"
      >
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <line x1="4" y1="21" x2="4" y2="14" /><line x1="4" y1="10" x2="4" y2="3" />
          <line x1="12" y1="21" x2="12" y2="12" /><line x1="12" y1="8" x2="12" y2="3" />
          <line x1="20" y1="21" x2="20" y2="16" /><line x1="20" y1="12" x2="20" y2="3" />
          <line x1="1" y1="14" x2="7" y2="14" /><line x1="9" y1="8" x2="15" y2="8" /><line x1="17" y1="16" x2="23" y2="16" />
        </svg>
        <span>{{ canEdit ? '配置' : '已锁定' }}</span>
      </button>
      <button
        v-else
        type="button"
        class="rs-stage-pill"
        :class="{ live: !canEdit }"
        :disabled="!canEdit"
        @click="emit('openConfig')"
      >
        {{ canEdit ? '右侧配置' : '已锁定执行' }}
      </button>
    </div>

    <!-- 分段进度条 -->
    <div
      v-if="timeline"
      class="plan-bar"
      :class="{ active: progressActive }"
      role="img"
      :aria-label="barAriaLabel"
    >
      <span
        v-for="(seg, i) in timeline.segs"
        :key="i"
        class="seg"
        :class="[seg.type, { done: segDone(seg) }]"
        :style="{ flexGrow: seg.endS - seg.startS }"
        :title="segTitle(seg)"
      ></span>
      <span class="playhead" :style="{ left: `${playheadPct}%` }" aria-hidden="true"></span>
    </div>

    <!-- 参数微芯片 -->
    <div class="rs-chips">
      <button
        v-for="ch in metaChips"
        :key="ch.key"
        type="button"
        class="rs-chip"
        :class="{ empty: !ch.filled }"
        :disabled="!canEdit"
        @click="emit('openConfig')"
      >
        {{ ch.text }}
      </button>
    </div>

    <!-- 底部换算摘要 + 一键称取粉量 -->
    <div class="rs-foot">
      <span class="rs-scale-note" :class="{ active: scaleSummary.active }">{{ scaleSummary.text }}</span>
      <button
        v-if="canEdit"
        type="button"
        class="rs-weigh-btn"
        title="将当前秤上重量设为咖啡粉克重并自动去皮"
        @click="emit('weighCoffee')"
      >
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M12 3v3M7 21h10M5 8h14l-2 9H7L5 8z" />
        </svg>
        <span class="num">{{ weighBtnText }}</span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.recipe-summary {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px 13px 11px;
  background: #121212;
  border: 1px solid #262626;
  border-radius: 7px;
  transition: border-color 0.16s;
}

.recipe-summary:hover:not(.locked) {
  border-color: rgba(200, 169, 110, 0.34);
}

.rs-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.rs-title {
  font-size: 11px;
  letter-spacing: 0.18em;
  color: var(--tx-faint);
}

.mode-seg {
  display: inline-flex;
  padding: 2px;
  border-radius: 5px;
  background: #0d0d0d;
  border: 1px solid #272727;
  gap: 2px;
}

.mode-opt {
  padding: 2px 8px;
  border-radius: 3px;
  font-size: 11px;
  color: var(--tx-mute);
  transition: background 0.15s, color 0.15s;
}

.mode-opt:hover {
  color: var(--tx);
}

.mode-opt.on {
  background: rgba(200, 169, 110, 0.16);
  color: var(--ac-bright);
  box-shadow: inset 0 0 0 1px rgba(200, 169, 110, 0.34);
}

.rs-main {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.rs-info {
  min-width: 0;
  flex: 1;
}

.rs-plan-name {
  font-size: 14px;
  font-weight: 500;
  color: var(--tx);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.rs-plan-stats {
  margin-top: 2px;
  font-size: 12px;
  color: var(--tx-mute);
}

.rs-action-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 10px;
  border-radius: 5px;
  border: 1px solid rgba(200, 169, 110, 0.42);
  background: rgba(200, 169, 110, 0.13);
  color: var(--ac-bright);
  font-size: 12px;
  flex-shrink: 0;
  transition: background 0.15s, border-color 0.15s;
}

.rs-action-btn:hover:not(:disabled) {
  background: rgba(200, 169, 110, 0.22);
  border-color: rgba(200, 169, 110, 0.65);
}

.rs-action-btn:disabled {
  opacity: 0.48;
  border-color: var(--bd);
  background: var(--bg-raise);
  color: var(--tx-faint);
  cursor: not-allowed;
}

.rs-stage-pill {
  display: inline-flex;
  align-items: center;
  height: 24px;
  padding: 0 9px;
  border-radius: 999px;
  font-size: 11px;
  background: rgba(200, 169, 110, 0.14);
  color: var(--ac-bright);
  border: 1px solid rgba(200, 169, 110, 0.3);
  flex-shrink: 0;
  transition: background 0.15s;
}

.rs-stage-pill:hover:not(:disabled) {
  background: rgba(200, 169, 110, 0.22);
}

.rs-stage-pill.live {
  background: rgba(94, 196, 122, 0.14);
  border-color: rgba(94, 196, 122, 0.3);
  color: var(--ok);
  cursor: default;
}

.plan-bar {
  position: relative;
  display: flex;
  gap: 2px;
  height: 6px;
  border-radius: 3px;
  background: #1a1a1a;
}

.seg {
  flex: 1 1 0;
  border-radius: 2px;
}

.seg.pour {
  background: #6f5c3b;
}

.seg.pour.done {
  background: var(--ac);
}

.seg.pause {
  background: repeating-linear-gradient(135deg, #2b2b2b 0 3px, #1b1b1b 3px 5px);
}

.playhead {
  position: absolute;
  top: -3px;
  left: 0;
  display: none;
  width: 2px;
  height: 12px;
  border-radius: 1px;
  background: var(--tx);
  box-shadow: 0 0 8px rgba(240, 236, 228, 0.45);
  transform: translateX(-1px);
  transition: left 0.1s linear;
}

.plan-bar.active .playhead {
  display: block;
}

.rs-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.rs-chip {
  max-width: 100%;
  padding: 2px 8px;
  border-radius: 5px;
  border: 1px solid #282828;
  background: #1b1b1b;
  font-size: 11px;
  color: var(--tx-2);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  transition: border-color 0.15s, color 0.15s;
}

.rs-chip:hover:not(:disabled) {
  border-color: rgba(200, 169, 110, 0.45);
  color: var(--tx);
}

.rs-chip.empty {
  border-style: dashed;
  background: transparent;
  color: var(--tx-faint);
}

.rs-chip:disabled {
  cursor: default;
  opacity: 0.78;
}

.rs-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-top: 8px;
  border-top: 1px solid #1e1e1e;
}

.rs-scale-note {
  font-size: 11px;
  color: var(--tx-faint);
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rs-scale-note.active {
  color: var(--ac);
}

.rs-weigh-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 8px;
  border-radius: 5px;
  border: 1px solid #353535;
  background: #1a1a1a;
  color: var(--ac-bright);
  font-size: 11px;
  flex-shrink: 0;
  transition: border-color 0.15s, background 0.15s;
}

.rs-weigh-btn:hover {
  border-color: rgba(200, 169, 110, 0.55);
  background: rgba(200, 169, 110, 0.1);
}
</style>
