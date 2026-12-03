<script setup lang="ts">
/**
 * 方案 A 右侧滑出配置抽屉：覆盖在右栏上方，保持左栏重量读数与主操作始终可见。
 * 支持遮罩点击、Esc 关闭及冲煮开始后自动收起。
 */
import { onBeforeUnmount, onMounted } from 'vue'

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ close: [] }>()

function onKeydown(e: KeyboardEvent): void {
  if (props.open && e.key === 'Escape') {
    e.preventDefault()
    emit('close')
  }
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <Transition name="drawer-fade">
    <div v-if="open" class="drawer-backdrop" @click.self="emit('close')">
      <aside class="drawer-panel" role="dialog" aria-modal="true" aria-label="冲煮计划与参数配置">
        <header class="drawer-head">
          <div>
            <h2 class="drawer-title">冲煮计划与参数配置</h2>
            <p class="drawer-sub">修改即刻生效，完成后可直接点击左侧预备按钮</p>
          </div>
          <button type="button" class="drawer-done" @click="emit('close')">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <polyline points="20 6 9 17 4 12" />
            </svg>
            <span>完成</span>
          </button>
        </header>

        <div class="drawer-body">
          <slot />
        </div>
      </aside>
    </div>
  </Transition>
</template>

<style scoped>
.drawer-backdrop {
  position: absolute;
  inset: 0;
  z-index: 25;
  display: flex;
  justify-content: flex-end;
  background: rgba(6, 6, 6, 0.58);
  backdrop-filter: blur(2px);
}

.drawer-panel {
  width: min(540px, 100%);
  height: 100%;
  display: flex;
  flex-direction: column;
  background: #131313;
  border-left: 1px solid var(--bd-strong);
  box-shadow: -14px 0 36px rgba(0, 0, 0, 0.55);
}

.drawer-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 18px;
  border-bottom: 1px solid var(--bd);
  background: #171717;
  flex-shrink: 0;
}

.drawer-title {
  font-size: 14px;
  font-weight: 500;
  color: var(--tx);
}

.drawer-sub {
  margin-top: 2px;
  font-size: 11px;
  color: var(--tx-faint);
}

.drawer-done {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 30px;
  padding: 0 12px;
  border-radius: 5px;
  border: 1px solid rgba(200, 169, 110, 0.45);
  background: rgba(200, 169, 110, 0.14);
  color: var(--ac-bright);
  font-size: 12px;
  flex-shrink: 0;
  transition: background 0.15s;
}

.drawer-done:hover {
  background: rgba(200, 169, 110, 0.24);
}

.drawer-body {
  flex: 1;
  overflow-y: auto;
  padding: 16px 18px 22px;
}

.drawer-fade-enter-active,
.drawer-fade-leave-active {
  transition: opacity 0.18s ease;
}

.drawer-fade-enter-active .drawer-panel,
.drawer-fade-leave-active .drawer-panel {
  transition: transform 0.2s ease;
}

.drawer-fade-enter-from,
.drawer-fade-leave-to {
  opacity: 0;
}

.drawer-fade-enter-from .drawer-panel,
.drawer-fade-leave-to .drawer-panel {
  transform: translateX(24px);
}
</style>
