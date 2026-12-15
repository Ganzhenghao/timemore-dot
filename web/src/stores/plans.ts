/** 冲煮计划列表 store */
import { ref } from 'vue'
import { defineStore } from 'pinia'
import { api, type BrewPlanRow } from '../api/client'
import type { BrewPlan } from '../core/planModel'
import { useToastStore } from './toast'

export const usePlansStore = defineStore('plans', () => {
  const toast = useToastStore()
  const list = ref<BrewPlanRow[]>([])
  const loaded = ref(false)
  const loading = ref(false)
  const loadError = ref('')

  async function load(): Promise<void> {
    loading.value = true
    loadError.value = ''
    try {
      list.value = await api.planList()
      loaded.value = true
    } catch (e) {
      loadError.value = (e as Error).message
    } finally {
      loading.value = false
    }
  }

  async function save(plan: BrewPlan): Promise<boolean> {
    try {
      await api.planSave(plan)
      await load() // 列表很小，统一刷新
      toast.push(plan.id ? '计划已更新' : '计划已创建', 'ok')
      return true
    } catch (e) {
      toast.push((e as Error).message, 'err')
      return false
    }
  }

  async function remove(id: number): Promise<void> {
    try {
      await api.planDelete(id)
      await load()
      toast.push('计划已删除', 'info')
    } catch (e) {
      toast.push(`删除计划失败: ${(e as Error).message}`, 'err')
    }
  }

  return { list, loaded, loading, loadError, load, save, remove }
})
