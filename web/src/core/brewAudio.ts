/**
 * 冲煮阶段提示音与语音播报模块：
 * - BrewCueTracker：纯逻辑事件判定与去重（便于单元测试）
 * - Web Audio API 轻量合成提示音（无需外部音频文件）
 * - Web Speech API (speechSynthesis) 中文短句播报
 */
import type { PlanStep } from './planModel'

export type CueKind = 'countdown' | 'step' | 'done'

export interface BrewCueEvent {
  key: string
  kind: CueKind
  text: string
}

function stepName(step: PlanStep, index: number): string {
  if (step.label && step.label.trim()) return step.label.trim()
  return step.type === 'pour' ? `第 ${index + 1} 段注水` : '停顿'
}

/**
 * 纯逻辑阶段提醒跟踪器：
 * 在 10Hz tick 驱动下，对每个步骤的「提前倒数」「步骤开始」与「计划完成」只触发一次。
 */
export class BrewCueTracker {
  private fired = new Set<string>()

  reset(): void {
    this.fired.clear()
  }

  evaluate(tS: number, steps: readonly PlanStep[], leadSeconds: number): BrewCueEvent[] {
    if (!steps.length || tS < 0) return []
    const events: BrewCueEvent[] = []
    const lead = Math.max(0, Math.min(10, Math.round(leadSeconds)))

    for (let i = 0; i < steps.length; i++) {
      const s = steps[i]!
      const name = stepName(s, i)

      // 1) 提前倒数提醒（仅对 startS > 0 的后续步骤触发，避免第 0 步一开始就倒数）
      if (lead > 0 && s.startS > 0) {
        const remain = s.startS - tS
        if (remain > 0 && remain <= lead) {
          const sec = Math.ceil(remain)
          const key = `cd:${i}:${sec}`
          if (!this.fired.has(key)) {
            this.fired.add(key)
            // 只在倒数首秒播报语音提示，其余秒仅轻滴答
            const text = sec === lead ? `准备${name}` : ''
            events.push({ key, kind: 'countdown', text })
          }
        }
      }

      // 2) 到达步骤起点（允许 0.8s 容差，防止跳帧漏触发）
      if (tS >= s.startS && tS < s.startS + 0.8) {
        const key = `step:${i}`
        if (!this.fired.has(key)) {
          this.fired.add(key)
          const targetPart = s.type === 'pour' && s.targetG ? `，目标 ${s.targetG} 克` : ''
          events.push({ key, kind: 'step', text: `开始${name}${targetPart}` })
        }
      }
    }

    // 3) 计划完成
    const totalS = steps.reduce((m, s) => Math.max(m, s.endS), 0)
    if (totalS > 0 && tS >= totalS) {
      const key = 'done'
      if (!this.fired.has(key)) {
        this.fired.add(key)
        events.push({ key, kind: 'done', text: '冲煮计划完成' })
      }
    }

    return events
  }
}

let audioCtx: AudioContext | null = null

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctor) return null
  if (!audioCtx) audioCtx = new Ctor()
  return audioCtx
}

/** 在用户手势中调用，解除浏览器自动播放策略限制 */
export function unlockAudio(): void {
  const ctx = getAudioContext()
  if (ctx && ctx.state === 'suspended') {
    void ctx.resume().catch(() => {})
  }
}

function playTone(ctx: AudioContext, freq: number, startOffsetS: number, durationS: number, gainVal: number): void {
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = 'sine'
  osc.frequency.value = freq
  const t0 = ctx.currentTime + startOffsetS
  gain.gain.setValueAtTime(0.0001, t0)
  gain.gain.exponentialRampToValueAtTime(Math.max(0.001, gainVal), t0 + 0.015)
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + durationS)
  osc.connect(gain)
  gain.connect(ctx.destination)
  osc.start(t0)
  osc.stop(t0 + durationS + 0.02)
}

/** 播放合成提示音 */
export function playBeep(kind: CueKind, volume = 0.7): void {
  const ctx = getAudioContext()
  if (!ctx) return
  if (ctx.state === 'suspended') void ctx.resume().catch(() => {})
  const v = Math.min(1, Math.max(0.05, volume)) * 0.28
  if (kind === 'countdown') {
    playTone(ctx, 660, 0, 0.08, v * 0.7)
  } else if (kind === 'step') {
    playTone(ctx, 880, 0, 0.11, v)
    playTone(ctx, 1175, 0.12, 0.14, v)
  } else {
    playTone(ctx, 784, 0, 0.12, v)
    playTone(ctx, 988, 0.13, 0.12, v)
    playTone(ctx, 1175, 0.26, 0.24, v)
  }
}

/** 使用浏览器原生 SpeechSynthesis 播报中文短句 */
export function speakCue(text: string, volume = 0.7): void {
  if (!text || typeof window === 'undefined' || !('speechSynthesis' in window)) return
  try {
    window.speechSynthesis.cancel()
    const u = new SpeechSynthesisUtterance(text)
    u.lang = 'zh-CN'
    u.rate = 1.08
    u.volume = Math.min(1, Math.max(0.1, volume))
    window.speechSynthesis.speak(u)
  } catch {
    // 忽略不支持或受限环境
  }
}
