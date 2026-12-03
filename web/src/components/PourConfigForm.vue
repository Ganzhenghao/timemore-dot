<script setup lang="ts">
/**
 * 手冲计划选择与参数配置表单：
 * 通过 layout="drawer"（方案 A 轻抽屉）与 layout="stage"（方案 B 双态工作台）复用全部业务逻辑。
 */
import { computed } from 'vue'
import type { BrewPlanRow } from '../api/client'
import { effectiveSteps, formatClock, type BrewPlan } from '../core/planModel'
import type { BrewMeta } from '../core/brewSession'
import {
  DOSE_PRESETS,
  DRIPPER_PRESETS,
  beanPresetOptions,
  buildPlanTimeline,
  buildScaleSummary,
  buildScaledPourRows,
} from '../core/pourConfig'
import ToggleSwitch from './ToggleSwitch.vue'

const props = defineProps<{
  layout: 'drawer' | 'stage'
  plans: BrewPlanRow[]
  selectedPlanId: number | null
  coffeeWeight: number | null
  scaleTarget: boolean
  brewMeta: BrewMeta
  recentBeans: string[]
  liveWeightG: number
  disabled?: boolean
}>()

const emit = defineEmits<{
  'update:selectedPlanId': [id: number | null]
  'update:scaleTarget': [enabled: boolean]
  updateCoffee: [weight: number | null]
  weighCoffee: []
  commitBean: [beanName: string]
}>()

const selectedPlan = computed<BrewPlan | null>(() => {
  if (props.selectedPlanId == null) return null
  return props.plans.find((p) => p.id === props.selectedPlanId) ?? null
})

const scaleSummary = computed(() =>
  buildScaleSummary(selectedPlan.value, props.coffeeWeight, props.scaleTarget),
)

const pourRows = computed(() =>
  buildScaledPourRows(selectedPlan.value, props.coffeeWeight, props.scaleTarget),
)

const beanPresets = computed(() => beanPresetOptions(props.recentBeans, 4))

const coffeeText = computed(() => (props.coffeeWeight == null ? '' : String(props.coffeeWeight)))

const scaleModel = computed({
  get: () => props.scaleTarget,
  set: (v: boolean) => emit('update:scaleTarget', v),
})

function planCardMeta(plan: BrewPlan): {
  segs: ReturnType<typeof buildPlanTimeline>
  targetG: number
  ratioText: string
  metaLine: string
} {
  const eff = effectiveSteps(plan, props.coffeeWeight, props.scaleTarget)
  const segs = buildPlanTimeline(eff)
  const targetG = segs?.targetG ?? 0
  const baseRatio =
    plan.ratio != null && plan.ratio > 0
      ? `1:${plan.ratio}`
      : plan.coffeeWeight && targetG > 0
        ? `1:${(targetG / plan.coffeeWeight).toFixed(1)}`
        : ''
  const parts: string[] = []
  if (plan.coffeeWeight) parts.push(`基准 ${plan.coffeeWeight}g`)
  if (segs) {
    parts.push(`${segs.pours} 段`)
    parts.push(formatClock(segs.totalS))
    parts.push(`→ ${targetG}g`)
  }
  return { segs, targetG, ratioText: baseRatio, metaLine: parts.join(' · ') }
}

function onDoseInput(e: Event): void {
  const raw = (e.target as HTMLInputElement).value.trim()
  if (!raw) {
    emit('updateCoffee', null)
    return
  }
  const n = Number(raw)
  if (Number.isFinite(n) && n > 0 && n <= 200) {
    emit('updateCoffee', Math.round(n * 10) / 10)
  }
}

function setPresetDose(g: number): void {
  emit('updateCoffee', g)
}

function onWaterTempInput(e: Event): void {
  const raw = (e.target as HTMLInputElement).value.trim()
  if (!raw) {
    props.brewMeta.waterTemp = null
    return
  }
  const n = Number(raw)
  if (Number.isFinite(n) && n >= 0 && n <= 100) {
    props.brewMeta.waterTemp = Math.round(n * 10) / 10
  }
}

function stepWaterTemp(delta: number): void {
  const cur = props.brewMeta.waterTemp ?? 92
  const next = Math.max(0, Math.min(100, Math.round((cur + delta) * 10) / 10))
  props.brewMeta.waterTemp = next
}

function selectBeanPreset(bean: string): void {
  props.brewMeta.beanName = bean
  emit('commitBean', bean)
}

function toggleDripperPreset(dripper: string): void {
  props.brewMeta.dripper = props.brewMeta.dripper.trim() === dripper ? '' : dripper
}

function onBeanBlur(): void {
  if (props.brewMeta.beanName.trim()) {
    emit('commitBean', props.brewMeta.beanName.trim())
  }
}
</script>

<template>
  <div class="cfg-form" :class="`layout-${layout}`">
    <!-- 1. 可视化计划选择卡片 -->
    <section class="cfg-section" aria-label="选择冲煮计划">
      <div class="sec-head">
        <span class="sec-title">1. 选择冲煮计划</span>
        <span class="sec-hint">点击切换，即时重算目标水量与曲线</span>
      </div>

      <div class="plan-grid">
        <button
          v-for="p in plans"
          :key="p.id"
          type="button"
          class="plan-card"
          :class="{ selected: selectedPlanId === p.id }"
          :disabled="disabled"
          @click="emit('update:selectedPlanId', p.id)"
        >
          <div class="pc-top">
            <span class="pc-name">{{ p.name }}</span>
            <span v-if="planCardMeta(p).ratioText" class="pc-badge num">
              {{ planCardMeta(p).ratioText }}
            </span>
          </div>
          <div class="pc-meta num">{{ planCardMeta(p).metaLine }}</div>
          <div v-if="planCardMeta(p).segs" class="mini-bar" aria-hidden="true">
            <span
              v-for="(seg, idx) in planCardMeta(p).segs!.segs"
              :key="idx"
              class="mini-seg"
              :class="seg.type"
              :style="{ flexGrow: seg.endS - seg.startS }"
            ></span>
          </div>
        </button>

        <!-- 自由冲煮选项 -->
        <button
          type="button"
          class="plan-card free-card"
          :class="{ selected: selectedPlanId == null }"
          :disabled="disabled"
          @click="emit('update:selectedPlanId', null)"
        >
          <div class="pc-top">
            <span class="pc-name">自由冲煮</span>
            <span class="pc-badge">无计划</span>
          </div>
          <div class="pc-meta">仅计时与实时记录重量、流速曲线</div>
          <div class="mini-bar" aria-hidden="true"><span class="mini-seg free"></span></div>
        </button>
      </div>
    </section>

    <!-- 2 & 3：工作台模式并排双列，抽屉模式纵向排布 -->
    <div class="cfg-lower">
      <!-- 2. 咖啡粉量与动态换算 -->
      <section class="cfg-panel" aria-label="咖啡粉量与动态换算">
        <div class="sec-head">
          <span class="sec-title">2. 咖啡粉量与动态换算</span>
          <button
            type="button"
            class="weigh-btn"
            :disabled="disabled"
            title="将秤上当前重量记录为咖啡粉量并去皮"
            @click="emit('weighCoffee')"
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M12 3v3M7 21h10M5 8h14l-2 9H7L5 8z" />
            </svg>
            <span class="num">
              {{ liveWeightG > 0.05 ? `读取秤上 ${liveWeightG.toFixed(1)}g 并去皮` : '设为当前重量并去皮' }}
            </span>
          </button>
        </div>

        <div class="dose-row">
          <div class="dose-input-wrap">
            <input
              class="dose-input num"
              type="text"
              inputmode="decimal"
              :value="coffeeText"
              placeholder="粉量"
              aria-label="咖啡粉克重"
              :disabled="disabled"
              @change="onDoseInput"
            />
            <span class="dose-unit">g</span>
          </div>

          <button
            v-for="g in DOSE_PRESETS"
            :key="g"
            type="button"
            class="preset-btn num"
            :class="{ on: coffeeWeight === g }"
            :disabled="disabled"
            @click="setPresetDose(g)"
          >
            {{ g }}g
          </button>

          <button
            v-if="coffeeWeight != null"
            type="button"
            class="clear-btn"
            :disabled="disabled"
            @click="emit('updateCoffee', null)"
          >
            清除
          </button>
        </div>

        <div class="scale-row">
          <ToggleSwitch v-model="scaleModel" label="按实际粉量等比换算各段注水目标" :disabled="disabled" />
        </div>

        <div class="scale-banner num" :class="{ active: scaleSummary.active }">
          <template v-if="scaleSummary.active && selectedPlan?.coffeeWeight">
            <span>粉量 {{ selectedPlan.coffeeWeight }}g → {{ coffeeWeight }}g</span>
            <span>
              总注水 {{ scaleSummary.origTotalG }}g →
              <strong>{{ scaleSummary.effectiveTotalG }}g</strong>
            </span>
          </template>
          <span v-else>{{ scaleSummary.text }}</span>
        </div>

        <!-- 分段注水换算对比明细表 -->
        <div v-if="pourRows.length" class="step-table" aria-label="各段注水目标明细">
          <div v-for="row in pourRows" :key="row.index" class="step-row">
            <span class="step-time num">{{ formatClock(row.startS) }}–{{ formatClock(row.endS) }}</span>
            <span class="step-label">{{ row.label }}</span>
            <span class="step-val num">
              <span v-if="row.scaled" class="step-orig">{{ row.origTargetG }}g</span>
              <strong :class="{ hl: row.scaled }">{{ row.effectiveTargetG }}g</strong>
            </span>
          </div>
        </div>
      </section>

      <!-- 3. 风味与器具参数 -->
      <section class="cfg-panel" aria-label="风味与器具参数">
        <div class="sec-head">
          <span class="sec-title">3. 风味与器具参数</span>
          <span class="sec-hint">自动记忆并随冲煮记录保存</span>
        </div>

        <div class="meta-grid">
          <div class="field field-full">
            <label class="field-label" :for="`bean-input-${layout}`">咖啡豆名</label>
            <input
              :id="`bean-input-${layout}`"
              v-model="brewMeta.beanName"
              class="text-input"
              type="text"
              maxlength="64"
              placeholder="如：埃塞俄比亚 耶加雪菲 水洗"
              :disabled="disabled"
              @blur="onBeanBlur"
            />
            <div class="chip-group">
              <button
                v-for="b in beanPresets"
                :key="b"
                type="button"
                class="chip-btn"
                :class="{ on: brewMeta.beanName.trim() === b }"
                :disabled="disabled"
                @click="selectBeanPreset(b)"
              >
                {{ b }}
              </button>
            </div>
          </div>

          <div class="field">
            <label class="field-label" :for="`grind-input-${layout}`">研磨度</label>
            <input
              :id="`grind-input-${layout}`"
              v-model="brewMeta.grindSetting"
              class="text-input"
              type="text"
              maxlength="32"
              placeholder="如：C40 24格"
              :disabled="disabled"
            />
          </div>

          <div class="field">
            <label class="field-label" :for="`temp-input-${layout}`">水温 (°C)</label>
            <div class="stepper">
              <button
                type="button"
                class="step-btn"
                aria-label="降低水温"
                :disabled="disabled"
                @click="stepWaterTemp(-1)"
              >
                −
              </button>
              <input
                :id="`temp-input-${layout}`"
                class="text-input num temp-input"
                type="text"
                inputmode="decimal"
                :value="brewMeta.waterTemp ?? ''"
                placeholder="92"
                :disabled="disabled"
                @change="onWaterTempInput"
              />
              <button
                type="button"
                class="step-btn"
                aria-label="升高水温"
                :disabled="disabled"
                @click="stepWaterTemp(1)"
              >
                +
              </button>
            </div>
          </div>

          <div class="field field-full">
            <label class="field-label" :for="`dripper-input-${layout}`">滤杯</label>
            <div class="chip-group">
              <button
                v-for="d in DRIPPER_PRESETS"
                :key="d"
                type="button"
                class="chip-btn"
                :class="{ on: brewMeta.dripper.trim() === d }"
                :disabled="disabled"
                @click="toggleDripperPreset(d)"
              >
                {{ d }}
              </button>
            </div>
            <input
              :id="`dripper-input-${layout}`"
              v-model="brewMeta.dripper"
              class="text-input"
              type="text"
              maxlength="32"
              placeholder="或输入自定义滤杯型号"
              :disabled="disabled"
            />
          </div>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.cfg-form {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.cfg-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.sec-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.sec-title {
  font-size: 11px;
  letter-spacing: 0.14em;
  color: var(--tx-mute);
  text-transform: uppercase;
}

.sec-hint {
  font-size: 11px;
  color: var(--tx-faint);
}

/* 计划网格：抽屉 2 列，工作台自适应多列横排 */
.plan-grid {
  display: grid;
  gap: 8px;
}

.layout-drawer .plan-grid {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.layout-stage .plan-grid {
  grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
}

.plan-card {
  text-align: left;
  padding: 10px 11px;
  border-radius: 7px;
  border: 1px solid var(--bd);
  background: var(--bg-soft);
  display: flex;
  flex-direction: column;
  gap: 6px;
  transition: border-color 0.15s, background 0.15s;
}

.plan-card:hover:not(:disabled) {
  border-color: var(--bd-strong);
  background: var(--bg-raise);
}

.plan-card.selected {
  border-color: var(--ac);
  background: rgba(200, 169, 110, 0.09);
}

.plan-card:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.pc-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.pc-name {
  font-size: 13px;
  font-weight: 500;
  color: var(--tx);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.pc-badge {
  padding: 1px 6px;
  border-radius: 4px;
  font-size: 11px;
  background: var(--bg-raise);
  border: 1px solid var(--bd);
  color: var(--tx-mute);
  flex-shrink: 0;
}

.plan-card.selected .pc-badge {
  border-color: rgba(200, 169, 110, 0.42);
  background: rgba(200, 169, 110, 0.15);
  color: var(--ac-bright);
}

.pc-meta {
  font-size: 11px;
  color: var(--tx-mute);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.mini-bar {
  display: flex;
  gap: 2px;
  height: 5px;
  border-radius: 3px;
  background: #1a1a1a;
  overflow: hidden;
}

.mini-seg {
  flex: 1 1 0;
  border-radius: 2px;
}

.mini-seg.pour {
  background: #8a7146;
}

.plan-card.selected .mini-seg.pour {
  background: var(--ac);
}

.mini-seg.pause {
  background: repeating-linear-gradient(135deg, #2d2d2d 0 3px, #1c1c1c 3px 5px);
}

.mini-seg.free {
  background: #252525;
}

/* 下半区布局：工作台双列，抽屉单列 */
.cfg-lower {
  display: grid;
  gap: 12px;
}

.layout-drawer .cfg-lower {
  grid-template-columns: 1fr;
}

.layout-stage .cfg-lower {
  grid-template-columns: minmax(0, 1.06fr) minmax(0, 0.94fr);
}

.cfg-panel {
  padding: 13px 14px;
  border-radius: 8px;
  border: 1px solid var(--bd);
  background: var(--bg-soft);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.weigh-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 9px;
  border-radius: 5px;
  border: 1px solid rgba(200, 169, 110, 0.36);
  background: rgba(200, 169, 110, 0.08);
  color: var(--ac-bright);
  font-size: 11px;
  transition: background 0.15s, border-color 0.15s;
}

.weigh-btn:hover:not(:disabled) {
  background: rgba(200, 169, 110, 0.18);
  border-color: rgba(200, 169, 110, 0.62);
}

.weigh-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.dose-row {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
}

.dose-input-wrap {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.dose-input {
  width: 78px;
  height: 32px;
  padding: 0 8px;
  border-radius: 6px;
  border: 1px solid var(--bd-strong);
  background: #101010;
  color: var(--tx);
  font-size: 15px;
  text-align: right;
}

.dose-input:focus {
  outline: none;
  border-color: var(--ac);
}

.dose-unit {
  font-size: 12px;
  color: var(--tx-mute);
}

.preset-btn {
  height: 28px;
  padding: 0 9px;
  border-radius: 5px;
  border: 1px solid var(--bd);
  background: var(--bg-raise);
  color: var(--tx-2);
  font-size: 12px;
  transition: border-color 0.15s, background 0.15s, color 0.15s;
}

.preset-btn:hover:not(:disabled) {
  border-color: var(--bd-strong);
  color: var(--tx);
}

.preset-btn.on {
  border-color: var(--ac);
  background: rgba(200, 169, 110, 0.15);
  color: var(--ac-bright);
}

.clear-btn {
  margin-left: auto;
  padding: 3px 7px;
  font-size: 11px;
  color: var(--tx-faint);
  border-radius: 4px;
}

.clear-btn:hover:not(:disabled) {
  color: var(--tx);
  background: var(--bg-raise);
}

.scale-row {
  padding: 7px 10px;
  border-radius: 6px;
  background: #111;
  border: 1px solid #222;
}

.scale-row :deep(.switch-row) {
  width: 100%;
  justify-content: space-between;
}

.scale-row :deep(.switch-label) {
  font-size: 12px;
  color: var(--tx-2);
}

.scale-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  padding: 7px 10px;
  border-radius: 6px;
  background: #111;
  border: 1px solid #232323;
  font-size: 12px;
  color: var(--tx-mute);
}

.scale-banner.active {
  background: rgba(200, 169, 110, 0.08);
  border-color: rgba(200, 169, 110, 0.28);
  color: var(--ac-bright);
}

.scale-banner strong {
  font-weight: 600;
}

/* 分段注水换算对比明细 */
.step-table {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.step-row {
  display: grid;
  grid-template-columns: 74px minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  padding: 5px 8px;
  border-radius: 5px;
  background: #101010;
  font-size: 11px;
}

.step-time {
  color: var(--tx-faint);
}

.step-label {
  color: var(--tx-2);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.step-val {
  display: inline-flex;
  align-items: baseline;
  gap: 5px;
  color: var(--tx);
}

.step-orig {
  color: var(--tx-faint);
  text-decoration: line-through;
}

.step-val strong {
  font-weight: 500;
}

.step-val strong.hl {
  color: var(--ac-bright);
}

/* 风味参数表单 */
.meta-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.field-full {
  grid-column: 1 / -1;
}

.field-label {
  font-size: 11px;
  color: var(--tx-mute);
}

.text-input {
  width: 100%;
  height: 32px;
  padding: 0 9px;
  border-radius: 6px;
  border: 1px solid var(--bd-strong);
  background: #101010;
  color: var(--tx);
  font-size: 12px;
}

.text-input:focus {
  outline: none;
  border-color: var(--ac);
}

.text-input:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.stepper {
  display: flex;
  align-items: center;
  gap: 4px;
}

.step-btn {
  width: 30px;
  height: 32px;
  border-radius: 6px;
  border: 1px solid var(--bd-strong);
  background: var(--bg-raise);
  color: var(--tx);
  font-size: 14px;
  flex-shrink: 0;
}

.step-btn:hover:not(:disabled) {
  border-color: var(--ac);
  color: var(--ac-bright);
}

.temp-input {
  text-align: center;
}

.chip-group {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.chip-btn {
  padding: 3px 9px;
  border-radius: 5px;
  border: 1px solid var(--bd);
  background: #121212;
  color: var(--tx-2);
  font-size: 11px;
  transition: border-color 0.15s, background 0.15s, color 0.15s;
}

.chip-btn:hover:not(:disabled) {
  border-color: var(--bd-strong);
  color: var(--tx);
}

.chip-btn.on {
  border-color: var(--ac);
  background: rgba(200, 169, 110, 0.15);
  color: var(--ac-bright);
}

@media (max-width: 960px) {
  .layout-stage .cfg-lower {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 560px) {
  .layout-drawer .plan-grid,
  .meta-grid {
    grid-template-columns: 1fr;
  }
}
</style>
