<script setup lang="ts">
/**
 * 手冲专注视图顶部：远距可读的动作指令提词（大字号倒计时 / 还需注水量）
 * 与紧邻 3 步的精简时间轴，曲线下移作辅助参照。
 */
import { computed } from 'vue'
import { formatClock, idealFlowGps, type PlanStep } from '../core/planModel'

const props = defineProps<{
  steps: PlanStep[]
  current: PlanStep | null
  next: PlanStep | null
  done: boolean
  elapsedS: number
  waterG: number
  targetG: number
  deltaG: number
  totalS: number
}>()

type Kind = 'pour' | 'pause' | 'gap' | 'done'

const kind = computed<Kind>(() => {
  if (props.done) return 'done'
  if (props.current) return props.current.type === 'pour' ? 'pour' : 'pause'
  return 'gap'
})

/** 以当前步骤为锚点取窗口（间隙时以「下一步的前一步」为锚） */
const anchorIdx = computed(() => {
  if (props.done) return props.steps.length - 1
  if (props.current) return props.steps.indexOf(props.current)
  if (props.next) return Math.max(0, props.steps.indexOf(props.next) - 1)
  return 0
})

const stepPosText = computed(() => `${Math.min(props.steps.length, anchorIdx.value + 1)} / ${props.steps.length}`)

const adjacent = computed<PlanStep[]>(() => {
  if (props.steps.length <= 3) return props.steps
  const start = Math.max(0, Math.min(props.steps.length - 3, anchorIdx.value - 1))
  return props.steps.slice(start, start + 3)
})

const tagText = computed(() => {
  if (props.done) return `第 ${props.steps.length} / ${props.steps.length} 步 · 已完成`
  if (kind.value === 'gap') return '阶段间隙'
  const cur = props.current!
  return `第 ${anchorIdx.value + 1} / ${props.steps.length} 步 · ${cur.label ?? (cur.type === 'pour' ? '注水' : '停顿')}`
})

const directive = computed(() => {
  if (props.done) return '冲煮计划已完成'
  if (kind.value === 'gap') return '阶段间隙，暂不注水'
  const cur = props.current!
  if (cur.type === 'pour') return `平稳注水至 ${cur.targetG} g`
  return cur.label === '闷蒸' ? '保持闷蒸，暂不注水' : '等待下滤，暂不注水'
})

const remainS = computed(() => {
  if (props.done) return 0
  if (kind.value === 'gap') return props.next ? Math.max(0, props.next.startS - props.elapsedS) : 0
  return props.current ? Math.max(0, props.current.endS - props.elapsedS) : 0
})

const cdLabel = computed(() => {
  if (props.done) return '总耗时'
  return kind.value === 'gap' ? '下一阶段还有' : '本段倒计时'
})

const cdText = computed(() => (props.done ? formatClock(props.totalS) : `${remainS.value.toFixed(1)}s`))

const cdSub = computed(() => {
  if (props.done) return '可停止并保存记录'
  if (kind.value === 'gap') return props.next ? `${props.next.label} ${formatClock(props.next.startS)} 开始` : ''
  const cur = props.current!
  return `${formatClock(cur.startS)} – ${formatClock(cur.endS)}`
})

const rightK = computed(() => {
  if (props.done) return '总注水量'
  if (kind.value === 'pour') return '本段还需注水'
  return '当前累计水量'
})

const rightText = computed(() => {
  if (props.done) return `${props.waterG.toFixed(1)}g`
  if (kind.value === 'pour') {
    const left = Math.max(0, (props.current?.targetG ?? 0) - props.waterG)
    return `+${left.toFixed(1)}g`
  }
  return `${props.waterG.toFixed(1)}g`
})

const rightSub = computed(() => {
  if (props.done) return `目标 ${props.targetG.toFixed(1)}g`
  if (kind.value === 'pour') {
    const cur = props.current!
    return `当前 ${props.waterG.toFixed(1)}g · 建议 ${idealFlowGps(props.steps, cur).toFixed(1)} g/s`
  }
  return `阶段目标 ${props.targetG.toFixed(1)}g`
})

const pct = computed(() => {
  if (props.done) return 100
  const seg = props.current
    ? { startS: props.current.startS, endS: props.current.endS }
    : props.next
      ? { startS: anchorEndBefore(), endS: props.next.startS }
      : null
  if (!seg || seg.endS <= seg.startS) return 0
  return Math.min(100, Math.max(0, ((props.elapsedS - seg.startS) / (seg.endS - seg.startS)) * 100))
})

/** 间隙起点：锚点步骤（下一步的前一步）末端 */
function anchorEndBefore(): number {
  return anchorIdx.value >= 0 && props.steps[anchorIdx.value] ? props.steps[anchorIdx.value]!.endS : 0
}

const deltaClass = computed(() => (Math.abs(props.deltaG) <= 2.5 ? 'ok' : props.deltaG > 0 ? 'pos' : 'neg'))
const deltaText = computed(() => `偏差 ${props.deltaG >= 0 ? '+' : ''}${props.deltaG.toFixed(1)}g`)
</script>

<template>
  <div class="hero">
    <div class="prompt" :class="`is-${kind}`" aria-label="当前动作指令">
      <div class="prompt-top">
        <span class="tag">{{ tagText }}</span>
        <span class="delta num" :class="deltaClass">{{ deltaText }}</span>
      </div>
      <div class="directive">{{ directive }}</div>

      <div class="big-row">
        <div>
          <div class="big-k">{{ cdLabel }}</div>
          <div class="big-num num">{{ cdText }}</div>
          <div class="big-sub num">{{ cdSub }}</div>
        </div>
        <div>
          <div class="big-k">{{ rightK }}</div>
          <div class="big-num num">{{ rightText }}</div>
          <div class="big-sub num">{{ rightSub }}</div>
        </div>
      </div>

      <div class="rail" aria-hidden="true"><i :style="{ width: `${pct}%` }"></i></div>
    </div>

    <div class="rail-panel">
      <div class="panel-head">
        <span>紧邻步骤</span>
        <span class="num">{{ stepPosText }}</span>
      </div>
      <div class="timeline">
        <div
          v-for="s in adjacent"
          :key="s.startS"
          class="node"
          :class="{ past: elapsedS >= s.endS, now: !done && current === s }"
        >
          <span class="dot" aria-hidden="true"></span>
          <div class="node-main">
            <div class="node-name">{{ s.label ?? (s.type === 'pour' ? '注水' : '停顿') }}</div>
            <div class="node-meta num">{{ formatClock(s.startS) }}–{{ formatClock(s.endS) }}</div>
          </div>
          <div class="node-right num">
            {{ s.type === 'pour' ? `${s.targetG}g` : `${s.endS - s.startS}s` }}
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.hero {
  display: grid;
  grid-template-columns: minmax(0, 1.38fr) minmax(235px, 0.92fr);
  gap: 13px;
}

.prompt {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 14px;
  padding: 18px 20px;
  background: linear-gradient(155deg, #171511 0%, #121212 68%);
  border: 1px solid rgba(200, 169, 110, 0.35);
  border-radius: 10px;
}

.prompt.is-pause,
.prompt.is-gap {
  background: linear-gradient(155deg, #101618 0%, #121212 68%);
  border-color: rgba(122, 207, 224, 0.35);
}

.prompt.is-done {
  background: linear-gradient(155deg, #101712 0%, #121212 68%);
  border-color: rgba(94, 196, 122, 0.35);
}

.prompt-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.tag {
  display: inline-flex;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 500;
  background: rgba(200, 169, 110, 0.14);
  color: var(--ac-bright);
}

.prompt.is-pause .tag,
.prompt.is-gap .tag {
  background: rgba(122, 207, 224, 0.13);
  color: var(--info);
}

.prompt.is-done .tag {
  background: rgba(94, 196, 122, 0.14);
  color: var(--ok);
}

.delta {
  padding: 2px 7px;
  border-radius: 4px;
  font-size: 11px;
}

.delta.ok {
  background: rgba(94, 196, 122, 0.14);
  color: var(--ok);
}

.delta.pos {
  background: rgba(224, 168, 68, 0.14);
  color: var(--warn);
}

.delta.neg {
  background: rgba(122, 207, 224, 0.13);
  color: var(--info);
}

.directive {
  margin-top: 8px;
  font-size: 26px;
  font-weight: 500;
  line-height: 1.2;
}

.big-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 14px;
  padding-top: 12px;
  border-top: 1px solid rgba(255, 255, 255, 0.06);
}

.big-k {
  font-size: 11px;
  color: var(--tx-mute);
}

.big-num {
  margin-top: 3px;
  font-size: 36px;
  line-height: 1.05;
  color: var(--ac-bright);
}

.prompt.is-pause .big-num,
.prompt.is-gap .big-num {
  color: var(--info);
}

.prompt.is-done .big-num {
  color: var(--ok);
}

.big-sub {
  margin-top: 4px;
  font-size: 12px;
  color: var(--tx-mute);
}

.rail {
  height: 6px;
  border-radius: 99px;
  background: #242424;
  overflow: hidden;
}

.rail i {
  display: block;
  height: 100%;
  border-radius: 99px;
  background: var(--ac);
  transition: width 0.15s linear;
}

.prompt.is-pause .rail i,
.prompt.is-gap .rail i {
  background: var(--info);
}

.prompt.is-done .rail i {
  background: var(--ok);
}

.rail-panel {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 13px 15px;
  background: var(--bg-soft);
  border: 1px solid var(--bd);
  border-radius: 10px;
}

.panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12px;
  color: var(--tx-mute);
}

.timeline {
  display: flex;
  flex-direction: column;
  gap: 8px;
  flex: 1;
  justify-content: center;
}

.node {
  display: grid;
  grid-template-columns: 18px minmax(0, 1fr) auto;
  align-items: center;
  gap: 10px;
  padding: 9px 11px;
  background: var(--bg-raise);
  border: 1px solid transparent;
  border-radius: 7px;
}

.node.past {
  opacity: 0.65;
}

.node.now {
  border-color: var(--ac);
  background: rgba(200, 169, 110, 0.1);
}

.node.now.pause {
  border-color: var(--info);
  background: rgba(122, 207, 224, 0.09);
}

.dot {
  width: 10px;
  height: 10px;
  margin: 0 auto;
  border: 2px solid var(--tx-faint);
  border-radius: 50%;
}

.node.past .dot {
  border-color: var(--ok);
  background: var(--ok);
}

.node.now .dot {
  border-color: var(--ac-bright);
  background: var(--ac-bright);
  box-shadow: 0 0 8px rgba(200, 169, 110, 0.28);
}

.node.now.pause .dot {
  border-color: var(--info);
  background: var(--info);
  box-shadow: 0 0 8px rgba(122, 207, 224, 0.45);
}

.node-name {
  font-size: 13px;
  font-weight: 500;
}

.node-meta {
  margin-top: 1px;
  font-size: 11px;
  color: var(--tx-mute);
}

.node-right {
  font-size: 13px;
  color: var(--tx-2);
}

@media (max-width: 900px) {
  .hero {
    grid-template-columns: 1fr;
  }
}
</style>
