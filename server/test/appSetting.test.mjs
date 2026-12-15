/**
 * 应用设置接口：SQLite 临时库验证首次初始化、局部更新、乐观锁和重启持久化。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../src/index.js'
import { createDefaultSettings } from '../src/routes/appSetting.js'

async function startServer(file) {
  const { app, dbm } = await createApp({ type: 'sqlite', sqlite: { file } })
  const server = app.listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  const base = `http://127.0.0.1:${server.address().port}`
  return {
    dbm,
    get: (url) => fetch(base + url).then((response) => response.json()),
    post: (url, body) =>
      fetch(base + url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }).then(async (response) => ({ status: response.status, body: await response.json() })),
    close: async () => {
      await new Promise((resolve) => server.close(resolve))
      await dbm.db.close()
    },
  }
}

test('设置首次初始化、局部保存、严格校验和版本冲突', async () => {
  const tmp = mkdtempSync(path.join(tmpdir(), 'timemore-setting-'))
  const api = await startServer(path.join(tmp, 'setting.db'))
  try {
    const empty = await api.get('/api/appSetting/getCurrent')
    assert.equal(empty.ok, true)
    assert.equal(empty.data.initialized, false)
    assert.equal(empty.data.revision, 0)
    assert.deepEqual(empty.data.settings, createDefaultSettings())

    const initial = createDefaultSettings()
    initial.brew.rememberLastPlan = false
    const initialized = await api.post('/api/appSetting/save', {
      expectedRevision: 0,
      patch: initial,
    })
    assert.equal(initialized.status, 200)
    assert.equal(initialized.body.data.initialized, true)
    assert.equal(initialized.body.data.revision, 1)

    const partial = await api.post('/api/appSetting/save', {
      expectedRevision: 1,
      patch: { audio: { volume: 0.9, leadSeconds: 5 } },
    })
    assert.equal(partial.status, 200)
    assert.equal(partial.body.data.revision, 2)
    assert.equal(partial.body.data.settings.audio.volume, 0.9)
    assert.equal(partial.body.data.settings.audio.leadSeconds, 5)
    assert.equal(partial.body.data.settings.brew.rememberLastPlan, false)

    const stale = await api.post('/api/appSetting/save', {
      expectedRevision: 1,
      patch: { brew: { autoStopMode: 'planEnd' } },
    })
    assert.equal(stale.status, 409)
    assert.equal(stale.body.data.revision, 2)
    assert.equal(stale.body.data.settings.brew.autoStopMode, 'none')

    const invalidVolume = await api.post('/api/appSetting/save', {
      expectedRevision: 2,
      patch: { audio: { volume: 2 } },
    })
    assert.equal(invalidVolume.status, 400)
    assert.equal(invalidVolume.body.ok, false)

    const current = await api.get('/api/appSetting/getCurrent')
    assert.equal(current.data.revision, 2)
    assert.equal(current.data.settings.audio.volume, 0.9)
  } finally {
    await api.close()
    rmSync(tmp, { recursive: true, force: true })
  }
})

test('设置写入后重新打开数据库仍可读取', async () => {
  const tmp = mkdtempSync(path.join(tmpdir(), 'timemore-setting-reopen-'))
  const file = path.join(tmp, 'setting.db')
  const first = await startServer(file)
  const initial = createDefaultSettings()
  initial.audio.enabled = true
  initial.shortcuts.goSettings = null
  try {
    const saved = await first.post('/api/appSetting/save', {
      expectedRevision: 0,
      patch: initial,
    })
    assert.equal(saved.status, 200)
  } finally {
    await first.close()
  }

  const second = await startServer(file)
  try {
    const current = await second.get('/api/appSetting/getCurrent')
    assert.equal(current.data.initialized, true)
    assert.equal(current.data.settings.audio.enabled, true)
    assert.equal(current.data.settings.shortcuts.goSettings, null)
  } finally {
    await second.close()
    rmSync(tmp, { recursive: true, force: true })
  }
})
