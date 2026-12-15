<script setup lang="ts">
/**
 * 开关：Chrome 尚未支持 input switch 属性，采用 styled checkbox + role="switch"
 * （modern-web-guidance switch 指南的回退方案），行为与原生 checkbox 一致。
 * hideLabel 用于设置页这类标题在卡片左侧、开关独立成行的场景，文字转入 sr-only。
 */
defineProps<{ modelValue: boolean; label: string; disabled?: boolean; hideLabel?: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [v: boolean] }>()

function onInput(e: Event): void {
  emit('update:modelValue', (e.target as HTMLInputElement).checked)
}
</script>

<template>
  <label class="switch-row" :class="{ disabled }">
    <span class="switch-label" :class="{ 'sr-only': hideLabel }">{{ label }}</span>
    <input
      :id="`sw-${label}`"
      type="checkbox"
      role="switch"
      class="switch-input"
      :checked="modelValue"
      :disabled="disabled"
      :aria-label="hideLabel ? label : undefined"
      @change="onInput"
    />
  </label>
</template>

<style scoped>
.switch-row {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  cursor: pointer;
  user-select: none;
}

.switch-row.disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.switch-label {
  font-size: 13px;
  color: var(--tx-mute);
}

.switch-label.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  border: 0;
  clip: rect(0 0 0 0);
  clip-path: inset(50%);
  overflow: hidden;
  white-space: nowrap;
}

.switch-input {
  appearance: none;
  width: 38px;
  height: 21px;
  border-radius: 999px;
  background: var(--bg-raise);
  border: 1px solid var(--bd-strong);
  position: relative;
  cursor: pointer;
  transition: background 0.2s, border-color 0.2s;
  margin: 0;
  flex-shrink: 0;
}

.switch-input::before {
  content: '';
  position: absolute;
  top: 2px;
  left: 2px;
  width: 15px;
  height: 15px;
  border-radius: 50%;
  background: var(--tx-mute);
  transition:
    transform 0.2s,
    background 0.2s;
}

.switch-input:checked {
  background: linear-gradient(135deg, var(--ac), var(--ac-bright));
  border-color: transparent;
}

.switch-input:checked::before {
  transform: translateX(17px);
  background: var(--bg);
}

.switch-input:focus-visible {
  outline: 2px solid var(--ac);
  outline-offset: 2px;
}
</style>
