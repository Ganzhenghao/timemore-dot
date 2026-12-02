<script setup lang="ts">
/**
 * 提词导览视图底部：计划阶段总览卡（每步一张）。
 * 已完成段显示实际达成与偏差，当前段高亮，其余置灰待执行。
 */
import { computed } from 'vue'
import {
  formatClock,
  idealFlowGps,
  stepIncG,
  stepLevelG,
  weightAt,
  type PlanStep,
} from '../core/planModel'
import type { SessionSample } from '../core/brewSession'

const props = defineProps<{
  steps: PlanStep[]
  samples: SessionSample[]
  current: PlanStep | null
  done: boolean
  elapsedS: number
}>()

interface StepCard {
  step: PlanStep
  index: number
  isDone: boolean
  isActive: boolean
  main: string
  sub: string
  achievedG: number | null
  deltaG: number | null
}

const cards = computed<StepCard[]>(() =>
  props.steps.map((step, index) => {
    const isDone = props.elapsedS >= step.endS
    const isActive = !props.done && props.current === step
    const achievedG = isDone ? weightAt(props.samples, step.endS * 1000) : null
    const deltaG =
      isDone && achievedG != null && step.type === 'pour' && step.targetG != null
        ? achievedG - step.targetG
        : null
    const main = step.type === 'pour' ? `${step.targetG}g` : `${step.endS - step.startS}s`
    const sub =
      step.type === 'pour'
        ? `+${stepIncG(props.steps, step).toFixed(1)}g · ${idealFlowGps(props.steps, step).toFixed(1)} g/s`
        : `保持 ${stepLevelG(props.steps, step)}g`
    return { step, index, isDone, isActive, main, sub, achievedG, deltaG }
  }),
)

const doneCount = computed(() => cards.value.filter((c) => c.isDone).length)
</script>

<template>
  <div class="steps-strip">
    <div class="strip-head">
      <span>计划阶段总览</span>
      <span class="num">已完成 {{ doneCount }}/{{ steps.length }} 步</span>
    </div>
    <div class="grid">
      <div
        v-for="c in cards"
        :key="c.index"
        class="card"
        :class="[c.step.type, { done: c.isDone, active: c.isActive }]"
        :title="`${c.step.label ?? (c.step.type === 'pour' ? '注水' : '停顿')} · ${formatClock(c.step.startS)}–${formatClock(c.step.endS)}`"
      >
        <div class="card-top num">
          <span>{{ c.isDone ? '✓' : String(c.index + 1).padStart(2, '0') }}</span>
          <span>{{ c.step.type === 'pour' ? '注水' : '停顿' }}</span>
        </div>
        <div class="card-name">{{ c.step.label ?? (c.step.type === 'pour' ? '注水' : '停顿') }}</div>
        <div class="card-main num">{{ c.main }}</div>
        <div class="card-sub num">{{ c.sub }}</div>
        <div class="card-foot num">
          <span>{{ formatClock(c.step.startS) }}–{{ formatClock(c.step.endS) }}</span>
          <span v-if="c.deltaG != null" class="foot-delta" :class="c.deltaG >= 0 ? 'pos' : 'neg'">
            {{ c.deltaG >= 0 ? '+' : '' }}{{ c.deltaG.toFixed(1) }}
          </span>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.steps-strip {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.strip-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12px;
  color: var(--tx-mute);
}

.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(148px, 1fr));
  gap: 8px;
}

.card {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 10px 10px 9px;
  background: var(--bg-soft);
  border: 1px solid var(--bd);
  border-radius: 7px;
  transition: border-color 0.15s, background 0.15s;
}

.card.active {
  border-color: var(--ac);
  background: linear-gradient(180deg, rgba(200, 169, 110, 0.12), rgba(200, 169, 110, 0.03));
}

.card.active.pause {
  border-color: var(--info);
  background: linear-gradient(180deg, rgba(122, 207, 224, 0.12), rgba(122, 207, 224, 0.03));
}

.card.done {
  border-color: #252c26;
  background: #121513;
}

.card-top {
  display: flex;
  justify-content: space-between;
  font-size: 11px;
  color: var(--tx-faint);
}

.card.active .card-top {
  color: var(--ac-bright);
}

.card.active.pause .card-top {
  color: var(--info);
}

.card.done .card-top {
  color: var(--ok);
}

.card-name {
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.card-main {
  font-size: 15px;
}

.card-sub {
  font-size: 11px;
  color: var(--tx-mute);
}

.card-foot {
  display: flex;
  justify-content: space-between;
  margin-top: auto;
  padding-top: 4px;
  border-top: 1px solid rgba(255, 255, 255, 0.05);
  font-size: 11px;
  color: var(--tx-faint);
}

.foot-delta.pos {
  color: var(--warn);
}

.foot-delta.neg {
  color: var(--info);
}
</style>
