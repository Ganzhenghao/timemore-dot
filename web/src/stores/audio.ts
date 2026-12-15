/** 冲煮阶段提示音与语音播报 store，设置值来自应用设置 store。 */
import { computed } from 'vue'
import { defineStore } from 'pinia'
import { BrewCueTracker, playBeep, speakCue, unlockAudio } from '../core/brewAudio'
import type { PlanStep } from '../core/planModel'
import { useAppSettingsStore } from './appSettings'

export const useAudioStore = defineStore('audio', () => {
  const appSettings = useAppSettingsStore()
  const enabled = computed({
    get: () => appSettings.settings.audio.enabled,
    set: (value: boolean) => appSettings.setAudio({ enabled: value }),
  })
  const beepEnabled = computed({
    get: () => appSettings.settings.audio.beepEnabled,
    set: (value: boolean) => appSettings.setAudio({ beepEnabled: value }),
  })
  const ttsEnabled = computed({
    get: () => appSettings.settings.audio.ttsEnabled,
    set: (value: boolean) => appSettings.setAudio({ ttsEnabled: value }),
  })
  const leadSeconds = computed({
    get: () => appSettings.settings.audio.leadSeconds,
    set: (value: number) => appSettings.setAudio({ leadSeconds: value }),
  })
  const volume = computed({
    get: () => appSettings.settings.audio.volume,
    set: (value: number) => appSettings.setAudio({ volume: value }),
  })

  const tracker = new BrewCueTracker()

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
