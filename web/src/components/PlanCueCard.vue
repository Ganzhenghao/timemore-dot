<script setup lang="ts">
/**
 * 提词导览视图顶部执行提词卡：当前阶段、本段倒计时与进度、
 * 实际/目标偏差、下一步预告。冲煮未绑定时由父级隐藏。
 * 间隙（步骤间空档）与完成态均有独立文案。
 */
import { computed } from 'vue'
import { formatClock, idealFlowGps, stepIncG, stepLevelG, type PlanStep } from '../core/planModel'

const props = defineProps<{
  steps: PlanStep[]
  current: PlanStep | null
  next: PlanStep | null
  done: boolean
  /** 已进行秒数 */
  elapsedS: number
  /** 当前实际注水量 g */
  waterG: number
  /** 当前时刻计划目标 g */
  targetG: number
  /** 实际 - 目标 g */
  deltaG: number
  /** 计划总时长 s */
  totalS: number
}>()

type Kind = 'pour' | 'pause' | 'gap' | 'done'

const kind = computed<Kind>(() => {
  if (props.done) return 'done'
  if (props.current) return props.current.type === 'pour' ? 'pour' : 'pause'
  return 'gap'
})

/** 间隙起止（取下一步骤的前一步末端为间隙起点） */
const gapRange = computed(() => {
  if (kind.value !== 'gap' || !props.next) return null
  const idx = props.steps.indexOf(props.next)
  const prevEnd = idx > 0 ? props.steps[idx - 1]!.endS : 0
  return { startS: prevEnd, endS: props.next.startS }
})

const remainS = computed(() => {
  if (props.done) return 0
  if (kind.value === 'gap') return props.next ? Math.max(0, props.next.startS - props.elapsedS) : 0
  return props.current ? Math.max(0, props.current.endS - props.elapsedS) : 0
})

const pct = computed(() => {
  if (props.done) return 100
  const seg =
    kind.value === 'gap' ? gapRange.value : props.current ? { startS: props.current.startS, endS: props.current.endS } : null
  if (!seg || seg.endS <= seg.startS) return 0
  return Math.min(100, Math.max(0, ((props.elapsedS - seg.startS) / (seg.endS - seg.startS)) * 100))
})

const tagText = computed(() => {
  switch (kind.value) {
    case 'pour':
      return '注水阶段'
    case 'pause':
      return '停顿 / 闷蒸'
    case 'gap':
      return '阶段间隙'
    default:
      return '计划已完成'
  }
})

const stageName = computed(() => {
  if (props.done) return '萃取完成'
  if (kind.value === 'gap') return '等待下一阶段'
  return props.current?.label ?? ''
})

const stageTime = computed(() => {
  if (props.done) return `${formatClock(0)} – ${formatClock(props.totalS)}`
  if (kind.value === 'gap') return props.next ? `下一阶段 ${formatClock(props.next.startS)} 开始` : ''
  return props.current ? `${formatClock(props.current.startS)} – ${formatClock(props.current.endS)}` : ''
})

const cdLabel = computed(() => {
  if (props.done) return '总耗时'
  return kind.value === 'gap' ? '下一阶段还有' : '本段剩余'
})

const cdText = computed(() => {
  if (props.done) return formatClock(props.totalS)
  return `${remainS.value.toFixed(1)}s`
})

const deltaClass = computed(() => (Math.abs(props.deltaG) <= 2.5 ? 'ok' : props.deltaG > 0 ? 'pos' : 'neg'))
const deltaText = computed(() => `${props.deltaG >= 0 ? '+' : ''}${props.deltaG.toFixed(1)}g`)

/** 计划最终注水目标（最后一个注水步骤） */
const totalTargetG = computed(() => {
  for (let i = props.steps.length - 1; i >= 0; i--) {
    const s = props.steps[i]!
    if (s.type === 'pour' && s.targetG != null) return s.targetG
  }
  return 0
})

const waterHint = computed(() => {
  if (props.done) return `目标总量 ${totalTargetG.value}g · 偏差 ${deltaText.value}`
  if (kind.value === 'gap') return props.next ? `维持现状，${props.next.label}即将开始` : ''
  const cur = props.current!
  if (cur.type === 'pour') {
    const left = Math.max(0, (cur.targetG ?? 0) - props.waterG)
    return `本段还需 +${left.toFixed(1)}g → ${cur.targetG}g · 建议 ${idealFlowGps(props.steps, cur).toFixed(1)} g/s`
  }
  return `维持水量 ${stepLevelG(props.steps, cur)}g，等待液面下滤`
})

const nextK = computed(() => {
  if (props.done) return '状态'
  if (props.next) return `下一步 · ${formatClock(props.next.startS)} 开始`
  return '下一步'
})

const nextTitle = computed(() => {
  if (props.done) return '可停止并保存记录'
  return props.next ? props.next.label : '完成冲煮'
})

const nextMeta = computed(() => {
  if (props.done) return '点击左栏「停止并保存」结束本杯'
  if (props.next) {
    const n = props.next
    if (n.type === 'pour') {
      return `注至 ${n.targetG}g (+${stepIncG(props.steps, n).toFixed(1)}g) · 建议 ${idealFlowGps(props.steps, n).toFixed(1)} g/s`
    }
    return `停顿 ${n.endS - n.startS}s · 维持 ${stepLevelG(props.steps, n)}g`
  }
  return `目标总量 ${totalTargetG.value}g`
})
</script>

<template>
  <div class="cue" :class="`is-${kind}`" aria-label="当前执行提词">
    <div class="cue-stage">
      <span class="tag">{{ tagText }}</span>
      <div class="stage-name">{{ stageName }}</div>
      <div class="stage-time num">{{ stageTime }}</div>
    </div>

    <div class="cue-cd">
      <div class="cue-k">{{ cdLabel }}</div>
      <div class="cd-val num">{{ cdText }}</div>
      <div class="rail" aria-hidden="true"><i :style="{ width: `${pct}%` }"></i></div>
    </div>

    <div class="cue-div">
      <span class="cue-k">实际 / 当前目标</span>
      <div class="w-row num">
        <span class="w-act">{{ waterG.toFixed(1) }}g</span>
        <span class="w-tgt">/ {{ targetG.toFixed(1) }}g</span>
        <span class="delta num" :class="deltaClass">{{ deltaText }}</span>
      </div>
      <div class="w-sub num">{{ waterHint }}</div>
    </div>

    <div class="cue-div">
      <span class="cue-k">{{ nextK }}</span>
      <div class="next-title">{{ nextTitle }}</div>
      <div class="next-meta num">{{ nextMeta }}</div>
    </div>
  </div>
</template>

<style scoped>
.cue {
  display: grid;
  grid-template-columns: minmax(130px, 1.05fr) minmax(110px, 0.85fr) minmax(180px, 1.15fr) minmax(150px, 1fr);
  gap: 14px;
  align-items: center;
  padding: 13px 16px;
  background: var(--bg-soft);
  border: 1px solid var(--bd);
  border-left: 3px solid var(--ac);
  border-radius: 8px;
}

.cue.is-pause {
  border-left-color: var(--info);
}

.cue.is-gap {
  border-left-color: var(--info);
}

.cue.is-done {
  border-left-color: var(--ok);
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

.is-pause .tag,
.is-gap .tag {
  background: rgba(122, 207, 224, 0.13);
  color: var(--info);
}

.is-done .tag {
  background: rgba(94, 196, 122, 0.14);
  color: var(--ok);
}

.stage-name {
  margin-top: 5px;
  font-size: 19px;
  font-weight: 500;
  line-height: 1.25;
}

.stage-time {
  margin-top: 2px;
  font-size: 12px;
  color: var(--tx-mute);
}

.cue-k {
  font-size: 11px;
  color: var(--tx-mute);
}

.cd-val {
  margin: 3px 0 5px;
  font-size: 26px;
  line-height: 1.1;
  color: var(--ac-bright);
}

.is-pause .cd-val,
.is-gap .cd-val {
  color: var(--info);
}

.is-done .cd-val {
  color: var(--ok);
}

.rail {
  height: 4px;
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

.is-pause .rail i,
.is-gap .rail i {
  background: var(--info);
}

.is-done .rail i {
  background: var(--ok);
}

.cue-div {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding-left: 14px;
  border-left: 1px solid var(--bd);
}

.w-row {
  display: flex;
  align-items: baseline;
  gap: 6px;
  flex-wrap: wrap;
}

.w-act {
  font-size: 20px;
}

.w-tgt {
  font-size: 13px;
  color: var(--tx-mute);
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

.w-sub {
  font-size: 12px;
  color: var(--tx-2);
}

.next-title {
  font-size: 13px;
  font-weight: 500;
  color: var(--tx);
}

.next-meta {
  font-size: 12px;
  color: var(--tx-mute);
}

@media (max-width: 1100px) {
  .cue {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .cue-div {
    padding-left: 0;
    padding-top: 8px;
    border-left: 0;
    border-top: 1px solid var(--bd);
  }
}
</style>
