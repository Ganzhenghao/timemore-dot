import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { setActivePinia } from 'pinia'
import App from './App.vue'
import { useAppSettingsStore } from './stores/appSettings'
import './styles/tokens.css'
import './styles/base.css'

async function bootstrap(): Promise<void> {
  const pinia = createPinia()
  setActivePinia(pinia)
  await useAppSettingsStore().load()
  createApp(App).use(pinia).mount('#app')
}

void bootstrap()
