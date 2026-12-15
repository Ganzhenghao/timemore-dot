<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { api, type BrewStats } from '../api/client'
import { usePlansStore } from '../stores/plans'

const plans = usePlansStore()
const stats = ref<BrewStats | null>(null)
const loading = ref(false)
const error = ref('')
const planId = ref<number | ''>('')
const beanName = ref('')
const startDate = ref('')
const endDate = ref('')

async function load(): Promise<void> {
  loading.value = true
  error.value = ''
  try {
    const start = startDate.value ? new Date(`${startDate.value}T00:00:00`).getTime() : undefined
    const end = endDate.value ? new Date(`${endDate.value}T23:59:59.999`).getTime() : undefined
    stats.value = await api.recordStats({
      planId: planId.value === '' ? undefined : planId.value,
      beanName: beanName.value.trim() || undefined,
      startDate: Number.isFinite(start) ? start : undefined,
      endDate: Number.isFinite(end) ? end : undefined,
    })
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    loading.value = false
  }
}

function formatNumber(value: number | null, digits = 1): string {
  return value == null || !Number.isFinite(value) ? '—' : value.toFixed(digits)
}

function formatDuration(value: number | null): string {
  if (value == null) return '—'
  const totalSeconds = Math.round(value / 1000)
  return `${Math.floor(totalSeconds / 60)}:${String(totalSeconds % 60).padStart(2, '0')}`
}

onMounted(() => {
  if (!plans.loaded) void plans.load()
  void load()
})
</script>

<template>
  <div class="stats">
    <header class="page-head">
      <h1>冲煮统计</h1>
      <button class="btn tiny" type="button" :disabled="loading" @click="load">{{ loading ? '更新中…' : '更新统计' }}</button>
    </header>

    <form class="filters" @submit.prevent="load">
      <select v-model="planId" aria-label="按计划筛选">
        <option value="">全部计划</option>
        <option v-for="plan in plans.list" :key="plan.id" :value="plan.id">{{ plan.name }}</option>
      </select>
      <input v-model="beanName" type="search" placeholder="搜索豆名" aria-label="按豆名筛选" />
      <label>从 <input v-model="startDate" type="date" aria-label="开始日期" /></label>
      <label>至 <input v-model="endDate" type="date" aria-label="结束日期" /></label>
      <button class="btn tiny primary" type="submit">筛选</button>
    </form>

    <div v-if="error" class="state error" role="alert">
      <span>统计加载失败：{{ error }}</span>
      <button class="btn tiny" type="button" @click="load">重试</button>
    </div>
    <div v-else-if="loading && !stats" class="state">正在加载统计…</div>
    <div v-else-if="stats && stats.total === 0" class="state">当前筛选范围内没有冲煮记录</div>
    <template v-else-if="stats">
      <section class="metrics" aria-label="统计摘要">
        <article><span>冲煮杯数</span><strong class="num">{{ stats.total }}</strong></article>
        <article><span>平均时长</span><strong class="num">{{ formatDuration(stats.averageDurationMs) }}</strong></article>
        <article><span>平均粉水比</span><strong class="num">{{ stats.averageRatio == null ? '—' : `1:${formatNumber(stats.averageRatio)}` }}</strong></article>
        <article><span>平均注水量</span><strong class="num">{{ formatNumber(stats.averageWaterTotal) }} g</strong></article>
        <article><span>平均峰值流速</span><strong class="num">{{ formatNumber(stats.averagePeakFlow) }} g/s</strong></article>
        <article><span>平均评分</span><strong class="num">{{ formatNumber(stats.averageRating) }} / 5</strong></article>
      </section>

      <section class="card">
        <h2>每日冲煮</h2>
        <div class="daily">
          <div v-for="day in stats.daily" :key="day.date" class="day-row">
            <time class="num">{{ day.date }}</time>
            <div class="bar-track"><i :style="{ width: `${Math.max(4, (day.count / Math.max(...stats.daily.map((item) => item.count))) * 100)}%` }"></i></div>
            <span class="num">{{ day.count }} 杯</span>
            <span class="num rating">{{ day.averageRating == null ? '—' : `★ ${formatNumber(day.averageRating)}` }}</span>
          </div>
        </div>
      </section>

      <div class="groups">
        <section class="card">
          <h2>按咖啡豆</h2>
          <table><thead><tr><th>咖啡豆</th><th>杯数</th><th>平均时长</th><th>平均评分</th></tr></thead>
            <tbody><tr v-for="item in stats.byBean" :key="item.name"><td>{{ item.name }}</td><td>{{ item.count }}</td><td>{{ formatDuration(item.averageDurationMs) }}</td><td>{{ formatNumber(item.averageRating) }}</td></tr></tbody>
          </table>
        </section>
        <section class="card">
          <h2>按冲煮计划</h2>
          <table><thead><tr><th>计划</th><th>杯数</th><th>平均时长</th><th>平均评分</th></tr></thead>
            <tbody><tr v-for="item in stats.byPlan" :key="item.name"><td>{{ item.name }}</td><td>{{ item.count }}</td><td>{{ formatDuration(item.averageDurationMs) }}</td><td>{{ formatNumber(item.averageRating) }}</td></tr></tbody>
          </table>
        </section>
      </div>
    </template>
  </div>
</template>

<style scoped>
.stats { max-width: 1200px; margin: 0 auto; padding: 24px 32px; display: flex; flex-direction: column; gap: 18px; }
.page-head { display: flex; align-items: center; justify-content: space-between; }
h1 { font-size: 20px; font-weight: 400; }
.filters { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.filters input, .filters select { min-height: 34px; padding: 5px 9px; border: 1px solid var(--bd); border-radius: 4px; background: var(--bg-soft); color: var(--tx); }
.filters label { display: flex; align-items: center; gap: 6px; color: var(--tx-mute); font-size: 12px; }
.state { display: flex; align-items: center; justify-content: center; gap: 14px; min-height: 180px; color: var(--tx-mute); }
.error { color: var(--err); }
.metrics { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
.metrics article, .card { padding: 16px 18px; border: 1px solid var(--bd); border-radius: 6px; background: var(--bg-soft); }
.metrics article { display: flex; flex-direction: column; gap: 8px; color: var(--tx-mute); font-size: 12px; }
.metrics strong { color: var(--ac); font-size: 20px; font-weight: 500; }
.card h2 { margin-bottom: 14px; font-size: 14px; font-weight: 500; }
.daily { display: flex; flex-direction: column; gap: 10px; }
.day-row { display: grid; grid-template-columns: 100px 1fr 55px 85px; align-items: center; gap: 12px; font-size: 12px; }
.bar-track { height: 8px; border-radius: 5px; background: var(--bg-raise); overflow: hidden; }
.bar-track i { display: block; height: 100%; border-radius: inherit; background: var(--ac); }
.rating { color: var(--ac); text-align: right; }
.groups { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
table { width: 100%; border-collapse: collapse; font-size: 12px; }
th, td { padding: 8px 6px; border-bottom: 1px solid var(--bd); text-align: left; }
th { color: var(--tx-mute); font-weight: 400; }
@media (max-width: 760px) { .stats { padding: 18px; } .metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); } .groups { grid-template-columns: 1fr; } .day-row { grid-template-columns: 82px 1fr 45px; } .rating { display: none; } }
</style>
