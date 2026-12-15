/**
 * 本地服务：API + 前端静态托管（web/dist）。
 * 仅监听 localhost，不做 https —— Web Bluetooth 把 localhost 视为安全上下文。
 */
import path from 'node:path'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import express from 'express'
import { CONFIG_FILE, EXAMPLE_CONFIG_FILE, ensureConfigFile, listEnvOverrides, loadConfig } from './config.js'
import { DbManager } from './db/adapter.js'
import { databaseRoutes } from './routes/database.js'
import { brewPlanRoutes } from './routes/brewPlan.js'
import { brewRecordRoutes } from './routes/brewRecord.js'
import { appSettingRoutes } from './routes/appSetting.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const DIST = path.join(ROOT, 'web', 'dist')
const PORT = Number(process.env.PORT) || 3001

export async function createApp(config = loadConfig()) {
  const dbm = new DbManager()
  await dbm.init(config)

  const app = express()
  app.use(express.json({ limit: '4mb' }))

  app.get('/api/health', (req, res) => res.json({ ok: true, data: { db: dbm.cfg.type } }))
  app.use('/api', databaseRoutes(dbm))
  app.use('/api', appSettingRoutes(dbm))
  app.use('/api', brewPlanRoutes(dbm))
  app.use('/api', brewRecordRoutes(dbm))

  // 未匹配的 /api 路径返回 JSON 404，而不是落到 SPA 回退的 index.html
  app.use('/api', (req, res) => {
    res.status(404).json({ ok: false, error: '接口不存在' })
  })

  // 统一错误处理：JSON 解析失败/超限 → 400；路由 async 异常（Express 5 自动转发）与 DB 错误 → 500
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err)
    if (err.type === 'entity.parse.failed' || err.type === 'entity.too.large') {
      return res.status(400).json({ ok: false, error: '请求体 JSON 无效' })
    }
    console.error(`[timemore-dot] 请求处理异常: ${req.method} ${req.path}`, err)
    res.status(500).json({ ok: false, error: err.message ?? '服务器内部错误' })
  })

  if (existsSync(DIST)) {
    app.use(express.static(DIST))
    // SPA 回退：非 /api 的 GET 请求返回 index.html
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api')) return next()
      res.sendFile(path.join(DIST, 'index.html'))
    })
  }

  return { app, dbm }
}

async function main() {
  if (ensureConfigFile()) console.log(`[timemore-dot] 已生成默认数据库配置: ${CONFIG_FILE}`)

  const { app, dbm } = await createApp()
  const target =
    dbm.cfg.type === 'mysql'
      ? `MySQL ${dbm.cfg.mysql.user}@${dbm.cfg.mysql.host}:${dbm.cfg.mysql.port}/${dbm.cfg.mysql.database}`
      : `SQLite ${dbm.cfg.sqlite.file}`
  console.log(`[timemore-dot] 存储: ${target}`)

  const overrides = listEnvOverrides(dbm.cfg.type)
  if (overrides.length) console.log(`[timemore-dot] 环境变量覆盖: ${overrides.join(', ')}`)

  app.listen(PORT, '127.0.0.1', () => {
    console.log(`[timemore-dot] http://localhost:${PORT}`)
  })
}

if (process.argv[1] && process.argv[1].endsWith('index.js')) {
  main().catch((e) => {
    console.error(`[timemore-dot] 启动失败: ${e.message}`)
    console.error(`  配置文件: ${CONFIG_FILE}`)
    console.error(`  配置示例: ${EXAMPLE_CONFIG_FILE}`)
    process.exit(1)
  })
}
