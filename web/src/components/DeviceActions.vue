<script setup lang="ts">
/**
 * 顶栏设备操作：重连 / 断开 / 关机。
 * 图标按钮靠 title/aria-label 消歧，常态与顶栏其它元素同色，红色只在悬停关机时出现。
 */
import { ref } from 'vue'
import { useDeviceStore } from '../stores/device'
import { useToastStore } from '../stores/toast'
import ConfirmDialog from './ConfirmDialog.vue'

const device = useDeviceStore()
const toast = useToastStore()

const reconnecting = ref(false)
const disconnecting = ref(false)
const powerOffConfirm = ref(false)

async function reconnect(): Promise<void> {
  reconnecting.value = true
  try {
    await device.reconnect()
    toast.push('秤已重新连接', 'ok')
  } catch (e) {
    toast.push(`重连失败: ${(e as Error).message}`, 'err')
  } finally {
    reconnecting.value = false
  }
}

async function disconnect(): Promise<void> {
  disconnecting.value = true
  try {
    await device.disconnect()
    toast.push('已断开连接', 'info')
  } catch (e) {
    toast.push(`断开失败: ${(e as Error).message}`, 'err')
  } finally {
    disconnecting.value = false
  }
}

async function confirmPowerOff(): Promise<void> {
  try {
    const ok = await device.ensureScale().powerOff()
    toast.push(ok ? '关机指令已发送' : '关机指令未确认（秤可能已断开）', ok ? 'ok' : 'warn')
  } catch (e) {
    toast.push(`发送失败: ${(e as Error).message}`, 'err')
  }
}
</script>

<template>
  <div class="dev-actions" role="group" aria-label="设备操作">
    <button
      type="button"
      class="dev-action"
      title="重新连接"
      aria-label="重新连接"
      :disabled="reconnecting || disconnecting"
      :aria-busy="reconnecting || undefined"
      @click="reconnect"
    >
      <svg
        width="16"
        height="16"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        stroke-width="1.5"
        stroke-linecap="round"
        stroke-linejoin="round"
        :class="{ spinning: reconnecting }"
        aria-hidden="true"
      >
        <path d="M13 8a5 5 0 1 1-1.6-3.7" />
        <path d="M13 2.5V5.5H10" />
      </svg>
    </button>

    <button
      type="button"
      class="dev-action"
      title="断开连接"
      aria-label="断开连接"
      :disabled="reconnecting || disconnecting"
      :aria-busy="disconnecting || undefined"
      @click="disconnect"
    >
      <svg
        width="16"
        height="16"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        stroke-width="1.5"
        stroke-linecap="round"
        aria-hidden="true"
      >
        <circle cx="8" cy="8" r="5.2" />
        <path d="M4.5 11.5l7-7" />
      </svg>
    </button>

    <button
      type="button"
      class="dev-action danger"
      title="关闭电子秤"
      aria-label="关闭电子秤"
      :disabled="reconnecting || disconnecting"
      @click="powerOffConfirm = true"
    >
      <svg
        width="16"
        height="16"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        stroke-width="1.5"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="M8 2.2V8" />
        <path d="M11.6 4.6a5 5 0 1 1-7.2 0" />
      </svg>
    </button>
  </div>

  <ConfirmDialog
    v-model:open="powerOffConfirm"
    title="关闭电子秤？"
    message="将发送关机指令，秤会进入关机/休眠状态，可随时通过秤上的按键重新开机。"
    confirm-text="关机"
    danger
    @confirm="confirmPowerOff"
  />
</template>

<style scoped>
.dev-actions {
  display: flex;
  align-items: center;
  gap: 2px;
  padding-left: 10px;
  border-left: 1px solid var(--bd);
  flex-shrink: 0;
}

.dev-action {
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  border-radius: 4px;
  color: var(--tx-mute);
  transition: background 0.15s, color 0.15s;
}

.dev-action:hover:not(:disabled) {
  background: var(--bg-raise);
  color: var(--tx);
}

.dev-action:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.dev-action.danger:hover:not(:disabled),
.dev-action.danger:focus-visible {
  color: var(--err);
  background: rgba(224, 85, 85, 0.12);
}

@media (prefers-reduced-motion: no-preference) {
  .spinning {
    animation: spin 0.9s linear infinite;
  }
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
