<script setup lang="ts">
/**
 * 分栏驾驶舱视图底部：左侧阶段执行表（每步目标/实际/偏差），
 * 右侧实时节奏仪表（注水偏差尺、流速指引、下一阶段预告）。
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
  next: PlanStep | null
  done: boolean
  elapsedS: number
  waterG: number
  targetG: number
  deltaG: number
  /** 平滑后实时流速 g/s */
  flowGps: number
}>()

interface TableRow {
  step: PlanStep
  isDone: boolean
  isActive: boolean
  incText: string
  totalText: string
  statusText: string
  statusDelta: number | null
}

const rows = computed<TableRow[]>(() =>
  props.steps.map((step) => {
    const isDone = props.elapsedS >= step.endS
    const isActive = !props.done && props.current === step
    const achievedG = isDone ? weightAt(props.samples, step.endS * 1000) : null
    let statusText = '待执行'
    let statusDelta: number | null = null
    if (isActive) {
      statusText = props.waterG.toFixed(1)
    } else if (isDone && achievedG != null) {
      statusText = `${achievedG.toFixed(1)}g`
      if (step.type === 'pour' && step.targetG != null) statusDelta = achievedG - step.targetG
    }
    return {
      step,
      isDone,
      isActive,
      incText: step.type === 'pour' ? `+${stepIncG(props.steps, step).toFixed(1)}g` : '—',
      totalText:
        step.type === 'pour' && step.targetG != null ? `${step.targetG}g` : `${stepLevelG(props.steps, step)}g`,
      statusText,
      statusDelta,
    }
  }),
)

const devClamped = computed(() => Math.max(-20, Math.min(20, props.deltaG)))
/** 偏差尺（±20g）从中心展开的条形 */
const devBar = computed(() => {
  const halfPct = (Math.abs(devClamped.value) / 20) * 50
  return {
    left: `${devClamped.value >= 0 ? 50 : 50 - halfPct}%`,
    width: `${Math.max(2, halfPct)}%`,
  }
})
const devKind = computed(() => (Math.abs(props.deltaG) <= 2.5 ? 'ok' : props.deltaG > 0 ? 'pos' : 'neg'))
const devLabel = computed(() => {
  if (Math.abs(props.deltaG) <= 2.5) return '精准跟线'
  return props.deltaG > 0 ? '注水偏快' : '注水偏慢'
})
const devText = computed(() => `${props.deltaG >= 0 ? '+' : ''}${props.deltaG.toFixed(1)}g`)

/** 流速指引：0–15 g/s 尺上的建议区间与实时游标 */
const FLOW_SCALE_MAX = 15
const idealFlow = computed(() => {
  if (props.done || !props.current) return 0
  return props.current.type === 'pour' ? idealFlowGps(props.steps, props.current) : 0
})
const flowZone = computed(() => {
  const ideal = idealFlow.value
  if (ideal <= 0) return { left: '0%', width: '7%' }
  const left = Math.max(0, ((ideal - 1.5) / FLOW_SCALE_MAX) * 100)
  const right = Math.min(100, ((ideal + 1.5) / FLOW_SCALE_MAX) * 100)
  return { left: `${left}%`, width: `${right - left}%` }
})
const flowPinPct = computed(() =>
  Math.min(100, (Math.max(0, props.flowGps) / FLOW_SCALE_MAX) * 100),
)
const flowIdealText = computed(() =>
  idealFlow.value > 0 ? `建议 ${idealFlow.value.toFixed(1)} g/s` : '停顿 · 0 g/s',
)

const nextAt = computed(() => {
  if (props.done) return '已完成'
  if (props.next) return `${Math.max(0, props.next.startS - props.elapsedS).toFixed(1)}s 后`
  return `${formatClock(0)}`
})
const nextMain = computed(() => {
  if (props.done) return '冲煮计划已完成'
  if (props.next) return `${props.next.label}（${formatClock(props.next.startS)}–${formatClock(props.next.endS)}）`
  return '结束整杯冲煮'
})
const nextSub = computed(() => {
  if (props.done) return `实测 ${props.waterG.toFixed(1)}g / 目标 ${props.targetG.toFixed(1)}g`
  if (props.next) {
    const n = props.next
    if (n.type === 'pour') {
      return `注水 +${stepIncG(props.steps, n).toFixed(1)}g 至 ${n.targetG}g · 建议 ${idealFlowGps(props.steps, n).toFixed(1)} g/s`
    }
    return `维持水量 ${stepLevelG(props.steps, n)}g，停顿 ${n.endS - n.startS}s`
  }
  return '移开滤杯，等待滴滤完成'
})
</script>

<template>
  <div class="split">
    <div class="panel">
      <div class="panel-head">
        <span>阶段执行表</span>
      </div>
      <table class="stage-table">
        <thead>
          <tr>
            <th>阶段</th>
            <th>时段</th>
            <th class="r">段注水</th>
            <th class="r">累计目标</th>
            <th class="r">实际 / 偏差</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in rows" :key="row.step.startS" :class="[row.step.type, { done: row.isDone, active: row.isActive }]">
            <td>{{ row.isDone ? '✓ ' : '' }}{{ row.step.label ?? (row.step.type === 'pour' ? '注水' : '停顿') }}</td>
            <td class="num">{{ formatClock(row.step.startS) }}–{{ formatClock(row.step.endS) }}</td>
            <td class="r num">{{ row.incText }}</td>
            <td class="r num">{{ row.totalText }}</td>
            <td class="r num">
              <template v-if="row.isActive"><strong>{{ row.statusText }}g</strong></template>
              <template v-else-if="row.isDone">
                {{ row.statusText }}
                <span v-if="row.statusDelta != null" class="delta" :class="row.statusDelta >= 0 ? 'pos' : 'neg'">
                  {{ row.statusDelta >= 0 ? '+' : '' }}{{ row.statusDelta.toFixed(1) }}
                </span>
              </template>
              <template v-else>—</template>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="panel">
      <div class="panel-head">
        <span>实时节奏仪表</span>
      </div>

      <div class="diag">
        <div class="diag-head">
          <span>注水量偏差</span>
          <span class="num" :class="`dev-${devKind}`">{{ devText }} · {{ devLabel }}</span>
        </div>
        <div class="meter">
          <i class="meter-center" aria-hidden="true"></i>
          <i class="meter-bar" :class="`dev-${devKind}`" :style="devBar" aria-hidden="true"></i>
        </div>
        <div class="meter-ticks num">
          <span>-20g 慢</span><span>0</span><span>+20g 快</span>
        </div>
      </div>

      <div class="diag">
        <div class="diag-head">
          <span>流速指引</span>
          <span class="num">{{ flowGps.toFixed(1) }} g/s</span>
        </div>
        <div class="meter">
          <i class="flow-zone" :style="flowZone" aria-hidden="true"></i>
          <i class="flow-pin" :style="{ left: `${flowPinPct}%` }" aria-hidden="true"></i>
        </div>
        <div class="meter-ticks num">
          <span>0</span><span>{{ flowIdealText }}</span><span>15 g/s</span>
        </div>
      </div>

      <div class="diag">
        <div class="diag-head">
          <span>下一阶段预告</span>
          <span class="num">{{ nextAt }}</span>
        </div>
        <div class="diag-main">{{ nextMain }}</div>
        <div class="diag-sub num">{{ nextSub }}</div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.split {
  display: grid;
  grid-template-columns: minmax(0, 1.38fr) minmax(250px, 1fr);
  gap: 13px;
}

.panel {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px 14px;
  background: var(--bg-soft);
  border: 1px solid var(--bd);
  border-radius: 8px;
  min-width: 0;
}

.panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12px;
  color: var(--tx-mute);
}

.stage-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
}

.stage-table th {
  padding: 0 6px 7px;
  border-bottom: 1px solid var(--bd);
  text-align: left;
  font-weight: 400;
  font-size: 11px;
  color: var(--tx-faint);
}

.stage-table th.r,
.stage-table td.r {
  text-align: right;
}

.stage-table tbody tr {
  border-bottom: 1px solid #1c1c1c;
  transition: background 0.12s;
}

.stage-table tbody tr:last-child {
  border-bottom: 0;
}

.stage-table tbody tr:hover {
  background: var(--bg-raise);
}

.stage-table tbody tr.active {
  background: rgba(200, 169, 110, 0.11);
}

.stage-table tbody tr.active.pause {
  background: rgba(122, 207, 224, 0.1);
}

.stage-table td {
  padding: 7px 6px;
  color: var(--tx-2);
  vertical-align: middle;
}

.stage-table tr.active td:first-child {
  color: var(--tx);
  font-weight: 500;
  box-shadow: inset 2px 0 0 var(--ac);
}

.stage-table tr.active.pause td:first-child {
  box-shadow: inset 2px 0 0 var(--info);
}

.stage-table tr.done td:first-child {
  color: var(--tx-mute);
}

.stage-table strong {
  color: var(--ac-bright);
  font-weight: 500;
}

.delta.pos {
  color: var(--warn);
}

.delta.neg {
  color: var(--info);
}

.diag {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 10px 12px;
  background: var(--bg-raise);
  border: 1px solid #242424;
  border-radius: 6px;
}

.diag-head {
  display: flex;
  justify-content: space-between;
  font-size: 11px;
  color: var(--tx-mute);
}

.dev-ok {
  color: var(--ok);
}

.dev-pos {
  color: var(--warn);
}

.dev-neg {
  color: var(--info);
}

.meter {
  position: relative;
  height: 10px;
  border-radius: 99px;
  background: #1c1c1c;
  overflow: hidden;
}

.meter-center {
  position: absolute;
  left: 50%;
  top: 0;
  bottom: 0;
  width: 1px;
  background: var(--bd-strong);
}

.meter-bar {
  position: absolute;
  top: 2px;
  bottom: 2px;
  border-radius: 99px;
  transition: left 0.15s, width 0.15s;
}

.meter-bar.dev-ok {
  background: var(--ok);
}

.meter-bar.dev-pos {
  background: var(--warn);
}

.meter-bar.dev-neg {
  background: var(--info);
}

.meter-ticks {
  display: flex;
  justify-content: space-between;
  font-size: 11px;
  color: var(--tx-faint);
}

.flow-zone {
  position: absolute;
  top: 0;
  bottom: 0;
  background: rgba(200, 169, 110, 0.25);
  transition: left 0.15s, width 0.15s;
}

.flow-pin {
  position: absolute;
  top: -1px;
  bottom: -1px;
  width: 3px;
  border-radius: 2px;
  background: var(--tx);
  transform: translateX(-1.5px);
  transition: left 0.15s;
}

.diag-main {
  font-size: 13px;
  font-weight: 500;
}

.diag-sub {
  font-size: 11px;
  color: var(--tx-mute);
}

@media (max-width: 900px) {
  .split {
    grid-template-columns: 1fr;
  }
}
</style>
