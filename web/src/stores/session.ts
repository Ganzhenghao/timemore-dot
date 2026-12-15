/**
 * 冲煮会话 store：桥接设备采样流到 BrewSession 状态机，
 * 管理计时显示、粉水比、冲煮计划执行跟踪与自动保存。
 */
import { computed, onScopeDispose, reactive, ref, watch } from 'vue'
import { defineStore } from 'pinia'
import { BrewSession, type BrewMeta } from '../core/brewSession'
import { effectiveSteps, stepAt, targetAt, type BrewPlan, type PlanStep } from '../core/planModel'
import { pushRecentBean, RECENT_BEANS_STORAGE_KEY } from '../core/pourConfig'
import {
  loadLastBrewPlanId,
  saveLastBrewPlanId,
} from '../core/brewPreferences'
import { ScaleRemovalDetector } from '../core/planAutoStop'
import { api } from '../api/client'
import { useDeviceStore } from './device'
import { usePlansStore } from './plans'
import { useToastStore } from './toast'
import { useAudioStore } from './audio'
import { useAppSettingsStore } from './appSettings'

export const useSessionStore = defineStore('session', () => {
  const device = useDeviceStore()
  const plans = usePlansStore()
  const toast = useToastStore()
  const audio = useAudioStore()
  const appSettings = useAppSettingsStore()

  const session = reactive(new BrewSession())
  const nowMs = ref(Date.now())
  const autoStart = ref(localStorage.getItem('autoStart') !== '0')
  const scaleTarget = ref(localStorage.getItem('scaleTarget') !== '0')
  const rememberLastPlan = computed({
    get: () => appSettings.settings.brew.rememberLastPlan,
    set: (value: boolean) => appSettings.setBrew({ rememberLastPlan: value }),
  })
  const autoStopMode = computed({
    get: () => appSettings.settings.brew.autoStopMode,
    set: (value: typeof appSettings.settings.brew.autoStopMode) =>
      appSettings.setBrew({ autoStopMode: value }),
  })
  const autoStopOnPlanEnd = computed({
    get: () => autoStopMode.value === 'planEnd',
    set: (enabled: boolean) => {
      if (enabled) autoStopMode.value = 'planEnd'
      else if (autoStopMode.value === 'planEnd') autoStopMode.value = 'none'
    },
  })
  const autoStopOnScaleRemoved = computed({
    get: () => autoStopMode.value === 'scaleRemoved',
    set: (enabled: boolean) => {
      if (enabled) autoStopMode.value = 'scaleRemoved'
      else if (autoStopMode.value === 'scaleRemoved') autoStopMode.value = 'none'
    },
  })
  const selectedPlanId = ref<number | null>(null)
  const armingCountdown = ref(0)
  const brewMeta = reactive<BrewMeta>(loadBrewMeta())
  const recentBeans = ref<string[]>(loadRecentBeans())
  const scaleRemovalDetector = new ScaleRemovalDetector()
  let coffeeUpdateInFlight = false

  function loadRecentBeans(): string[] {
    try {
      const raw = JSON.parse(localStorage.getItem(RECENT_BEANS_STORAGE_KEY) || '[]')
      if (!Array.isArray(raw)) return []
      return raw.filter((v): v is string => typeof v === 'string' && v.trim().length > 0).slice(0, 5)
    } catch {
      return []
    }
  }

  function recordRecentBean(rawBean: string): void {
    const next = pushRecentBean(recentBeans.value, rawBean, 5)
    recentBeans.value = next
    localStorage.setItem(RECENT_BEANS_STORAGE_KEY, JSON.stringify(next))
  }

  function loadBrewMeta(): BrewMeta {
    try {
      const raw = JSON.parse(localStorage.getItem('brewMeta') || '{}')
      return {
        beanName: typeof raw.beanName === 'string' ? raw.beanName : '',
        grindSetting: typeof raw.grindSetting === 'string' ? raw.grindSetting : '',
        waterTemp: typeof raw.waterTemp === 'number' && Number.isFinite(raw.waterTemp) ? raw.waterTemp : null,
        dripper: typeof raw.dripper === 'string' ? raw.dripper : '',
      }
    } catch {
      return { beanName: '', grindSetting: '', waterTemp: null, dripper: '' }
    }
  }
  watch(
    brewMeta,
    () => localStorage.setItem('brewMeta', JSON.stringify(brewMeta)),
    { deep: true },
  )

  // ── 采样桥接 ─────────────────────────────────────────────────────────
  // 采样同时刷新 nowMs：后台/低刷新时 setInterval 会被降频，用采样时间驱动计时更稳
  device.onWeight((displayW, flow) => {
    const now = Date.now()
    nowMs.value = now
    session.onSample(now, displayW, flow)
    if (autoStopMode.value === 'scaleRemoved') {
      const shouldStop = scaleRemovalDetector.sample({
        nowMs: now,
        running: session.state === 'running',
        planBound: activePlan.value != null,
        weightG: displayW,
        peakWeightG: session.waterTotalG,
        weightAvailable: device.unitReady && !device.overload,
      })
      if (shouldStop) void stop()
    } else {
      scaleRemovalDetector.cancelHold()
    }
  })

  // ── 计时显示 tick ────────────────────────────────────────────────────
  // 常驻 10Hz：nowMs 始终跟随真实时间，开始/恢复瞬间不会用旧时间算出负计时；
  // 仅预备时刷新倒计时，其余状态只更新一个 ref，开销可忽略。
  const tickTimer = setInterval(() => {
    nowMs.value = Date.now()
    if (session.state === 'arming') {
      armingCountdown.value = Math.ceil(session.armingRemainMs(nowMs.value) / 1000)
    } else if (armingCountdown.value !== 0) {
      armingCountdown.value = 0
    }
    if (session.state === 'running' && activeSteps.value.length > 0) {
      audio.onTick(elapsedMs.value / 1000, activeSteps.value)
      if (
        autoStopMode.value === 'planEnd' &&
        elapsedMs.value >= Math.max(...activeSteps.value.map((step) => step.endS)) * 1000
      ) {
        void stop()
      }
    }
  }, 100)
  onScopeDispose(() => clearInterval(tickTimer))
  watch(autoStart, (v) => localStorage.setItem('autoStart', v ? '1' : '0'))
  watch(scaleTarget, (v) => localStorage.setItem('scaleTarget', v ? '1' : '0'))
  watch(
    () => session.state,
    (state) => {
      if (state !== 'running') scaleRemovalDetector.cancelHold()
    },
  )
  watch(
    () => [session.state, session.planId] as const,
    ([state, planId]) => {
      if (state === 'running' && planId != null) saveLastBrewPlanId(localStorage, planId)
    },
    { flush: 'sync' },
  )
  watch(
    () => plans.loaded,
    (loaded) => {
      if (!loaded || !rememberLastPlan.value) return
      const lastId = loadLastBrewPlanId(localStorage)
      if (lastId == null) return
      if (plans.list.some((plan) => plan.id === lastId)) selectedPlanId.value = lastId
      else saveLastBrewPlanId(localStorage, null)
    },
    { immediate: true },
  )

  const elapsedMs = computed(() => Math.max(0, session.elapsedMs(nowMs.value)))
  /** 预备倒计时剩余毫秒；主按钮进度条用 */
  const armingRemainMs = computed(() => session.armingRemainMs(nowMs.value))
  const timerText = computed(() => {
    const ms = elapsedMs.value
    const m = String(Math.floor(ms / 60000)).padStart(2, '0')
    const s = String(Math.floor(ms / 1000) % 60).padStart(2, '0')
    const d = Math.floor(ms / 100) % 10
    return `${m}:${s}.${d}`
  })
  const running = computed(() => session.state === 'running')
  const paused = computed(() => session.state === 'paused')
  const armed = computed(() => session.state === 'armed')
  const arming = computed(() => session.state === 'arming')
  const stopped = computed(() => session.state === 'stopped')

  // ── 粉水比 ───────────────────────────────────────────────────────────
  const coffeeWeight = computed(() => session.coffeeWeight)
  const waterG = computed(() => Math.max(0, device.displayWeightG))
  const ratio = computed(() => {
    const c = session.coffeeWeight
    if (!c || c <= 0) return null
    return waterG.value / c
  })

  /** 设定咖啡粉：记录当前显示重量为粉量，随即去皮（此后显示重量 = 注水量） */
  async function setCoffee(weightOverride?: number): Promise<void> {
    if (coffeeUpdateInFlight) return
    const w = weightOverride ?? device.displayWeightG
    if (!Number.isFinite(w) || !(w > 0)) {
      toast.push('当前重量为 0，请先把咖啡粉放上秤再设定（或手动输入粉量）', 'warn')
      return
    }
    if (weightOverride == null && (!device.unitReady || device.overload)) {
      toast.push('当前重量不可用，请确认单位与秤状态后重试', 'warn')
      return
    }
    coffeeUpdateInFlight = true
    try {
      session.coffeeWeight = w
      await device.tare()
    } finally {
      coffeeUpdateInFlight = false
    }
  }

  function clearCoffee(): void {
    session.coffeeWeight = null
  }

  /** 手动改粉量：只更新数值，不触发去皮（去皮只在「设为当前重量」时发生） */
  function updateCoffee(weight: number): void {
    if (!Number.isFinite(weight) || weight <= 0) {
      session.coffeeWeight = null
      return
    }
    session.coffeeWeight = Math.round(weight * 10) / 10
  }

  // ── 计划执行 ─────────────────────────────────────────────────────────
  const activePlan = computed<BrewPlan | null>(() => {
    if (session.planId == null) return null
    return plans.list.find((p) => p.id === session.planId) ?? null
  })
  const selectedPlan = computed<BrewPlan | null>(() => {
    if (selectedPlanId.value == null) return null
    return plans.list.find((p) => p.id === selectedPlanId.value) ?? null
  })
  const activeSteps = computed<PlanStep[]>(() =>
    activePlan.value ? effectiveSteps(activePlan.value, coffeeWeight.value, scaleTarget.value) : [],
  )
  const selectedSteps = computed<PlanStep[]>(() =>
    selectedPlan.value ? effectiveSteps(selectedPlan.value, coffeeWeight.value, scaleTarget.value) : [],
  )

  const planProgress = computed(() => {
    const plan = activePlan.value
    if (!plan) return null
    const steps = activeSteps.value
    const tS = elapsedMs.value / 1000
    const { current, next, done } = stepAt(steps, tS)
    const targetG = targetAt(steps, tS)
    return {
      current,
      next,
      done,
      targetG,
      deltaG: waterG.value - targetG,
      totalS: steps.reduce((m, s) => Math.max(m, s.endS), 0),
    }
  })

  // ── 计时控制 ─────────────────────────────────────────────────────────

  /** 预备（自动计时开）：3s 后待注水；自动计时关：直接开始；stopped：先重置再来 */
  function armOrStart(): void {
    // 状态切换瞬间 tick 还没跑，先同步 nowMs，避免用暂停/停止前的旧时间算出负计时
    nowMs.value = Date.now()
    audio.unlock()
    if (session.state === 'arming' || session.state === 'armed') {
      session.cancelArm()
      return
    }
    if (session.state === 'running') return
    if (session.state === 'paused') return session.resume(Date.now())
    if (!device.unitReady) {
      toast.push(device.unitError || '设备单位尚未确认，请重新连接电子秤', 'err')
      return
    }
    if (session.state === 'stopped') {
      session.reset()
      audio.reset()
    }
    scaleRemovalDetector.reset()
    if (autoStart.value) {
      session.arm(Date.now(), device.displayWeightG)
      armingCountdown.value = Math.ceil(session.config.armDelayMs / 1000)
    } else {
      session.startTimer(Date.now())
    }
  }

  function startManual(): void {
    nowMs.value = Date.now()
    if (session.state === 'idle' || session.state === 'armed') {
      if (autoStart.value && session.state === 'armed') return // armed 等注水即可
      if (!device.unitReady) {
        toast.push(device.unitError || '设备单位尚未确认，请重新连接电子秤', 'err')
        return
      }
      session.startTimer(Date.now())
    }
  }

  function pauseResume(): void {
    nowMs.value = Date.now()
    if (session.state === 'running') session.pauseTimer(Date.now())
    else if (session.state === 'paused') session.resume(Date.now())
  }

  /**
   * 左栏主按钮：预备中 → 取消；运行/暂停 → 暂停/继续；
   * 待命/已停止 → 绑定当前选中的计划后开始（没有选中计划则自由冲煮）。
   */
  function primaryAction(): void {
    const st = session.state
    if (st === 'arming' || st === 'armed') return armOrStart()
    if (st === 'running' || st === 'paused') return pauseResume()
    if (!device.unitReady) {
      toast.push(device.unitError || '设备单位尚未确认，请重新连接电子秤', 'err')
      return
    }
    if (selectedPlanId.value != null) return startWithPlan(selectedPlanId.value)
    if (st === 'stopped') {
      const coffee = session.coffeeWeight
      session.reset()
      session.coffeeWeight = coffee
    }
    session.planId = null
    armOrStart()
  }

  /** 停止计时并尝试保存记录 */
  async function stop(): Promise<void> {
    if (session.state === 'running' || session.state === 'paused') {
      session.stop(Date.now())
      await trySave()
      if (planProgress.value?.done) toast.push('冲煮计划完成，记录已保存', 'ok')
      else toast.push('计时已停止', 'info')
    }
  }

  /** 重置（若仍在计时先停止并保存） */
  async function reset(): Promise<void> {
    if (session.state === 'running' || session.state === 'paused') {
      session.stop(Date.now())
      await trySave()
    }
    session.reset()
    audio.reset()
    armingCountdown.value = 0
  }

  /** 按计划开始：绑定计划后预备 */
  /** 按计划开始：绑定计划后预备（保留已设定的咖啡粉量） */
  function startWithPlan(planId: number): void {
    if (session.state === 'running' || session.state === 'paused') {
      toast.push('请先停止或重置当前计时', 'warn')
      return
    }
    const coffee = session.coffeeWeight
    session.reset()
    session.coffeeWeight = coffee
    session.planId = planId
    selectedPlanId.value = planId
    scaleRemovalDetector.reset()
    armOrStart()
  }

  async function trySave(): Promise<void> {
    if (!session.isSavable()) return
    try {
      // 快照保存时刻的计划副本，历史对比不随计划的后续修改/删除失真
      const payload = session.buildSavePayload(
        device.deviceInfo.scaleName ?? device.deviceInfo.bleName ?? '',
        activePlan.value,
        brewMeta,
      )
      await api.recordSave(payload)
      if (brewMeta.beanName.trim()) recordRecentBean(brewMeta.beanName)
      toast.push('冲煮记录已保存', 'ok')
    } catch (e) {
      toast.push(`保存失败: ${(e as Error).message}`, 'err')
    }
  }

  return {
    session,
    autoStart,
    scaleTarget,
    rememberLastPlan,
    autoStopMode,
    autoStopOnPlanEnd,
    autoStopOnScaleRemoved,
    selectedPlanId,
    brewMeta,
    recentBeans,
    recordRecentBean,
    armingCountdown,
    armingRemainMs,
    elapsedMs,
    timerText,
    running,
    paused,
    armed,
    arming,
    stopped,
    coffeeWeight,
    waterG,
    ratio,
    activePlan,
    selectedPlan,
    activeSteps,
    selectedSteps,
    planProgress,
    armOrStart,
    primaryAction,
    startManual,
    pauseResume,
    stop,
    reset,
    setCoffee,
    updateCoffee,
    clearCoffee,
    startWithPlan,
    trySave,
  }
})
