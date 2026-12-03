/**
 * 冲煮阶段提示音与语音播报 store：管理开关、提前提醒秒数、音量并持久化到 localStorage。
 */
import { ref, watch } from 'vue'
import { defineStore } from 'pinia'
import { BrewCueTracker, playBeep, speakCue, unlockAudio } from '../core/brewAudio'
import type { PlanStep } from '../core/planModel'

function readBool(key: string, fallback: boolean): boolean {
  const v = localStorage.getItem(key)
  if (v === null) return fallback
  return v === '1'
}

function readNum(key: string, fallback: number): number {
  const v = Number(localStorage.getItem(key))
  return Number.isFinite(v) ? v : fallback
}

export const useAudioStore = defineStore('audio', () => {
  const enabled = ref(readBool('audioEnabled', false))
  const beepEnabled = ref(readBool('audioBeep', true))
  const ttsEnabled = ref(readBool('audioTts', true))
  const leadSeconds = ref(Math.max(0, Math.min(10, Math.round(readNum('audioLeadS', 3)))))
  const volume = ref(Math.min(1, Math.max(0.1, readNum('audioVolume', 0.7))))

  const tracker = new BrewCueTracker()

  watch(enabled, (v) => localStorage.setItem('audioEnabled', v ? '1' : '0'))
  watch(beepEnabled, (v) => localStorage.setItem('audioBeep', v ? '1' : '0'))
  watch(ttsEnabled, (v) => localStorage.setItem('audioTts', v ? '1' : '0'))
  watch(leadSeconds, (v) => localStorage.setItem('audioLeadS', String(v)))
  watch(volume, (v) => localStorage.setItem('audioVolume', String(v)))

  function unlock(): void {
    if (enabled.value && beepEnabled.value) unlockAudio()
  }

  function reset(): void {
    tracker.reset()
  }

  function onTick(tS: number, steps: readonly PlanStep[]): void {
    if (!enabled.value || steps.length === 0) return
    const events = tracker.evaluate(tS, steps, leadSeconds.value)
    for (const ev of events) {
      if (beepEnabled.value) playBeep(ev.kind, volume.value)
      if (ttsEnabled.value && ev.text) speakCue(ev.text, volume.value)
    }
  }

  function testCue(): void {
    unlockAudio()
    if (beepEnabled.value) playBeep('step', volume.value)
    if (ttsEnabled.value) speakCue('开始第二段注水，目标 120 克', volume.value)
  }

  return {
    enabled,
    beepEnabled,
    ttsEnabled,
    leadSeconds,
    volume,
    unlock,
    reset,
    onTick,
    testCue,
  }
})
