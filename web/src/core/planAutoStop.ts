/** 器具已离开秤时，必须连续满足该保持时间才自动停止。 */
export const SCALE_REMOVAL_HOLD_MS = 500
/** 去皮后的显示重量降到该值或以下，视为秤上已无咖啡器具。 */
export const SCALE_REMOVAL_MAX_WEIGHT_G = 0
/** 计划期间重量必须曾严格大于该值，避免从空秤直接触发。 */
export const SCALE_REMOVAL_PEAK_THRESHOLD_G = 5

export interface ScaleRemovalSample {
  nowMs: number
  running: boolean
  planBound: boolean
  weightG: number
  peakWeightG: number
  weightAvailable: boolean
}

export class ScaleRemovalDetector {
  private lowWeightSinceMs: number | null = null
  private triggered = false

  /** 暂停、断开或切换停止模式时清除本轮保持时间，恢复后重新计时。 */
  cancelHold(): void {
    this.lowWeightSinceMs = null
  }

  reset(): void {
    this.lowWeightSinceMs = null
    this.triggered = false
  }

  sample(input: ScaleRemovalSample): boolean {
    if (this.triggered) return false
    const eligible =
      input.running &&
      input.planBound &&
      input.weightAvailable &&
      input.peakWeightG > SCALE_REMOVAL_PEAK_THRESHOLD_G
    if (!eligible || input.weightG > SCALE_REMOVAL_MAX_WEIGHT_G) {
      this.cancelHold()
      return false
    }
    if (this.lowWeightSinceMs == null) {
      this.lowWeightSinceMs = input.nowMs
      return false
    }
    if (input.nowMs - this.lowWeightSinceMs < SCALE_REMOVAL_HOLD_MS) return false
    this.triggered = true
    return true
  }
}
