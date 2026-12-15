<script setup lang="ts">
/**
 * 关于：集中展示启动配置决定的数据存储、当前设备状态和项目说明。
 */
import { onMounted, ref } from 'vue'
import { api, type DbConfigView } from '../api/client'
import { useDeviceStore } from '../stores/device'
import { useToastStore } from '../stores/toast'

const device = useDeviceStore()
const toast = useToastStore()
const dbConfig = ref<DbConfigView | null>(null)

onMounted(async () => {
  try {
    dbConfig.value = await api.databaseCurrent()
  } catch (e) {
    toast.push(`读取配置失败: ${(e as Error).message}`, 'err')
  }
})
</script>

<template>
  <div class="about">
    <header class="page-head">
      <h1>关于</h1>
      <p>Timemore Dot 网页电子秤</p>
    </header>

    <section class="card" aria-labelledby="db-title">
      <h2 id="db-title">数据存储</h2>
      <p class="card-desc">
        存储后端在启动前由 <code>config/database.json</code> 或环境变量决定，修改后需重启服务生效。
      </p>

      <div v-if="dbConfig" class="db-info">
        <div class="info-row">
          <span class="k">后端</span>
          <code class="v">{{ dbConfig.type === 'mysql' ? 'MySQL' : 'SQLite' }}</code>
        </div>
        <template v-if="dbConfig.type === 'mysql' && dbConfig.mysql">
          <div class="info-row">
            <span class="k">连接</span>
            <code class="v">{{ dbConfig.mysql.user }}@{{ dbConfig.mysql.host }}:{{ dbConfig.mysql.port }}</code>
          </div>
          <div class="info-row">
            <span class="k">数据库</span>
            <code class="v">{{ dbConfig.mysql.database }}</code>
          </div>
        </template>
        <div v-else class="info-row">
          <span class="k">文件位置</span>
          <code class="v">{{ dbConfig.sqlite.file }}</code>
        </div>
        <div class="info-row">
          <span class="k">配置文件</span>
          <code class="v">{{ dbConfig.configFile }}</code>
        </div>
      </div>

      <p v-if="dbConfig?.envOverrides.length" class="warn-tip">
        以下环境变量覆盖了配置文件：{{ dbConfig.envOverrides.join('、') }}
      </p>
      <p class="hint-inline">
        切换 MySQL：先手动创建数据库 → 编辑配置文件（模板 config/database.example.json）→ npm run db:check → 重启服务。
      </p>
    </section>

    <section class="card" aria-labelledby="dev-title">
      <h2 id="dev-title">设备</h2>
      <dl v-if="device.isConnected" class="dev-info">
        <div><dt>名称</dt><dd>{{ device.deviceInfo.scaleName || device.deviceInfo.bleName || '—' }}</dd></div>
        <div><dt>型号</dt><dd>{{ device.deviceInfo.modelNumber || '—' }}</dd></div>
        <div><dt>固件</dt><dd>{{ device.deviceInfo.firmware || '—' }}</dd></div>
        <div><dt>制造商</dt><dd>{{ device.deviceInfo.manufacturer || '—' }}</dd></div>
        <div><dt>电量</dt><dd class="num">{{ device.batteryText }}</dd></div>
        <div><dt>重量单位</dt><dd>{{ device.unit === 0 ? '克（g）' : '盎司（oz）' }}</dd></div>
      </dl>
      <p v-else class="card-desc">未连接设备。到「称量」页连接 DOT 秤或启用仿真秤。</p>

      <p v-if="device.unitError" class="warn-tip" role="alert">单位校验失败：{{ device.unitError }}</p>

      <p v-if="device.deviceInfo.modelMismatch" class="warn-tip">
        型号与 TES017 不符（{{ device.deviceInfo.modelNumber }}），本应用仅针对 DOT 实现，其他型号可能工作异常。
      </p>
    </section>

    <section class="card" aria-labelledby="about-title">
      <h2 id="about-title">项目说明</h2>
      <p class="card-desc about-copy">
        基于泰摩开放协议（Timemore Black Mirror SCALE BLE Protocol v1.0.3）实现的本地网页电子秤，
        仅适配 Timemore DOT（TES017）。Web Bluetooth 需要桌面版 Chrome 并通过 localhost 访问；
        页面刷新后需重新连接秤（浏览器授权限制）。
      </p>
    </section>
  </div>
</template>

<style scoped>
.about {
  width: min(100%, 860px);
  margin: 0 auto;
  padding: 24px 32px 40px;
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.page-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 16px;
}

.page-head h1 {
  font-size: 20px;
  font-weight: 400;
}

.page-head p {
  color: var(--tx-faint);
  font-size: 12px;
}

.card {
  border: 1px solid var(--bd);
  border-radius: 6px;
  background: var(--bg-soft);
  padding: 20px 24px;
}

.card h2 {
  margin-bottom: 8px;
  font-size: 15px;
  font-weight: 500;
}

.card-desc {
  color: var(--tx-mute);
  font-size: 13px;
  line-height: 1.7;
}

.about-copy {
  margin-bottom: 0;
}

.db-info {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-top: 16px;
}

.info-row {
  display: flex;
  align-items: baseline;
  gap: 12px;
  font-size: 13px;
}

.info-row .k {
  min-width: 64px;
  color: var(--tx-mute);
}

.info-row .v {
  padding: 4px 8px;
  border-radius: 4px;
  color: var(--ac);
  background: var(--bg-raise);
  font-family: var(--num-font);
  word-break: break-all;
}

.hint-inline {
  margin-top: 12px;
  color: var(--tx-faint);
  font-size: 11px;
  line-height: 1.6;
}

.dev-info {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px 24px;
  margin-top: 16px;
}

.dev-info div {
  display: flex;
  gap: 10px;
  min-width: 0;
  font-size: 13px;
}

.dev-info dt {
  min-width: 56px;
  color: var(--tx-mute);
}

.dev-info dd {
  min-width: 0;
  overflow-wrap: anywhere;
}

.warn-tip {
  margin-top: 12px;
  color: var(--warn);
  font-size: 12px;
}

code {
  font-family: var(--num-font);
}

@media (max-width: 620px) {
  .about {
    padding: 18px;
  }

  .card {
    padding: 16px 18px;
  }

  .dev-info {
    grid-template-columns: 1fr;
  }
}
</style>
