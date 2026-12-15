<script setup lang="ts">
/**
 * 历史冲煮记录：主从双栏（左侧分页表格 + 右侧详情）。
 * 详情含曲线 + 计划对比 + 评分备注编辑 + 删除；表格遵循语义化 thead/th；删除需确认。
 */
import { computed, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref } from 'vue'
import { api, type BrewRecordDetail, type BrewRecordRow } from '../api/client'
import { useToastStore } from '../stores/toast'
import { usePlansStore } from '../stores/plans'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import BrewChart from '../components/BrewChart.vue'
import HistoryPager from '../components/HistoryPager.vue'
import ToggleSwitch from '../components/ToggleSwitch.vue'
import { effectiveSteps, formatClock, scaleFor, targetCurve } from '../core/planModel'
import type { SessionSample } from '../core/brewSession'

const toast = useToastStore()
const plans = usePlansStore()

/** 每页条数可选项；上限 50 与后端 pageQuery 的 size 限制一致 */
const SIZE_OPTIONS = [10, 20, 50]
const SIZE_STORAGE_KEY = 'history:pageSize'

function readStoredSize(): number {
  const raw = Number(localStorage.getItem(SIZE_STORAGE_KEY))
  return SIZE_OPTIONS.includes(raw) ? raw : 10
}

const rows = ref<BrewRecordRow[]>([])
const total = ref(0)
const page = ref(1)
const size = ref(readStoredSize())
const loading = ref(false)
const loadError = ref('')
/** 递增令牌：连续翻页/跳页时丢弃过期的查询响应，避免旧结果覆盖新结果 */
let loadToken = 0
const tableWrapRef = ref<HTMLElement | null>(null)

// 筛选条件
const filterPlanId = ref<number | ''>('')
const filterBean = ref('')
const filterStartDate = ref('')
const filterEndDate = ref('')
interface AppliedHistoryFilter {
  planId: number | ''
  beanName: string
  startDate: string
  endDate: string
}
const appliedFilter = ref<AppliedHistoryFilter>({
  planId: '',
  beanName: '',
  startDate: '',
  endDate: '',
})

const detail = ref<{
  id: number
  samples: SessionSample[]
  planName: string | null
  samplesInvalid: boolean
} | null>(null)
const detailRow = ref<BrewRecordDetail | null>(null)
const compareDetail = ref<{
  id: number
  row: BrewRecordDetail
  samples: SessionSample[]
} | null>(null)
const showFlow = ref(false)
const historyScaleTarget = ref(true)
const ratingDraft = ref(0)
const notesDraft = ref('')
const beanDraft = ref('')
const grindDraft = ref('')
const tempDraft = ref('')
const dripperDraft = ref('')
const deleteConfirm = ref(false)
const deletingId = ref<number | null>(null)

const totalPages = computed(() => Math.max(1, Math.ceil(total.value / size.value)))
const hasFilter = computed(
  () =>
    appliedFilter.value.planId !== '' ||
    appliedFilter.value.beanName !== '' ||
    appliedFilter.value.startDate !== '' ||
    appliedFilter.value.endDate !== '',
)
const hasDraftFilter = computed(
  () => filterPlanId.value !== '' || filterBean.value.trim() !== '' || filterStartDate.value !== '' || filterEndDate.value !== '',
)
/** 库里一条记录都没有（区别于「筛选后无结果」），右栏给首次使用引导而不是「未选择」 */
const noRecordsAtAll = computed(() => total.value === 0 && !hasFilter.value && !loading.value)

function parseSamples(raw: BrewRecordDetail['samples']): SessionSample[] {
  return raw ? raw.t.map((t, i) => ({ t, w: raw.w[i]! / 10, f: raw.f[i]! / 10 })) : []
}

async function load(): Promise<void> {
  const token = ++loadToken
  loading.value = true
  loadError.value = ''
  try {
    const filter = appliedFilter.value
    const startDate = filter.startDate ? new Date(`${filter.startDate}T00:00:00`).getTime() : undefined
    const endDate = filter.endDate ? new Date(`${filter.endDate}T23:59:59.999`).getTime() : undefined
    const r = await api.recordPageQuery({
      page: page.value,
      size: size.value,
      planId: filter.planId === '' ? undefined : filter.planId,
      beanName: filter.beanName || undefined,
      startDate: Number.isFinite(startDate) ? startDate : undefined,
      endDate: Number.isFinite(endDate) ? endDate : undefined,
    })
    if (token !== loadToken) return
    rows.value = r.list
    total.value = r.total
    // 删除当前页末条或筛选收窄后页码可能越界，回退到最后一页重查一次，避免停在空页
    const last = Math.max(1, Math.ceil(r.total / size.value))
    if (page.value > last) {
      page.value = last
      await load()
    }
  } catch (e) {
    if (token === loadToken) loadError.value = (e as Error).message
  } finally {
    if (token === loadToken) loading.value = false
  }
}

/** 翻页后回到表格顶部：滚动容器是表格包裹层，不是 window */
function scrollTableTop(): void {
  if (tableWrapRef.value) tableWrapRef.value.scrollTop = 0
}

function goPage(next: number): void {
  const target = Math.min(totalPages.value, Math.max(1, next))
  if (target === page.value) return
  page.value = target
  scrollTableTop()
  void load()
}

function changeSize(next: number): void {
  if (!SIZE_OPTIONS.includes(next) || next === size.value) return
  size.value = next
  page.value = 1
  localStorage.setItem(SIZE_STORAGE_KEY, String(next))
  scrollTableTop()
  void load()
}

function onPagerChange(payload: { page?: number; size?: number }): void {
  if (payload.size != null) changeSize(payload.size)
  else if (payload.page != null) goPage(payload.page)
}

function applyFilter(): void {
  appliedFilter.value = {
    planId: filterPlanId.value,
    beanName: filterBean.value.trim(),
    startDate: filterStartDate.value,
    endDate: filterEndDate.value,
  }
  page.value = 1
  void load()
}

function resetFilter(): void {
  filterPlanId.value = ''
  filterBean.value = ''
  filterStartDate.value = ''
  filterEndDate.value = ''
  applyFilter()
}

onMounted(() => {
  void load()
})

async function openDetail(row: BrewRecordRow): Promise<void> {
  try {
    const d = await api.recordGetById(row.id)
    const plan = d.planId != null ? plans.list.find((p) => p.id === d.planId) : null
    detail.value = {
      id: d.id,
      samples: parseSamples(d.samples),
      planName: d.planName ?? plan?.name ?? null,
      samplesInvalid: d.samplesInvalid ?? false,
    }
    detailRow.value = d
    if (compareDetail.value?.id === d.id) compareDetail.value = null
    historyScaleTarget.value = true
    ratingDraft.value = d.rating ?? 0
    notesDraft.value = d.notes ?? ''
    beanDraft.value = d.beanName ?? ''
    grindDraft.value = d.grindSetting ?? ''
    tempDraft.value = d.waterTemp != null ? String(d.waterTemp) : ''
    dripperDraft.value = d.dripper ?? ''
  } catch (e) {
    toast.push(`加载详情失败: ${(e as Error).message}`, 'err')
  }
}

async function toggleCompare(row: BrewRecordRow): Promise<void> {
  if (compareDetail.value?.id === row.id) {
    compareDetail.value = null
    return
  }
  if (!detailRow.value) {
    await openDetail(row)
    return
  }
  if (detailRow.value.id === row.id) return
  try {
    const d = await api.recordGetById(row.id)
    compareDetail.value = { id: d.id, row: d, samples: parseSamples(d.samples) }
  } catch (e) {
    toast.push(`加载对比记录失败: ${(e as Error).message}`, 'err')
  }
}

/** 关闭详情：窄屏收起滑出面板，宽屏回到占位提示 */
function closeDetail(): void {
  detail.value = null
  detailRow.value = null
  compareDetail.value = null
}

function onKeydown(e: KeyboardEvent): void {
  // 删除确认框自身用原生 dialog 处理 Esc，避免连带清掉详情
  if (e.key !== 'Escape' || deleteConfirm.value || !detailRow.value) return
  closeDetail()
}

// 视图被 KeepAlive 缓存，仅在激活期间监听 Esc，避免其他标签页按键影响历史详情
onActivated(() => window.addEventListener('keydown', onKeydown))
onDeactivated(() => window.removeEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))

async function savePatch(): Promise<void> {
  if (!detailRow.value) return
  const tempNum = tempDraft.value.trim() ? Number(tempDraft.value.trim()) : null
  if (tempNum !== null && (!Number.isFinite(tempNum) || tempNum < 0 || tempNum > 100)) {
    toast.push('水温需在 0–100 °C 之间', 'warn')
    return
  }
  try {
    await api.recordUpdate(detailRow.value.id, {
      rating: ratingDraft.value || null,
      notes: notesDraft.value,
      beanName: beanDraft.value.trim() || null,
      grindSetting: grindDraft.value.trim() || null,
      waterTemp: tempNum,
      dripper: dripperDraft.value.trim() || null,
    })
    toast.push('已保存', 'ok')
    await load()
  } catch (e) {
    toast.push(`保存失败: ${(e as Error).message}`, 'err')
  }
}

async function confirmDelete(): Promise<void> {
  if (deletingId.value == null) return
  try {
    await api.recordDelete(deletingId.value)
    if (detailRow.value?.id === deletingId.value) {
      detail.value = null
      detailRow.value = null
    }
    if (compareDetail.value?.id === deletingId.value) {
      compareDetail.value = null
    }
    deletingId.value = null
    toast.push('记录已删除', 'info')
    await load()
  } catch (e) {
    toast.push(`删除记录失败: ${(e as Error).message}`, 'err')
  }
}

function exportRecords(format: 'json' | 'csv', filtered: boolean): void {
  const query = new URLSearchParams({ format })
  if (filtered) {
    const filter = appliedFilter.value
    if (filter.planId !== '') query.set('planId', String(filter.planId))
    if (filter.beanName) query.set('beanName', filter.beanName)
    if (filter.startDate) query.set('startDate', String(new Date(`${filter.startDate}T00:00:00`).getTime()))
    if (filter.endDate) query.set('endDate', String(new Date(`${filter.endDate}T23:59:59.999`).getTime()))
  }
  const anchor = document.createElement('a')
  anchor.href = `/api/brewRecord/export?${query}`
  anchor.download = format === 'json' ? 'timemore-backup.json' : 'timemore-records.csv'
  anchor.click()
}

function fmtDate(ms: number): string {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

function fmtDuration(ms: number | null): string {
  return ms != null ? formatClock(ms / 1000) : '—'
}

const detailPlan = computed(() => {
  const row = detailRow.value
  if (!row) return null
  // 优先用保存时刻的计划快照，不受计划后续修改/删除影响；旧记录回退实时查询
  const snap = row.planSnapshot
  if (snap) {
    return {
      name: row.planName ?? snap.name,
      coffeeWeight: snap.coffeeWeight,
      ratio: snap.ratio,
      steps: snap.steps,
    }
  }
  if (row.planId == null) return null
  return plans.list.find((p) => p.id === row.planId) ?? null
})

const detailScale = computed(() => scaleFor(detailPlan.value, detailRow.value?.coffeeWeight, true))

const detailStepsForChart = computed(() => {
  if (!detailPlan.value) return null
  return effectiveSteps(detailPlan.value, detailRow.value?.coffeeWeight, historyScaleTarget.value)
})

const detailTargetCurve = computed(() => {
  return detailStepsForChart.value ? targetCurve(detailStepsForChart.value) : null
})

const detailScaleHint = computed(() => {
  const plan = detailPlan.value
  const row = detailRow.value
  if (!plan || !row) return ''
  const sc = detailScale.value
  if (sc == null) return '记录或计划未设粉量，按原计划对比'
  if (!historyScaleTarget.value) return `当前按原计划（${plan.coffeeWeight}g）对比`
  if (Math.abs(sc - 1) <= 1e-6) return `粉量与计划一致（${plan.coffeeWeight}g）`
  return `已按记录 ${row.coffeeWeight}g / 计划 ${plan.coffeeWeight}g 换算`
})
</script>

<template>
  <div class="history">
    <div class="history-main">
      <header class="page-head">
        <h1>历史冲煮记录</h1>
        <div class="head-actions">
          <button class="btn tiny" type="button" @click="exportRecords('json', true)">导出筛选 JSON</button>
          <button class="btn tiny" type="button" @click="exportRecords('csv', true)">导出筛选 CSV</button>
          <button class="btn tiny" type="button" @click="exportRecords('json', false)">备份全部数据</button>
          <span class="total num">{{ total }} 条</span>
        </div>
      </header>

      <form class="filter-bar" role="search" aria-label="筛选历史记录" @submit.prevent="applyFilter">
        <select v-model="filterPlanId" class="filter-control" aria-label="按计划筛选">
          <option value="">全部计划</option>
          <option v-for="p in plans.list" :key="p.id" :value="p.id">{{ p.name }}</option>
        </select>
        <input
          v-model="filterBean"
          class="filter-control"
          type="text"
          placeholder="搜索豆名…"
          aria-label="按豆名搜索"
        />
        <input
          v-model="filterStartDate"
          class="filter-control num"
          type="date"
          aria-label="开始日期"
        />
        <span class="filter-sep">至</span>
        <input
          v-model="filterEndDate"
          class="filter-control num"
          type="date"
          aria-label="结束日期"
        />
        <button class="btn primary tiny" type="submit">查询</button>
        <button v-if="hasFilter || hasDraftFilter" class="btn tiny" type="button" @click="resetFilter">重置</button>
      </form>

      <div ref="tableWrapRef" class="table-wrap">
        <div v-if="loadError" class="empty error-state" role="alert">
          <span>加载历史记录失败：{{ loadError }}</span>
          <button class="btn tiny" type="button" @click="load">重试</button>
        </div>
        <p v-else-if="rows.length === 0 && !loading" class="empty">
          {{ hasFilter ? '没有符合条件的记录' : '还没有冲煮记录' }}
        </p>
        <table v-else class="table">
          <thead>
            <tr>
              <th>时间</th>
              <th>豆名</th>
              <th>时长</th>
              <th>粉 / 水</th>
              <th>计划</th>
              <th>对比</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="r in rows"
              :key="r.id"
              :class="{ active: detailRow?.id === r.id, comparing: compareDetail?.id === r.id }"
              @click="openDetail(r)"
            >
              <td>
                <button
                  class="row-select num"
                  type="button"
                  :aria-current="detailRow?.id === r.id ? 'true' : undefined"
                  @click.stop="openDetail(r)"
                >
                  {{ fmtDate(r.startedAt) }}
                </button>
              </td>
              <td class="bean-cell">{{ r.beanName ?? '—' }}</td>
              <td class="num">{{ fmtDuration(r.durationMs) }}</td>
              <td class="num">
                {{ r.coffeeWeight ?? '—' }} / {{ r.waterTotal != null ? r.waterTotal.toFixed(1) : '—' }}
              </td>
              <td>{{ r.planName ?? plans.list.find((p) => p.id === r.planId)?.name ?? '—' }}</td>
              <td @click.stop>
                <button
                  class="btn tiny"
                  :class="{ primary: compareDetail?.id === r.id }"
                  type="button"
                  :disabled="detailRow?.id === r.id"
                  @click="toggleCompare(r)"
                >
                  {{ compareDetail?.id === r.id ? '对比中' : '对比' }}
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <HistoryPager :page="page" :size="size" :total="total" :loading="loading" @change="onPagerChange" />
    </div>

    <!-- 详情：宽屏为右侧栏，窄屏为右侧滑出面板 -->
    <aside class="history-detail" :class="{ open: !!(detail && detailRow) }" aria-label="记录详情">
      <section v-if="detail && detailRow" class="detail" data-shortcut-overlay>
        <div class="detail-head">
          <h2>{{ fmtDate(detailRow.startedAt) }}</h2>
          <div class="detail-head-actions">
            <button class="btn tiny" :class="{ primary: showFlow }" type="button" @click="showFlow = !showFlow">
              流速曲线
            </button>
            <button
              class="btn tiny danger"
              type="button"
              @click="deletingId = detailRow.id; deleteConfirm = true"
            >
              删除记录
            </button>
            <button class="btn tiny detail-close" type="button" aria-label="关闭详情" @click="closeDetail">
              关闭
            </button>
          </div>
        </div>
        <div v-if="compareDetail" class="compare-banner">
          <span class="compare-dot" aria-hidden="true"></span>
          <span>
            对比：<strong class="num">{{ fmtDate(compareDetail.row.startedAt) }}</strong>
            · 粉 {{ compareDetail.row.coffeeWeight ?? '—' }}g · 水 {{ compareDetail.row.waterTotal ?? '—' }}g · 时长
            {{ fmtDuration(compareDetail.row.durationMs) }}
          </span>
          <button class="btn tiny" type="button" @click="compareDetail = null">取消对比</button>
        </div>
        <div v-if="detailPlan" class="detail-scale">
          <ToggleSwitch
            v-model="historyScaleTarget"
            label="按本记录粉量换算目标曲线"
            :disabled="detailScale == null"
          />
          <span class="detail-scale-hint">{{ detailScaleHint }}</span>
        </div>
        <BrewChart
          :samples="detail.samples"
          :compare-samples="compareDetail?.samples ?? null"
          :compare-label="compareDetail ? fmtDate(compareDetail.row.startedAt).slice(5) : '对比'"
          :target-curve="detailTargetCurve"
          :steps="detailStepsForChart"
          :show-flow="showFlow"
          :height="220"
        />
        <p v-if="detail.samplesInvalid" class="curve-warning" role="status">此记录的曲线数据已损坏，参数和备注仍可查看与编辑。</p>

        <div class="detail-grid">
          <div class="d-item"><span>时长</span><b class="num">{{ fmtDuration(detailRow.durationMs) }}</b></div>
          <div class="d-item"><span>粉量</span><b class="num">{{ detailRow.coffeeWeight ?? '—' }} g</b></div>
          <div class="d-item"><span>总水量</span><b class="num">{{ detailRow.waterTotal ?? '—' }} g</b></div>
          <div class="d-item"><span>峰值流速</span><b class="num">{{ detailRow.peakFlow ?? '—' }} g/s</b></div>
          <div class="d-item"><span>平均流速</span><b class="num">{{ detailRow.avgFlow ?? '—' }} g/s</b></div>
          <div class="d-item"><span>计划</span><b>{{ detail.planName ?? '—' }}</b></div>
        </div>

        <div class="detail-meta-edit">
          <label class="meta-field">
            <span>豆名</span>
            <input v-model="beanDraft" type="text" maxlength="64" placeholder="如 埃塞 耶加雪菲" />
          </label>
          <label class="meta-field">
            <span>研磨度</span>
            <input v-model="grindDraft" type="text" maxlength="32" placeholder="如 C40 24格" />
          </label>
          <label class="meta-field">
            <span>水温 (°C)</span>
            <input v-model="tempDraft" class="num" type="text" inputmode="decimal" placeholder="如 92" />
          </label>
          <label class="meta-field">
            <span>滤杯</span>
            <input v-model="dripperDraft" type="text" maxlength="32" placeholder="如 V60" />
          </label>
        </div>

        <div class="detail-notes">
          <label class="notes-field">
            <span>评分</span>
            <select v-model.number="ratingDraft">
              <option :value="0">未评分</option>
              <option v-for="n in 5" :key="n" :value="n">{{ '★'.repeat(n) }}</option>
            </select>
          </label>
          <label class="notes-field">
            <span>备注</span>
            <textarea v-model="notesDraft" rows="3" maxlength="2000"></textarea>
          </label>
          <button class="btn primary tiny" type="button" @click="savePatch()">保存</button>
        </div>
      </section>
      <div v-else class="detail-empty">
        <svg class="detail-empty-icon" viewBox="0 0 64 44" aria-hidden="true" focusable="false">
          <path class="detail-empty-axis" d="M2 42H62" />
          <path class="detail-empty-curve" d="M6 40 14 28h10l10-14h12l8 10" />
          <circle class="detail-empty-dot" cx="14" cy="28" r="2.2" />
          <circle class="detail-empty-dot" cx="34" cy="14" r="2.2" />
          <circle class="detail-empty-dot" cx="54" cy="24" r="2.2" />
        </svg>
        <template v-if="noRecordsAtAll">
          <span class="detail-empty-title">还没有冲煮记录</span>
          <span class="detail-empty-hint">在「称量」页完成一次冲煮并保存后，就能在这里复盘曲线、参数与评分备注</span>
        </template>
        <template v-else>
          <span class="detail-empty-title">未选择记录</span>
          <span class="detail-empty-hint">点击左侧任意一行，查看这条冲煮的曲线、参数与评分备注</span>
          <span class="detail-empty-keys">键盘：<kbd>Tab</kbd> 选中时间列后按 <kbd>Enter</kbd></span>
        </template>
      </div>
    </aside>

    <ConfirmDialog
      v-model:open="deleteConfirm"
      title="删除冲煮记录？"
      message="删除后不可恢复。"
      confirm-text="删除"
      danger
      @confirm="confirmDelete"
    />
  </div>
</template>

<style scoped>
.history {
  position: relative;
  height: 100%;
  max-width: 1400px;
  margin: 0 auto;
  padding: 20px 24px;
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(360px, 420px);
  grid-template-rows: minmax(0, 1fr);
  gap: 20px;
}

/* 左栏：页头 + 筛选 + 可滚动表格 + 常驻分页器 */
.history-main {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
  min-height: 0;
}

/* 右栏：详情独立滚动，不随表格滚动 */
.history-detail {
  min-height: 0;
  overflow: auto;
  background: var(--bg-soft);
  border: 1px solid var(--bd);
  border-radius: 6px;
}

/* 空态：垂直居中，用与详情曲线同形的示意图标说明这里会出现什么 */
.detail-empty {
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 24px;
  text-align: center;
}

.detail-empty-icon {
  width: 80px;
  height: 55px;
  margin-bottom: 4px;
}

.detail-empty-axis {
  fill: none;
  stroke: var(--bd-strong);
  stroke-width: 1;
}

.detail-empty-curve {
  fill: none;
  stroke: var(--tx-faint);
  stroke-width: 1.6;
  stroke-linejoin: round;
  stroke-linecap: round;
}

.detail-empty-dot {
  fill: var(--ac);
  opacity: 0.55;
}

.detail-empty-title {
  font-size: 14px;
  color: var(--tx);
}

.detail-empty-hint {
  max-width: 340px;
  font-size: 12px;
  line-height: 1.7;
  color: var(--tx-mute);
  text-wrap: balance;
}

.detail-empty-keys {
  margin-top: 4px;
  font-size: 11px;
  color: var(--tx-mute);
}

.detail-empty-keys kbd {
  padding: 1px 5px;
  font-family: var(--num-font);
  font-size: 11px;
  color: var(--tx);
  background: var(--bg-raise);
  border: 1px solid var(--bd);
  border-radius: 3px;
}

.detail-close {
  display: none;
}

.page-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.page-head h1 {
  font-size: 20px;
  font-weight: 400;
}

.head-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  justify-content: flex-end;
}

.curve-warning,
.error-state {
  color: var(--err);
  font-size: 12px;
}

.total {
  color: var(--tx-mute);
  font-size: 13px;
}

.filter-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.filter-control {
  padding: 5px 8px;
  font-size: 12px;
  color: var(--tx);
  background: var(--bg-1);
  border: 1px solid var(--bd);
  border-radius: 4px;
}

.filter-sep {
  font-size: 12px;
  color: var(--tx-mute);
}

.bean-cell {
  max-width: 140px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

tr.comparing {
  background: rgba(111, 184, 232, 0.08);
}

.detail-head-actions {
  display: flex;
  gap: 8px;
  align-items: center;
}

.compare-banner {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  font-size: 12px;
  color: var(--tx-dim);
  background: rgba(111, 184, 232, 0.08);
  border: 1px solid rgba(111, 184, 232, 0.3);
  border-radius: 4px;
}

.compare-banner > span:nth-child(2) {
  flex: 1;
}

.compare-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #6fb8e8;
  flex-shrink: 0;
}

.detail-meta-edit {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.meta-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  color: var(--tx-mute);
}

.meta-field input {
  padding: 5px 8px;
  font-size: 12px;
  color: var(--tx);
  background: var(--bg-1);
  border: 1px solid var(--bd);
  border-radius: 4px;
}

.empty {
  text-align: center;
  color: var(--tx-mute);
  padding: 60px 0;
}

.table-wrap {
  flex: 1;
  min-height: 0;
  overflow: auto;
  border: 1px solid var(--bd);
  border-radius: 6px;
}

.table {
  width: 100%;
  border-collapse: collapse;
}

.table th {
  position: sticky;
  top: 0;
  z-index: 1;
  text-align: left;
  font-size: 11px;
  letter-spacing: 0.1em;
  color: var(--tx-mute);
  text-transform: uppercase;
  background: var(--bg-soft);
  border-bottom: 1px solid var(--bd);
  padding: 10px 14px;
  font-weight: 400;
}

.table td {
  padding: 10px 14px;
  font-size: 13px;
  border-top: 1px solid var(--bd);
  color: var(--tx);
}

.table tbody tr {
  cursor: pointer;
}

.table tbody tr:hover {
  background: var(--bg-soft);
}

.table tbody tr.active {
  background: rgba(200, 169, 110, 0.08);
}

.detail {
  padding: 16px 18px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.detail-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.detail-head h2 {
  font-size: 15px;
  font-weight: 400;
}

.detail-scale {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.detail-scale :deep(.switch-label) {
  font-size: 12px;
}

.detail-scale-hint {
  font-size: 12px;
  color: var(--tx-faint);
}

.detail-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 1px;
  background: var(--bd);
  border: 1px solid var(--bd);
  border-radius: 4px;
  overflow: hidden;
}

.d-item {
  background: var(--bg);
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  align-items: center;
}

.d-item span {
  font-size: 10px;
  letter-spacing: 0.15em;
  color: var(--tx-mute);
  text-transform: uppercase;
}

.d-item b {
  font-size: 14px;
  font-weight: 500;
}

.detail-notes {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.notes-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  color: var(--tx-mute);
}

.notes-field select,
.notes-field textarea {
  background: var(--bg-raise);
  border: 1px solid var(--bd-strong);
  border-radius: 4px;
  color: var(--tx);
  padding: 8px 10px;
  font-size: 13px;
}

.notes-field select {
  max-width: 140px;
}

.notes-field textarea {
  resize: vertical;
}

.detail-notes .btn {
  align-self: flex-end;
}

.btn {
  padding: 9px 16px;
  border-radius: 4px;
  border: 1px solid var(--bd-strong);
  background: var(--bg-soft);
  color: var(--tx);
  font-size: 13px;
  cursor: pointer;
}

.btn.primary {
  background: var(--ac);
  border-color: var(--ac);
  color: #141414;
  font-weight: 600;
}

.btn.tiny {
  padding: 5px 10px;
  font-size: 12px;
}

.btn.danger {
  color: var(--err);
  border-color: rgba(224, 85, 85, 0.4);
}

.btn:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

/* 窄屏：单列表格，详情降级为右侧滑出面板（无遮罩，表格仍可点行切换） */
@media (max-width: 1180px) {
  .history {
    grid-template-columns: minmax(0, 1fr);
  }

  .history-detail {
    position: absolute;
    top: 0;
    right: 0;
    bottom: 0;
    z-index: 5;
    display: none;
    width: min(420px, 100%);
    border-width: 0 0 0 1px;
    border-radius: 0;
    box-shadow: -14px 0 36px rgba(0, 0, 0, 0.55);
  }

  .history-detail.open {
    display: block;
  }

  .detail-close {
    display: inline-block;
  }
}
</style>
