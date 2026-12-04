<script setup lang="ts">
/**
 * 历史记录分页器：每页条数 + 页码窗口 + 跳页输入。
 * 只展示并抛出意图，不持有分页状态；非法跳页就地提示，不抛事件。
 */
import { computed, ref, watch } from 'vue'

const props = withDefaults(
  defineProps<{
    page: number
    size: number
    total: number
    loading?: boolean
    sizes?: number[]
  }>(),
  { loading: false, sizes: () => [10, 20, 50] },
)

const emit = defineEmits<{ change: [payload: { page?: number; size?: number }] }>()

const jumpText = ref('')
const jumpError = ref('')

const totalPages = computed(() => Math.max(1, Math.ceil(props.total / props.size)))

/** 页码窗口：首末页必显 + 当前页 ±1，其余折叠为省略号；总页数不多时全显 */
const pageItems = computed<Array<number | '…'>>(() => {
  const last = totalPages.value
  if (last <= 7) return Array.from({ length: last }, (_, i) => i + 1)
  const left = Math.max(2, props.page - 1)
  const right = Math.min(last - 1, props.page + 1)
  const items: Array<number | '…'> = [1]
  if (left > 2) items.push('…')
  for (let i = left; i <= right; i++) items.push(i)
  if (right < last - 1) items.push('…')
  items.push(last)
  return items
})

// 外部页码变化（筛选、删除后回退等）时清掉上一次的跳页提示
watch(
  () => [props.page, props.size, props.total],
  () => {
    jumpError.value = ''
  },
)

function go(page: number): void {
  if (props.loading) return
  const next = Math.min(totalPages.value, Math.max(1, page))
  if (next === props.page) return
  emit('change', { page: next })
}

function onSizeChange(e: Event): void {
  const next = Number((e.target as HTMLSelectElement).value)
  if (!Number.isFinite(next) || next === props.size) return
  emit('change', { size: next })
}

function onJump(): void {
  const text = jumpText.value.trim()
  const n = Number(text)
  if (text === '' || !Number.isInteger(n) || n < 1 || n > totalPages.value) {
    jumpError.value = `请输入 1–${totalPages.value} 之间的整数页码`
    return
  }
  jumpError.value = ''
  jumpText.value = ''
  go(n)
}
</script>

<template>
  <nav class="pager" aria-label="分页导航">
    <p class="pager-info" aria-live="polite">
      共 <span class="num">{{ total }}</span> 条 · 第 <span class="num">{{ page }}</span> /
      <span class="num">{{ totalPages }}</span> 页
    </p>

    <div class="pager-ctl">
      <label class="pager-field">
        每页
        <select
          class="pager-select num"
          :value="size"
          :disabled="loading"
          aria-label="每页条数"
          @change="onSizeChange"
        >
          <option v-for="n in sizes" :key="n" :value="n">{{ n }}</option>
        </select>
        条
      </label>

      <div class="pager-pages">
        <button
          class="pager-btn"
          type="button"
          aria-label="上一页"
          :disabled="loading || page <= 1"
          @click="go(page - 1)"
        >
          ‹
        </button>
        <template v-for="item in pageItems" :key="item">
          <span v-if="item === '…'" class="pager-gap" aria-hidden="true">…</span>
          <button
            v-else
            class="pager-btn num"
            type="button"
            :aria-label="`第 ${item} 页`"
            :aria-current="item === page ? 'page' : undefined"
            :disabled="loading"
            @click="go(item)"
          >
            {{ item }}
          </button>
        </template>
        <button
          class="pager-btn"
          type="button"
          aria-label="下一页"
          :disabled="loading || page >= totalPages"
          @click="go(page + 1)"
        >
          ›
        </button>
      </div>

      <form class="pager-jump" @submit.prevent="onJump">
        <label class="pager-field">
          跳至
          <input
            v-model="jumpText"
            class="pager-input num"
            type="text"
            inputmode="numeric"
            autocomplete="off"
            aria-label="跳转到页码"
            :placeholder="String(page)"
            :disabled="loading"
          />
        </label>
        <button class="pager-btn" type="submit" :disabled="loading">确定</button>
      </form>
    </div>

    <p v-if="jumpError" class="pager-error" role="alert">{{ jumpError }}</p>
  </nav>
</template>

<style scoped>
.pager {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
}

.pager-info {
  margin: 0;
  font-size: 12px;
  color: var(--tx-mute);
}

.pager-ctl {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
}

.pager-field {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--tx-mute);
}

.pager-select,
.pager-input {
  height: 26px;
  padding: 0 6px;
  font-size: 12px;
  color: var(--tx);
  background: var(--bg-raise);
  border: 1px solid var(--bd);
  border-radius: 4px;
}

.pager-input {
  width: 52px;
}

.pager-pages {
  display: flex;
  align-items: center;
  gap: 2px;
}

.pager-btn {
  min-width: 26px;
  height: 26px;
  padding: 0 8px;
  font-size: 12px;
  color: var(--tx);
  background: var(--bg-soft);
  border: 1px solid var(--bd-strong);
  border-radius: 4px;
  cursor: pointer;
}

.pager-btn:hover:not(:disabled) {
  background: var(--bg-raise);
}

.pager-btn[aria-current='page'] {
  font-weight: 600;
  color: #141414;
  background: var(--ac);
  border-color: var(--ac);
}

.pager-btn:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

.pager-gap {
  padding: 0 2px;
  color: var(--tx-mute);
}

.pager-jump {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.pager-error {
  flex-basis: 100%;
  margin: 0;
  font-size: 12px;
  color: var(--err);
}
</style>
