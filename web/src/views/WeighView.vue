<script setup lang="ts">
/**
 * 称量视图：手冲工作台（计时/流速/粉水比/曲线/计划执行）。
 */
import { computed, onActivated, onBeforeUnmount, onDeactivated, ref, watch } from 'vue'
import { useDeviceStore } from '../stores/device'
import { useSessionStore } from '../stores/session'
import { usePlansStore } from '../stores/plans'
import { useToastStore } from '../stores/toast'
import { useAudioStore } from '../stores/audio'
import { useShortcutsStore } from '../stores/shortcuts'
import BrewChart from '../components/BrewChart.vue'
import ToggleSwitch from '../components/ToggleSwitch.vue'
import PlanCueCard from '../components/PlanCueCard.vue'
import PlanStepsGrid from '../components/PlanStepsGrid.vue'
import PlanCockpitPanels from '../components/PlanCockpitPanels.vue'
import PlanFocusHero from '../components/PlanFocusHero.vue'
import PourRecipeCard from '../components/PourRecipeCard.vue'
import PourConfigForm from '../components/PourConfigForm.vue'
import PourConfigDrawer from '../components/PourConfigDrawer.vue'
import type { ScaleSimulator } from '../ble/simulator'
import { ScaleConnectError } from '../ble/scaleClient'
import {
  effectiveSteps,
  formatClock,
  planDurationS,
  scaleFor,
  stepAt,
  targetCurve,
} from '../core/planModel'
import {
  POUR_CONFIG_MODE_STORAGE_KEY,
  parsePourConfigMode,
  type PourConfigMode,
} from '../core/pourConfig'
import {
  currentShortcutPlatform,
  formatShortcut,
  type ShortcutCommand,
} from '../core/shortcuts'
import { registerShortcutAction } from '../core/shortcutRuntime'

const device = useDeviceStore()
const session = useSessionStore()
const plans = usePlansStore()
const toast = useToastStore()
const audio = useAudioStore()
const shortcuts = useShortcutsStore()
const shortcutPlatform = currentShortcutPlatform()

function toggleAudio(): void {
  audio.enabled = !audio.enabled
  if (audio.enabled) audio.unlock()
}

// ── 连接 ─────────────────────────────────────────────────────────────
const connecting = ref(false)
/** 连接失败详情：常驻卡片展示（原始错误常缺少上下文，toast 会自动消失） */
const connectError = ref<{ message: string; hints: string[] } | null>(null)

async function connect(showAll = false): Promise<void> {
  connecting.value = true
  connectError.value = null
  try {
    await device.connectReal({ showAllDevices: showAll })
    toast.push('秤已连接', 'ok')
  } catch (e) {
    const msg = (e as Error).message ?? ''
    if (/cancel|取消/i.test(msg)) return
    if (e instanceof ScaleConnectError) {
      connectError.value = { message: e.message, hints: e.hints }
    } else {
      connectError.value = { message: `连接失败：${msg}`, hints: [] }
    }
  } finally {
    connecting.value = false
  }
}

/** 免选择器重试（设备引用仍持有，无需再弹选择框） */
async function retryConnect(): Promise<void> {
  connecting.value = true
  connectError.value = null
  try {
    await device.reconnect()
    toast.push('秤已连接', 'ok')
  } catch (e) {
    if (e instanceof ScaleConnectError) {
      connectError.value = { message: e.message, hints: e.hints }
    } else {
      connectError.value = { message: `重试失败：${(e as Error).message}`, hints: [] }
    }
  } finally {
    connecting.value = false
  }
}

async function connectSim(): Promise<void> {
  try {
    await device.connectSim()
    toast.push('仿真秤已启用', 'ok')
  } catch (e) {
    toast.push(`仿真启动失败: ${(e as Error).message}`, 'err')
  }
}

// ── 仿真控制 ─────────────────────────────────────────────────────────
const simPourRate = ref(0)
function applySimRate(): void {
  const s = device.ensureScale() as ScaleSimulator
  s.setPourRate(simPourRate.value)
}

function simPlayFullBrew(): void {
  const plan = session.selectedPlan ?? plans.list[0]
  if (!plan) {
    toast.push('请先创建冲煮计划', 'warn')
    return
  }
  const s = device.ensureScale() as ScaleSimulator
  // 按生效步骤（含粉量换算）生成注水脚本：速率 = 段注水量 / 段时长
  const steps = session.selectedPlan
    ? session.selectedSteps
    : effectiveSteps(plan, session.coffeeWeight, session.scaleTarget)
  const script: { rateGps: number; durMs: number }[] = []
  let prev = 0
  for (const st of steps) {
    if (st.type === 'pour') {
      const amount = (st.targetG ?? 0) - prev
      const durS = st.endS - st.startS
      if (amount > 0 && durS > 0) script.push({ rateGps: amount / durS, durMs: durS * 1000 })
      prev = st.targetG ?? prev
    }
  }
  s.playScript(script)
  toast.push(`仿真开始按「${plan.name}」注水`, 'info')
}

// ── 重量显示 ─────────────────────────────────────────────────────────
const weightText = computed(() => {
  const w = device.displayWeightG
  return (Math.abs(w) < 0.05 ? 0 : w).toFixed(1)
})
const weightClass = computed(() => {
  if (device.overload) return 'overload'
  if (Math.abs(device.displayWeightG) < 0.05) return 'zero'
  if (device.displayWeightG < 0) return 'neg'
  return ''
})

// ── 冲煮配方配置（方案 A 轻抽屉 / 方案 B 双态工作台可切换） ────────────
const autoHintOpen = ref(false)
const pourConfigMode = ref<PourConfigMode>(
  parsePourConfigMode(localStorage.getItem(POUR_CONFIG_MODE_STORAGE_KEY)),
)
const drawerOpen = ref(false)
const stageSubTab = ref<'config' | 'curve'>('config')

const canEditRecipe = computed(() => {
  const st = session.session.state
  return st === 'idle' || st === 'stopped'
})
const brewActive = computed(() => session.running || session.paused)

function setPourConfigMode(modeKey: PourConfigMode): void {
  pourConfigMode.value = modeKey
  localStorage.setItem(POUR_CONFIG_MODE_STORAGE_KEY, modeKey)
  if (modeKey === 'stage') {
    drawerOpen.value = false
    if (canEditRecipe.value) stageSubTab.value = 'config'
  }
}

function openRecipeConfig(): void {
  if (!canEditRecipe.value) return
  if (pourConfigMode.value === 'drawer') {
    drawerOpen.value = true
  } else {
    stageSubTab.value = 'config'
  }
}

function onUpdateCoffee(weight: number | null): void {
  if (weight == null) session.clearCoffee()
  else session.updateCoffee(weight)
}

// 进入预备/冲煮时自动收起抽屉；刚停止且有采样时停在曲线复盘，避免跳走打断查看
watch(
  () => session.session.state,
  (st, prev) => {
    if (st === 'arming' || st === 'armed' || st === 'running' || st === 'paused') {
      drawerOpen.value = false
    } else if (st === 'stopped' && (prev === 'running' || prev === 'paused') && session.session.samples.length > 0) {
      stageSubTab.value = 'curve'
    } else if (st === 'idle') {
      stageSubTab.value = 'config'
    }
  },
)

/** 方案 B 备冲态：右栏是否处于双态准备台头部（可自由在配方配置与曲线预览之间切换） */
const showStageHeader = computed(() => pourConfigMode.value === 'stage' && canEditRecipe.value)
/** 方案 B 当前右栏主区域是否显示宽屏配方配置面板 */
const showStageConfig = computed(() => showStageHeader.value && stageSubTab.value === 'config')

/** 只有当前冲煮确实绑定了选中的计划时才画进度，避免手动开始也显示计划进度 */
const planBound = computed(() => {
  const sel = session.selectedPlan
  const act = session.activePlan
  return !!sel && !!act && sel.id === act.id
})
const planProgressActive = computed(
  () => planBound.value && (session.running || session.paused || session.stopped),
)
const planElapsedS = computed(() => (planProgressActive.value ? session.elapsedMs / 1000 : 0))

const armProgress = computed(() => {
  if (!session.arming) return 1
  const total = session.session.config.armDelayMs
  return total > 0 ? Math.max(0, Math.min(1, session.armingRemainMs / total)) : 0
})

const primaryMain = computed(() => {
  const st = session.session.state
  if (st === 'arming') return `预备中 ${Math.max(1, session.armingCountdown)}`
  if (st === 'armed') return '等待注水'
  if (st === 'running') return '暂停'
  if (st === 'paused') return '继续'
  if (st === 'stopped') return '新的一杯'
  return session.autoStart ? '预备' : '开始计时'
})

const primarySub = computed(() => {
  const st = session.session.state
  if (st === 'arming' || st === 'armed') return '点击取消'
  if (st === 'running') return `已注水 ${session.waterG.toFixed(1)} g`
  if (st === 'paused') return `已暂停 ${session.timerText}`
  if (st === 'stopped') return session.autoStart ? '归零并重新预备' : '归零并立即计时'
  const plan = session.selectedPlan
  if (plan) return session.autoStart ? `${plan.name} · 3 秒后待注水` : `${plan.name} · 立即计时`
  if (session.autoStart) return '3 秒后待注水'
  const shortcut = formatShortcut(shortcuts.bindings.primaryAction, shortcutPlatform)
  return shortcut === '未设置' ? '立即开始' : `立即开始 · ${shortcut} 亦可`
})

const autoHintText = computed(() => {
  const shortcut = formatShortcut(shortcuts.bindings.primaryAction, shortcutPlatform)
  return shortcut === '未设置'
    ? '注水时自动开始计时。关闭后，可用主按钮开始。'
    : `注水时自动开始计时。关闭后，可用主按钮或 ${shortcut} 开始。`
})

const ratioText = computed(() => {
  const r = session.ratio
  return r == null || r <= 0 ? '—' : `1:${r.toFixed(1)}`
})

// 图表计划：开始后用激活计划（跟踪进度），未开始用选中计划（预览目标曲线）
// 与 session.planProgress 共用 activeSteps，保证 BrewChart 当前步骤引用一致
const chartPlan = computed(() => session.activePlan ?? session.selectedPlan)
const chartSteps = computed(() => {
  if (session.activePlan) return session.activeSteps
  if (session.selectedPlan) return session.selectedSteps
  return null
})
const chartTargetCurve = computed(() => {
  const steps = chartSteps.value
  return steps?.length ? targetCurve(steps) : null
})
const chartLegendText = computed(() => {
  const plan = chartPlan.value
  if (!plan) return '计划目标'
  const sc = scaleFor(plan, session.coffeeWeight, session.scaleTarget)
  if (sc == null || Math.abs(sc - 1) <= 1e-6) return '计划目标'
  return `计划目标（按 ${session.coffeeWeight}g 换算）`
})

// ── 右侧三视图（提词导览 / 分栏驾驶舱 / 手冲专注） ─────────────────────
type WeighViewMode = 'guide' | 'cockpit' | 'focus'
const WEIGH_VIEW_MODES: { key: WeighViewMode; label: string; icon: string }[] = [
  { key: 'guide', label: '提词导览', icon: 'M4 6h16M4 12h16M4 18h10' },
  { key: 'cockpit', label: '分栏驾驶舱', icon: 'M4 5h16v14H4z M12 5v14' },
  { key: 'focus', label: '手冲专注', icon: 'M4 9V4h5 M15 4h5v5 M20 15v5h-5 M9 20H4v-5' },
]

function readWeighView(): WeighViewMode {
  const v = localStorage.getItem('weighView')
  return v === 'cockpit' || v === 'focus' ? v : 'guide'
}

const weighView = ref<WeighViewMode>(readWeighView())
function setWeighView(k: WeighViewMode): void {
  weighView.value = k
  localStorage.setItem('weighView', k)
}

const showFlow = ref(localStorage.getItem('chartShowFlow') !== '0')
function toggleFlow(): void {
  showFlow.value = !showFlow.value
  localStorage.setItem('chartShowFlow', showFlow.value ? '1' : '0')
}

const viewSteps = computed(() => chartSteps.value ?? [])

/** 预览（未绑定激活计划）时固定 t=0，避免与自由冲煮的实际计时混叠 */
const viewElapsedS = computed(() => (session.activePlan ? session.elapsedMs / 1000 : 0))

/**
 * 三视图共用进度：冲煮中跟随激活计划；选中计划未开始时按 t=0 预览，
 * 让用户在开始前就能看到阶段结构与第一步指令。
 */
const viewProgress = computed(() => {
  if (session.activePlan) return session.planProgress
  const steps = session.selectedSteps
  if (!steps.length) return null
  const at = stepAt(steps, 0)
  return {
    current: at.current,
    next: at.next,
    done: at.done,
    targetG: 0,
    deltaG: 0,
    totalS: planDurationS(steps),
  }
})

/** 图表高度随视图调整：驾驶舱下方信息最重，专注模式图表退居辅助 */
const chartHeight = computed(() => {
  if (!chartPlan.value) return 420
  if (weighView.value === 'cockpit') return 320
  if (weighView.value === 'focus') return 275
  return 300
})

const chartHeadSub = computed(() => {
  const plan = chartPlan.value
  if (!plan) return '自由冲煮 · 无计划目标'
  const sc = scaleFor(plan, session.coffeeWeight, session.scaleTarget)
  if (sc != null && Math.abs(sc - 1) > 1e-6) return `${plan.name} · 按 ${session.coffeeWeight}g 换算`
  return plan.name
})

/** 驾驶舱图表上方的紧凑状态条 */
const stripInfo = computed(() => {
  const p = viewProgress.value
  if (!p) return null
  const kind = p.done ? 'done' : p.current ? p.current.type : 'gap'
  const label = p.done ? '冲煮计划已完成' : p.current?.label ?? '阶段间隙'
  const endS = p.done ? 0 : p.current ? p.current.endS : p.next?.startS ?? 0
  const timeText = p.done ? formatClock(p.totalS) : `剩余 ${Math.max(0, endS - viewElapsedS.value).toFixed(1)}s`
  return {
    kind,
    label,
    timeText,
    deltaClass: Math.abs(p.deltaG) <= 2.5 ? 'ok' : p.deltaG > 0 ? 'pos' : 'neg',
    deltaText: `${p.deltaG >= 0 ? '+' : ''}${p.deltaG.toFixed(1)}g`,
  }
})

let shortcutCleanups: (() => void)[] = []

function canCycleWeighView(): boolean {
  return !!chartPlan.value && !showStageConfig.value
}

function cycleWeighView(): void {
  if (!canCycleWeighView()) return
  const currentIndex = WEIGH_VIEW_MODES.findIndex((mode) => mode.key === weighView.value)
  const next = WEIGH_VIEW_MODES[(currentIndex + 1) % WEIGH_VIEW_MODES.length]
  if (next) setWeighView(next.key)
}

function primaryActionAvailable(): boolean {
  if (!device.isConnected) return false
  const state = session.session.state
  if (state === 'running' || state === 'paused' || state === 'arming' || state === 'armed') {
    return true
  }
  return device.unitReady
}

function tareAvailable(): boolean {
  return (
    device.isConnected &&
    device.unitReady &&
    !brewActive.value &&
    !session.arming &&
    !session.armed
  )
}

function setCoffeeAvailable(): boolean {
  const weight = device.displayWeightG
  return (
    canEditRecipe.value &&
    device.isConnected &&
    device.unitReady &&
    !device.overload &&
    Number.isFinite(weight) &&
    weight > 0.05
  )
}

function unregisterWeighShortcuts(): void {
  for (const cleanup of shortcutCleanups) cleanup()
  shortcutCleanups = []
}

function registerWeighShortcuts(): void {
  unregisterWeighShortcuts()
  const registrations: [ShortcutCommand, () => boolean, () => void | Promise<void>][] = [
    ['primaryAction', primaryActionAvailable, () => session.primaryAction()],
    ['stopAndSave', () => session.running || session.paused, () => session.stop()],
    ['cycleWeighView', canCycleWeighView, cycleWeighView],
    ['tare', tareAvailable, () => device.tare()],
    ['setCoffee', setCoffeeAvailable, () => session.setCoffee()],
  ]
  shortcutCleanups = registrations.map(([command, canRun, run]) =>
    registerShortcutAction(command, { canRun, run }),
  )
}

onActivated(registerWeighShortcuts)
onDeactivated(unregisterWeighShortcuts)
onBeforeUnmount(unregisterWeighShortcuts)
</script>

<template>
  <!-- 未连接：连接引导 -->
  <div v-if="!device.isConnected" class="connect-card">
    <div class="connect-inner">
      <svg width="44" height="44" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M12 3v3M7 21h10M5 8h14l-2 9H7L5 8z" stroke="var(--ac)" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
      <h1>连接电子秤</h1>
      <p>支持 Timemore DOT（TES017）· 桌面版 Chrome</p>

      <!-- 连接失败详情：常驻展示，含阶段、原始错误与排查建议 -->
      <div v-if="connectError" class="connect-error" role="alert">
        <div class="ce-head">
          <span class="ce-title">连接失败</span>
          <button class="ce-close" type="button" aria-label="关闭错误提示" @click="connectError = null">×</button>
        </div>
        <p class="ce-msg">{{ connectError.message }}</p>
        <ol v-if="connectError.hints.length" class="ce-hints">
          <li v-for="(h, i) in connectError.hints" :key="i">{{ h }}</li>
        </ol>
      </div>

      <div class="connect-actions">
        <button class="btn primary" :disabled="connecting" @click="connect(false)">
          {{ connecting ? '搜索中…' : '连接 DOT 秤' }}
        </button>
        <button v-if="device.hasSelectedDevice" class="btn" type="button" :disabled="connecting" @click="retryConnect()">
          {{ connecting ? '重连中…' : '重新连接已选择的秤' }}
        </button>
        <button class="btn" :disabled="connecting" @click="connect(true)">显示全部设备</button>
        <button class="btn ghost" :disabled="connecting" @click="connectSim()">启用仿真秤</button>
      </div>
      <p class="hint">搜索不到设备？长按秤上的蓝牙键进入广播模式后重试</p>
    </div>
  </div>

  <!-- 已连接 -->
  <div v-else class="weigh">
    <!-- 左栏：称量 -->
    <section class="pane scale-pane" aria-label="称量">
      <div class="weight-block">
        <div class="weight-label">重量</div>
        <div class="weight-value num" :class="weightClass">{{ weightText }}</div>
        <div class="weight-unit">{{ device.unit === 0 ? 'g' : 'oz' }}</div>
        <div v-if="device.overload" class="overload-tip">过载</div>
      </div>

      <div class="timer-block">
        <div class="timer-label">计时</div>
        <div class="timer-value num" :class="{ on: session.running }">{{ session.timerText }}</div>
      </div>

      <div class="metrics">
        <div class="metric">
          <span class="m-label">流速</span>
          <span class="m-value num">{{ device.smoothedFlowGps.toFixed(1) }}</span>
          <span class="m-unit">{{ device.unit === 0 ? 'g/s' : 'oz/s' }}</span>
        </div>
        <div class="metric">
          <span class="m-label">注水量</span>
          <span class="m-value num">{{ session.waterG.toFixed(1) }}</span>
          <span class="m-unit">{{ device.unit === 0 ? 'g' : 'oz' }}</span>
        </div>
        <div class="metric">
          <span class="m-label">粉水比</span>
          <span class="m-value num">{{ ratioText }}</span>
        </div>
      </div>

      <!-- 冲煮配方摘要卡（支持方案 A 轻抽屉 / 方案 B 双态工作台即时切换） -->
      <PourRecipeCard
        :config-mode="pourConfigMode"
        :plan="session.selectedPlan"
        :steps="session.selectedSteps"
        :coffee-weight="session.coffeeWeight"
        :scale-target="session.scaleTarget"
        :brew-meta="session.brewMeta"
        :can-edit="canEditRecipe"
        :progress-active="planProgressActive"
        :elapsed-s="planElapsedS"
        :live-weight-g="device.displayWeightG"
        @update:config-mode="setPourConfigMode"
        @open-config="openRecipeConfig"
        @weigh-coffee="session.setCoffee()"
      />

      <!-- 主操作：绑定选中计划后预备；运行中暂停，预备中取消 -->
      <button
        class="primary-action"
        :class="{ live: session.running, arming: session.arming }"
        type="button"
        @click="session.primaryAction()"
      >
        <span class="p-main">{{ primaryMain }}</span>
        <span class="p-sub">{{ primarySub }}</span>
        <span class="p-progress" aria-hidden="true"><i :style="{ transform: `scaleX(${armProgress})` }"></i></span>
      </button>

      <!-- 次级操作：冲煮中只保留停止，其余状态是归零 + 自动计时 -->
      <div class="secondary">
        <template v-if="brewActive">
          <button class="stop-btn" type="button" @click="session.stop()">
            <svg width="10" height="10" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true"><rect x="2" y="2" width="8" height="8" rx="1.2" /></svg>
            停止并保存
          </button>
        </template>
        <template v-else>
          <button class="tare" type="button" :disabled="session.arming || session.armed" @click="device.tare()">
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2.5v7.5" /><path d="M5.4 7.4 8 10l2.6-2.6" /><path d="M3 13.5h10" /></svg>
            归零
          </button>
          <div class="auto">
            <ToggleSwitch v-model="session.autoStart" label="注水自动开始" />
            <button
              class="help"
              type="button"
              aria-label="自动计时说明"
              aria-controls="auto-hint"
              :aria-expanded="autoHintOpen"
              @click="autoHintOpen = !autoHintOpen"
            >
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" aria-hidden="true"><circle cx="8" cy="8" r="6.3" /><path d="M6.4 6.2a1.7 1.7 0 1 1 2.3 1.6c-.5.2-.7.6-.7 1.1v.3" /><circle cx="8" cy="11.3" r="0.55" fill="currentColor" stroke="none" /></svg>
            </button>
          </div>
        </template>
      </div>
      <p id="auto-hint" v-show="autoHintOpen && !brewActive" class="hint-inline">
        {{ autoHintText }}
      </p>

      <!-- 仿真面板 -->
      <div v-if="device.isSimulator" class="sim-panel">
        <div class="sim-title">仿真注水</div>
        <label class="sim-row" for="sim-rate">
          <span>速率</span>
          <input id="sim-rate" v-model.number="simPourRate" type="range" min="-10" max="10" step="0.5" @input="applySimRate" />
          <span class="num">{{ simPourRate.toFixed(1) }} g/s</span>
        </label>
        <button class="btn tiny" @click="simPlayFullBrew()">按计划自动注水</button>
      </div>
    </section>

    <!-- 右栏：曲线 + 三视图计划执行面板（方案 B 备冲态为宽屏准备台，方案 A 支持右侧滑出抽屉） -->
    <section class="chart-pane" aria-label="冲煮工作区">
      <div class="pane chart-scroll">
        <!-- 方案 B 备冲态顶栏：在配方配置与目标曲线预览之间切换 -->
        <div v-if="showStageHeader" class="stage-bar">
          <div class="stage-bar-left">
            <span class="stage-title">冲煮准备台</span>
            <span class="stage-sub">开始计时后自动切换为实时冲煮曲线</span>
          </div>
          <div class="view-switcher" role="tablist" aria-label="准备台子视图">
            <button
              type="button"
              role="tab"
              class="view-tab"
              :class="{ on: stageSubTab === 'config' }"
              :aria-selected="stageSubTab === 'config'"
              @click="stageSubTab = 'config'"
            >
              配方配置
            </button>
            <button
              type="button"
              role="tab"
              class="view-tab"
              :class="{ on: stageSubTab === 'curve' }"
              :aria-selected="stageSubTab === 'curve'"
              @click="stageSubTab = 'curve'"
            >
              {{ session.stopped && session.session.samples.length ? '曲线复盘' : '目标曲线预览' }}
            </button>
          </div>
        </div>

        <!-- 方案 B：宽屏配方配置工作台 -->
        <PourConfigForm
          v-if="showStageConfig"
          layout="stage"
          :plans="plans.list"
          :selected-plan-id="session.selectedPlanId"
          :coffee-weight="session.coffeeWeight"
          :scale-target="session.scaleTarget"
          :brew-meta="session.brewMeta"
          :recent-beans="session.recentBeans"
          :live-weight-g="device.displayWeightG"
          :disabled="!canEditRecipe"
          @update:selected-plan-id="(id) => (session.selectedPlanId = id)"
          @update:scale-target="(v) => (session.scaleTarget = v)"
          @update-coffee="onUpdateCoffee"
          @weigh-coffee="session.setCoffee()"
          @commit-bean="session.recordRecentBean"
        />

        <!-- 常规曲线 + 三视图（方案 A 始终可见，方案 B 在曲线预览或冲煮中显示） -->
        <template v-else>
          <div class="chart-head">
            <div class="chart-head-left">
              <span class="chart-title">冲煮曲线</span>
              <span class="chart-sub">{{ chartHeadSub }}</span>
            </div>
            <div v-if="chartPlan" class="view-switcher" role="tablist" aria-label="右侧视图模式">
              <button
                v-for="v in WEIGH_VIEW_MODES"
                :key="v.key"
                type="button"
                role="tab"
                class="view-tab"
                :class="{ on: weighView === v.key }"
                :aria-selected="weighView === v.key"
                @click="setWeighView(v.key)"
              >
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path :d="v.icon" />
                </svg>
                {{ v.label }}
              </button>
            </div>
          </div>

          <!-- 手冲专注：大字提词置顶，曲线退居辅助 -->
          <PlanFocusHero
            v-if="weighView === 'focus' && viewProgress"
            :steps="viewSteps"
            :current="viewProgress.current"
            :next="viewProgress.next"
            :done="viewProgress.done"
            :elapsed-s="viewElapsedS"
            :water-g="session.waterG"
            :target-g="viewProgress.targetG"
            :delta-g="viewProgress.deltaG"
            :total-s="viewProgress.totalS"
          />

          <!-- 提词导览：执行提词卡置顶 -->
          <PlanCueCard
            v-else-if="weighView === 'guide' && viewProgress"
            :steps="viewSteps"
            :current="viewProgress.current"
            :next="viewProgress.next"
            :done="viewProgress.done"
            :elapsed-s="viewElapsedS"
            :water-g="session.waterG"
            :target-g="viewProgress.targetG"
            :delta-g="viewProgress.deltaG"
            :total-s="viewProgress.totalS"
          />

          <div class="chart-card">
            <div class="chart-toolbar">
              <span v-if="chartTargetCurve" class="chart-legend">
                <span class="dash-sample" aria-hidden="true"></span>{{ chartLegendText }}
              </span>
              <span v-else class="chart-legend mute-legend">实际注水 · 实线</span>
              <span v-if="showFlow" class="chart-legend">
                <span class="flow-sample" aria-hidden="true"></span>流速 g/s
              </span>
              <button
                type="button"
                class="flow-toggle"
                :class="{ on: audio.enabled }"
                :aria-pressed="audio.enabled"
                @click="toggleAudio()"
              >阶段提示音</button>
              <button
                type="button"
                class="flow-toggle"
                :class="{ on: showFlow }"
                :aria-pressed="showFlow"
                @click="toggleFlow()"
              >流速曲线</button>
            </div>

            <!-- 分栏驾驶舱：状态条贴在图表上方 -->
            <div v-if="weighView === 'cockpit' && stripInfo && viewProgress" class="status-strip">
              <span class="strip-tag" :class="stripInfo.kind">
                {{ stripInfo.kind === 'pour' ? '注水' : stripInfo.kind === 'pause' ? '停顿' : stripInfo.kind === 'gap' ? '间隙' : '已完成' }}
              </span>
              <strong>{{ stripInfo.label }}</strong>
              <span class="num">{{ stripInfo.timeText }}</span>
              <span class="strip-sep" aria-hidden="true"></span>
              <span class="num">实际 {{ session.waterG.toFixed(1) }}g / 目标 {{ viewProgress.targetG.toFixed(1) }}g</span>
              <span class="strip-delta num" :class="stripInfo.deltaClass">{{ stripInfo.deltaText }}</span>
            </div>

            <BrewChart
              :samples="session.session.samples"
              :target-curve="chartTargetCurve"
              :steps="chartSteps"
              :live="session.running"
              :current-step="session.planProgress?.current ?? null"
              :height="chartHeight"
              :show-flow="showFlow"
            />
          </div>

          <PlanStepsGrid
            v-if="weighView === 'guide' && viewProgress"
            :steps="viewSteps"
            :samples="session.session.samples"
            :current="viewProgress.current"
            :done="viewProgress.done"
            :elapsed-s="viewElapsedS"
          />

          <PlanCockpitPanels
            v-else-if="weighView === 'cockpit' && viewProgress"
            :steps="viewSteps"
            :samples="session.session.samples"
            :current="viewProgress.current"
            :next="viewProgress.next"
            :done="viewProgress.done"
            :elapsed-s="viewElapsedS"
            :water-g="session.waterG"
            :target-g="viewProgress.targetG"
            :delta-g="viewProgress.deltaG"
            :flow-gps="device.smoothedFlowGps"
          />

          <!-- 自由冲煮（未选计划）：曲线为唯一主角 + 轻量摘要 -->
          <div v-if="!chartPlan" class="free-strip">
            <div class="free-kpis num">
              <span>累计注水<strong>{{ session.waterG.toFixed(1) }} g</strong></span>
              <span>平均流速<strong>{{ session.session.avgFlow.toFixed(1) }} g/s</strong></span>
              <span>粉水比<strong>{{ ratioText }}</strong></span>
            </div>
            <p v-if="!session.session.samples.length" class="free-hint">开始计时后，这里会实时记录注水与流速曲线</p>
          </div>
        </template>
      </div>

      <!-- 方案 A：右侧滑出配置抽屉（覆盖右栏视口，左栏称量读数与预备按钮始终可见） -->
      <PourConfigDrawer
        :open="pourConfigMode === 'drawer' && drawerOpen"
        @close="drawerOpen = false"
      >
        <PourConfigForm
          layout="drawer"
          :plans="plans.list"
          :selected-plan-id="session.selectedPlanId"
          :coffee-weight="session.coffeeWeight"
          :scale-target="session.scaleTarget"
          :brew-meta="session.brewMeta"
          :recent-beans="session.recentBeans"
          :live-weight-g="device.displayWeightG"
          :disabled="!canEditRecipe"
          @update:selected-plan-id="(id) => (session.selectedPlanId = id)"
          @update:scale-target="(v) => (session.scaleTarget = v)"
          @update-coffee="onUpdateCoffee"
          @weigh-coffee="session.setCoffee()"
          @commit-bean="session.recordRecentBean"
        />
      </PourConfigDrawer>
    </section>
  </div>
</template>

<style scoped>
/* 连接引导 */
.connect-card {
  display: grid;
  place-items: center;
  height: 100%;
}

.connect-inner {
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14px;
}

.connect-inner h1 {
  font-size: 20px;
  font-weight: 400;
  color: var(--tx);
}

.connect-inner p {
  color: var(--tx-mute);
  font-size: 13px;
}

.connect-actions {
  display: flex;
  gap: 12px;
  margin-top: 6px;
}

.hint {
  color: var(--tx-faint);
  font-size: 12px;
}

/* 连接失败卡片 */
.connect-error {
  width: 100%;
  max-width: 520px;
  border: 1px solid rgba(224, 85, 85, 0.45);
  background: rgba(224, 85, 85, 0.07);
  border-radius: 6px;
  padding: 12px 14px;
  text-align: left;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.ce-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.ce-title {
  color: var(--err);
  font-size: 13px;
  letter-spacing: 0.1em;
}

.ce-close {
  color: var(--tx-mute);
  font-size: 16px;
  line-height: 1;
  padding: 0 4px;
}

.ce-close:hover {
  color: var(--tx);
}

.ce-msg {
  font-family: var(--num-font);
  font-size: 12px;
  color: var(--tx);
  word-break: break-word;
}

.ce-hints {
  margin: 0;
  padding-left: 1.35em;
  font-size: 12px;
  color: var(--tx-mute);
  line-height: 1.85;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.ce-hints li::marker {
  color: var(--err);
}

.connect-error .btn {
  align-self: flex-start;
}

/* 布局 */
.weigh {
  display: grid;
  grid-template-columns: 400px 1fr;
  height: 100%;
  /* 左栏标签在暗底上的可读性：比全局 faint/mute 提亮一档 */
  --tx-mute: #a09a90;
  --tx-faint: #8a847a;
  --tx-2: #c3bdb2;
}

.pane {
  padding: 24px;
  overflow: auto;
}

.scale-pane {
  border-right: 1px solid var(--bd);
  display: flex;
  flex-direction: column;
  gap: 16px;
}

/* 高度不足时保持子项原尺寸，由 .pane 的 overflow: auto 负责滚动；
   否则默认 flex-shrink 会把主操作按钮、指标条压扁并裁掉文字 */
.scale-pane > * {
  flex-shrink: 0;
}

/* 重量大数字 */
.weight-block {
  text-align: center;
}

.weight-label {
  font-size: 12px;
  letter-spacing: 0.24em;
  color: var(--tx-faint);
  text-transform: uppercase;
  margin-bottom: 6px;
}

.weight-value {
  font-family: Georgia, 'Times New Roman', serif;
  font-size: 82px;
  font-weight: 300;
  line-height: 1;
  color: var(--tx);
}

.weight-value.zero {
  color: var(--tx-mute);
}

.weight-value.neg {
  color: var(--err);
}

.weight-value.overload {
  color: var(--err);
  text-decoration: underline wavy;
}

.weight-unit {
  font-size: 18px;
  color: var(--tx-mute);
  margin-top: 2px;
}

.overload-tip {
  color: var(--err);
  font-size: 12px;
  margin-top: 4px;
  letter-spacing: 0.2em;
}

/* 计时 */
.timer-block {
  text-align: center;
}

.timer-label {
  font-size: 12px;
  letter-spacing: 0.24em;
  color: var(--tx-faint);
  text-transform: uppercase;
  margin-bottom: 4px;
}

.timer-value {
  font-size: 40px;
  letter-spacing: 0.06em;
  color: var(--tx-mute);
  transition: color 0.3s;
}

.timer-value.on {
  color: var(--ac);
}

/* 指标条 */
.metrics {
  display: grid;
  grid-template-columns: 1fr 1fr 1fr;
  gap: 1px;
  background: var(--bd);
  border: 1px solid var(--bd);
  border-radius: 4px;
  overflow: hidden;
}

.metric {
  background: var(--bg-soft);
  padding: 10px 6px;
  text-align: center;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.m-label {
  font-size: 12px;
  letter-spacing: 0.12em;
  color: var(--tx-mute);
  text-transform: uppercase;
}

.m-value {
  font-size: 17px;
  color: var(--tx);
}

.m-unit {
  font-size: 12px;
  color: var(--tx-faint);
}

/* 主操作 */
.primary-action {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 1px;
  width: 100%;
  min-height: 62px;
  padding: 8px 16px 9px;
  overflow: hidden;
  border: 1px solid #d3b57c;
  border-radius: 6px;
  background: linear-gradient(180deg, #cfb077, #c3a263);
  color: #17130b;
  box-shadow: 0 10px 26px rgba(200, 169, 110, 0.12), inset 0 1px 0 rgba(255, 255, 255, 0.2);
  transition: background 0.18s, border-color 0.18s, color 0.18s, box-shadow 0.18s;
}

.primary-action:hover {
  background: linear-gradient(180deg, #dcc08a, #cdae72);
}

.primary-action:active {
  transform: translateY(1px);
}

.primary-action:focus-visible {
  outline-color: var(--tx);
}

.p-main {
  font-size: 16px;
  font-weight: 600;
  line-height: 1.2;
  letter-spacing: 0.03em;
}

.p-sub {
  font-size: 12px;
  line-height: 1.35;
  color: rgba(23, 19, 11, 0.82);
}

/* 冲煮进行中：主按钮退为暗金（动作是暂停） */
.primary-action.live {
  border-color: #4b3f2a;
  background: #221d14;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.04);
  color: #f2e5c8;
}

.primary-action.live:hover {
  background: #2a2318;
  border-color: #5c4d33;
}

.primary-action.live .p-sub {
  color: #c0ac86;
}

.p-progress {
  position: absolute;
  left: 0;
  bottom: 0;
  display: none;
  width: 100%;
  height: 3px;
  background: rgba(23, 19, 11, 0.16);
}

.primary-action.arming .p-progress {
  display: block;
}

.p-progress i {
  display: block;
  width: 100%;
  height: 100%;
  background: #17130b;
  transform-origin: left center;
  transition: transform 0.1s linear;
}

/* 次级操作 */
.secondary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 36px;
}

.tare {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 38px;
  min-width: 82px;
  padding: 0 13px;
  border: 1px solid rgba(200, 169, 110, 0.42);
  border-radius: 5px;
  background: rgba(200, 169, 110, 0.08);
  font-size: 13px;
  font-weight: 500;
  color: #dbc493;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.04);
  transition: background 0.15s, border-color 0.15s, color 0.15s, opacity 0.15s;
}

.tare:hover:not(:disabled) {
  border-color: rgba(200, 169, 110, 0.7);
  background: rgba(200, 169, 110, 0.15);
  color: #f0dfb9;
}

.tare:active:not(:disabled) {
  transform: translateY(1px);
}

.tare:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.auto {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.auto :deep(.switch-label) {
  font-size: 12px;
}

.help {
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  color: var(--tx-faint);
  transition: color 0.15s;
}

.help:hover {
  color: var(--tx-2);
}

.stop-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  flex: 1;
  height: 38px;
  border: 1px solid #3a3a3a;
  border-radius: 5px;
  font-size: 13px;
  color: #e8e3d9;
  transition: background 0.15s, border-color 0.15s;
}

.stop-btn:hover {
  background: var(--bg-soft);
  border-color: #4a4a4a;
}

.stop-btn svg {
  color: var(--tx-mute);
}

.hint-inline {
  margin-top: -8px;
  font-size: 12px;
  line-height: 1.7;
  color: var(--tx-faint);
}

/* 仿真 */
.sim-panel {
  border: 1px solid rgba(122, 207, 224, 0.3);
  border-radius: 4px;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.sim-title {
  font-size: 11px;
  letter-spacing: 0.2em;
  color: var(--info);
  text-transform: uppercase;
}

.sim-row {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 12px;
  color: var(--tx-mute);
}

.sim-row input[type='range'] {
  flex: 1;
  accent-color: var(--info);
}

/* 右栏 */
.chart-pane {
  position: relative;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: rgba(22, 22, 22, 0.4);
}

.chart-scroll {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.stage-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--bd);
}

.stage-bar-left {
  display: flex;
  align-items: baseline;
  gap: 10px;
  flex-wrap: wrap;
}

.stage-title {
  font-size: 14px;
  font-weight: 500;
  color: var(--tx);
}

.stage-sub {
  font-size: 12px;
  color: var(--tx-faint);
}

.chart-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.chart-head-left {
  display: flex;
  align-items: baseline;
  gap: 10px;
  min-width: 0;
}

.chart-title {
  font-size: 13px;
  letter-spacing: 0.2em;
  color: var(--tx-mute);
  text-transform: uppercase;
  white-space: nowrap;
}

.chart-sub {
  font-size: 12px;
  color: var(--tx-faint);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* 三视图切换器 */
.view-switcher {
  display: inline-flex;
  gap: 2px;
  padding: 3px;
  background: var(--bg-soft);
  border: 1px solid var(--bd);
  border-radius: 7px;
}

.view-tab {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 11px;
  border-radius: 5px;
  font-size: 12px;
  color: var(--tx-mute);
  white-space: nowrap;
  transition: background 0.15s, color 0.15s;
}

.view-tab:hover {
  color: var(--tx);
}

.view-tab.on {
  background: rgba(200, 169, 110, 0.14);
  color: var(--ac-bright);
  box-shadow: inset 0 0 0 1px rgba(200, 169, 110, 0.36);
}

.view-tab:focus-visible {
  outline: 2px solid var(--ac);
  outline-offset: 1px;
}

/* 图表卡 */
.chart-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 14px 10px;
  background: var(--bg-soft);
  border: 1px solid var(--bd);
  border-radius: 8px;
}

.chart-toolbar {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.chart-toolbar .chart-legend:first-child {
  margin-right: auto;
}

.chart-legend {
  font-size: 11px;
  color: var(--tx-mute);
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.chart-legend.mute-legend {
  color: var(--tx-faint);
}

.dash-sample {
  width: 22px;
  height: 0;
  border-top: 2px dashed rgba(200, 169, 110, 0.55);
}

.flow-sample {
  width: 16px;
  height: 2px;
  border-radius: 1px;
  background: rgba(122, 207, 224, 0.7);
}

.flow-toggle {
  padding: 3px 10px;
  border-radius: 999px;
  border: 1px solid var(--bd-strong);
  font-size: 11px;
  color: var(--tx-mute);
  transition: border-color 0.15s, color 0.15s, background 0.15s;
}

.flow-toggle.on {
  border-color: rgba(122, 207, 224, 0.55);
  background: rgba(122, 207, 224, 0.12);
  color: var(--info);
}

.flow-toggle:focus-visible {
  outline: 2px solid var(--ac);
  outline-offset: 1px;
}

/* 驾驶舱状态条 */
.status-strip {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  padding: 7px 12px;
  border-radius: 6px;
  background: var(--bg-raise);
  border: 1px solid var(--bd);
  font-size: 12px;
  color: var(--tx-2);
}

.strip-tag {
  display: inline-flex;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 500;
  background: rgba(200, 169, 110, 0.14);
  color: var(--ac-bright);
}

.strip-tag.pause,
.strip-tag.gap {
  background: rgba(122, 207, 224, 0.13);
  color: var(--info);
}

.strip-tag.done {
  background: rgba(94, 196, 122, 0.14);
  color: var(--ok);
}

.status-strip strong {
  font-weight: 500;
  color: var(--tx);
}

.strip-sep {
  width: 1px;
  height: 14px;
  background: var(--bd-strong);
}

.strip-delta {
  padding: 2px 7px;
  border-radius: 4px;
  font-size: 11px;
}

.strip-delta.ok {
  background: rgba(94, 196, 122, 0.14);
  color: var(--ok);
}

.strip-delta.pos {
  background: rgba(224, 168, 68, 0.14);
  color: var(--warn);
}

.strip-delta.neg {
  background: rgba(122, 207, 224, 0.13);
  color: var(--info);
}

/* 自由冲煮摘要 */
.free-strip {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 12px 16px;
  background: var(--bg-soft);
  border: 1px solid var(--bd);
  border-radius: 8px;
}

.free-kpis {
  display: flex;
  align-items: center;
  gap: 18px;
  flex-wrap: wrap;
  font-size: 12px;
  color: var(--tx-mute);
}

.free-kpis strong {
  margin-left: 4px;
  font-weight: 500;
  color: var(--tx);
}

.free-hint {
  margin: 0;
  font-size: 12px;
  color: var(--tx-faint);
}

/* 通用按钮 */
.btn {
  padding: 10px 16px;
  border-radius: 4px;
  border: 1px solid var(--bd-strong);
  background: var(--bg-soft);
  color: var(--tx);
  font-size: 13px;
  transition: background 0.15s, border-color 0.15s;
}

.btn:hover:not(:disabled) {
  background: var(--bg-raise);
}

.btn:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

.btn.primary {
  background: var(--ac);
  border-color: var(--ac);
  color: #141414;
  font-weight: 600;
}

.btn.primary:hover:not(:disabled) {
  background: var(--ac-bright);
}

.btn.warn {
  background: rgba(224, 168, 68, 0.15);
  border-color: var(--warn);
  color: var(--warn);
}

.btn.ghost {
  border-color: transparent;
  color: var(--tx-mute);
}

.btn.tiny {
  padding: 5px 10px;
  font-size: 12px;
}
</style>
