/**
 * API 集成测试（node:test）：SQLite 临时库全流程。
 * MySQL 侧需真实实例，由用户在设置页实测；此处不以 SQLite 结果推断其兼容性。
 */
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../src/index.js'

const tmp = mkdtempSync(path.join(tmpdir(), 'timemore-test-'))
const { app, dbm } = await createApp({
  type: 'sqlite',
  sqlite: { file: path.join(tmp, 'test.db') },
})

const server = app.listen(0, '127.0.0.1')
await new Promise((r) => server.once('listening', r))
const base = `http://127.0.0.1:${server.address().port}`

after(async () => {
  server.close()
  await dbm.db.close()
  rmSync(tmp, { recursive: true, force: true })
})

const post = async (url, body) =>
  fetch(base + url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }).then((r) => r.json())
const get = async (url) => fetch(base + url).then((r) => r.json())

const PLAN = {
  name: '经典三段式',
  coffeeWeight: 15,
  ratio: 16,
  steps: [
    { type: 'pour', label: '闷蒸注水', startS: 0, endS: 10, targetG: 45 },
    { type: 'pause', label: '闷蒸', startS: 10, endS: 30 },
    { type: 'pour', label: '第二段', startS: 30, endS: 45, targetG: 120 },
    { type: 'pause', label: '停顿', startS: 45, endS: 55 },
    { type: 'pour', label: '第三段', startS: 55, endS: 70, targetG: 240 },
    { type: 'pause', label: '结束萃取', startS: 105, endS: 130 },
  ],
}

test('健康检查', async () => {
  const r = await get('/api/health')
  assert.equal(r.ok, true)
  assert.equal(r.data.db, 'sqlite')
})

test('数据库 current 脱敏', async () => {
  const r = await get('/api/database/current')
  assert.equal(r.ok, true)
  assert.equal(r.data.type, 'sqlite')
  // 响应中不允许出现密码字段
  assert.equal('password' in (r.data.mysql ?? {}), false)
  assert.equal(JSON.stringify(r).includes('password'), false)
  // 只读展示附带配置来源信息
  assert.ok(r.data.configFile.endsWith(path.join('config', 'database.json')))
  assert.ok(Array.isArray(r.data.envOverrides))
})

test('新库首次建表写入默认计划', async () => {
  const r = await get('/api/brewPlan/list')
  assert.equal(r.ok, true)
  const plan = r.data.find((p) => p.name === '经典三段式')
  assert.ok(plan)
  assert.equal(plan.steps.length, 6)
})

test('计划：保存 → 列表 → 删除', async () => {
  const saved = await post('/api/brewPlan/save', PLAN)
  assert.equal(saved.ok, true)
  const id = saved.data.id

  const list = await get('/api/brewPlan/list')
  assert.equal(list.ok, true)
  const found = list.data.find((p) => p.id === id)
  assert.ok(found)
  assert.equal(found.name, '经典三段式')
  assert.equal(found.steps.length, 6)
  assert.equal(found.steps[0].targetG, 45)

  // 更新
  const upd = await post('/api/brewPlan/save', { ...PLAN, id, name: '改名' })
  assert.equal(upd.ok, true)
  const list2 = await get('/api/brewPlan/list')
  assert.equal(list2.data.find((p) => p.id === id).name, '改名')

  const del = await post(`/api/brewPlan/delete/${id}`, {})
  assert.equal(del.ok, true)
  const list3 = await get('/api/brewPlan/list')
  assert.equal(list3.data.find((p) => p.id === id), undefined)
})

test('计划校验：非法步骤被拒', async () => {
  const r1 = await post('/api/brewPlan/save', { name: 'x', steps: [] })
  assert.equal(r1.ok, false)
  const r2 = await post('/api/brewPlan/save', {
    name: 'x',
    steps: [
      { type: 'pour', startS: 0, endS: 10, targetG: 45 },
      { type: 'pour', startS: 5, endS: 20, targetG: 40 }, // 重叠 + 目标不递增
    ],
  })
  assert.equal(r2.ok, false)
})

test('记录：保存 → 分页 → 详情 → 更新 → 删除', async () => {
  const planSaved = await post('/api/brewPlan/save', PLAN)
  const planId = planSaved.data.id

  const samples = { t: [0, 1000, 2000], w: [0, 45, 120], f: [0, 45, 75] }
  const rec = await post('/api/brewRecord/save', {
    mode: 'pour',
    planId,
    startedAt: Date.now(),
    endedAt: Date.now() + 2000,
    durationMs: 2000,
    coffeeWeight: 15,
    waterTotal: 240,
    peakFlow: 4.5,
    avgFlow: 2.1,
    deviceName: 'TIMEMORE_Dot',
    samples,
  })
  assert.equal(rec.ok, true)
  const id = rec.data.id

  // 分页
  const page = await get('/api/brewRecord/pageQuery?page=1&size=10&mode=pour')
  assert.equal(page.ok, true)
  assert.equal(page.data.total, 1)
  assert.equal(page.data.list[0].deviceName, 'TIMEMORE_Dot')
  assert.equal(page.data.list[0].samples, undefined) // 列表不含曲线

  // 详情含曲线
  const detail = await get(`/api/brewRecord/getById/${id}`)
  assert.equal(detail.ok, true)
  assert.deepEqual(detail.data.samples, samples)
  assert.equal(detail.data.planId, planId)

  // 更新评分备注
  const upd = await post(`/api/brewRecord/update/${id}`, { rating: 5, notes: '很棒' })
  assert.equal(upd.ok, true)
  const detail2 = await get(`/api/brewRecord/getById/${id}`)
  assert.equal(detail2.data.rating, 5)
  assert.equal(detail2.data.notes, '很棒')

  // 删除
  const del = await post(`/api/brewRecord/delete/${id}`, {})
  assert.equal(del.ok, true)
  const detail3 = await get(`/api/brewRecord/getById/${id}`)
  assert.equal(detail3.ok, false)

  await post(`/api/brewPlan/delete/${planId}`, {})
})

test('记录校验：samples 数组不一致被拒', async () => {
  const r = await post('/api/brewRecord/save', {
    mode: 'pour',
    startedAt: Date.now(),
    samples: { t: [0, 100], w: [0], f: [0] },
  })
  assert.equal(r.ok, false)
})

// ── 以下用例需断言 HTTP 状态码，使用返回 { status, body } 的 raw 请求 ──
const raw = async (url, opts) =>
  fetch(base + url, opts).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }))
const postRaw = (url, body) =>
  raw(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })

test('记录更新：只传 notes 不覆盖 rating，非法 rating 被拒', async () => {
  const rec = await post('/api/brewRecord/save', {
    mode: 'pour',
    startedAt: Date.now(),
    samples: { t: [0, 1000], w: [0, 30], f: [0, 30] },
  })
  assert.equal(rec.ok, true)
  const id = rec.data.id

  await post(`/api/brewRecord/update/${id}`, { rating: 4 })
  // 只传 notes：rating 应保留
  const u2 = await post(`/api/brewRecord/update/${id}`, { notes: '只改备注' })
  assert.equal(u2.ok, true)
  const d = await get(`/api/brewRecord/getById/${id}`)
  assert.equal(d.data.rating, 4)
  assert.equal(d.data.notes, '只改备注')

  // 显式传 rating: null 才清空评分
  const u3 = await post(`/api/brewRecord/update/${id}`, { rating: null })
  assert.equal(u3.ok, true)
  const d2 = await get(`/api/brewRecord/getById/${id}`)
  assert.equal(d2.data.rating, null)

  // 非数字 rating 被拒
  const bad = await postRaw(`/api/brewRecord/update/${id}`, { rating: 'abc' })
  assert.equal(bad.status, 400)
  assert.equal(bad.body.ok, false)

  await post(`/api/brewRecord/delete/${id}`, {})
})

test('不存在资源：记录 update/delete 404、计划 save 带 id 404、计划 delete 404', async () => {
  const miss = 99999
  const r1 = await postRaw(`/api/brewRecord/update/${miss}`, { notes: 'x' })
  assert.equal(r1.status, 404)
  const r2 = await postRaw(`/api/brewRecord/delete/${miss}`, {})
  assert.equal(r2.status, 404)
  const r3 = await postRaw('/api/brewPlan/save', { ...PLAN, id: miss })
  assert.equal(r3.status, 404)
  const r4 = await postRaw(`/api/brewPlan/delete/${miss}`, {})
  assert.equal(r4.status, 404)
})

test('路径参数 id 非数字被拒', async () => {
  const r1 = await raw('/api/brewRecord/getById/abc')
  assert.equal(r1.status, 400)
  const r2 = await postRaw('/api/brewRecord/delete/abc', {})
  assert.equal(r2.status, 400)
  const r3 = await postRaw('/api/brewPlan/delete/abc', {})
  assert.equal(r3.status, 400)
})

test('记录校验：samples.w / samples.f 含非数值被拒', async () => {
  const base = { mode: 'pour', startedAt: Date.now() }
  const r1 = await post('/api/brewRecord/save', {
    ...base,
    samples: { t: [0, 100], w: [0, 'x'], f: [0, 1] },
  })
  assert.equal(r1.ok, false)
  const r2 = await post('/api/brewRecord/save', {
    ...base,
    samples: { t: [0, 100], w: [0, 1], f: [0, null] },
  })
  assert.equal(r2.ok, false)
})

test('计划快照：保存 → 分页含 planName → 删除计划后详情快照仍在', async () => {
  const planSaved = await post('/api/brewPlan/save', { ...PLAN, name: '快照计划' })
  const planId = planSaved.data.id
  const snapshot = { name: '快照计划', coffeeWeight: 15, ratio: 16, steps: PLAN.steps }

  const rec = await post('/api/brewRecord/save', {
    mode: 'pour',
    planId,
    startedAt: Date.now(),
    durationMs: 6000,
    coffeeWeight: 15,
    waterTotal: 240,
    planName: '快照计划',
    planSnapshot: snapshot,
    samples: { t: [0, 1000, 2000], w: [0, 45, 120], f: [0, 45, 75] },
  })
  assert.equal(rec.ok, true)
  const id = rec.data.id

  // 分页列表带 planName，不回传快照体积
  const page = await get('/api/brewRecord/pageQuery?page=1&size=50')
  const row = page.data.list.find((x) => x.id === id)
  assert.equal(row.planName, '快照计划')
  assert.equal(row.planSnapshot, undefined)

  // 详情返回已解析的快照对象
  const detail = await get(`/api/brewRecord/getById/${id}`)
  assert.equal(detail.data.planName, '快照计划')
  assert.deepEqual(detail.data.planSnapshot, snapshot)

  // 删除计划后快照仍保真（不依赖 brew_plan 表）
  await post(`/api/brewPlan/delete/${planId}`, {})
  const detail2 = await get(`/api/brewRecord/getById/${id}`)
  assert.equal(detail2.ok, true)
  assert.equal(detail2.data.planName, '快照计划')
  assert.deepEqual(detail2.data.planSnapshot, snapshot)

  await post(`/api/brewRecord/delete/${id}`, {})
})

test('计划快照：非法步骤被拒', async () => {
  const r = await post('/api/brewRecord/save', {
    mode: 'pour',
    startedAt: Date.now(),
    planSnapshot: {
      name: 'x',
      steps: [
        { type: 'pour', startS: 0, endS: 10, targetG: 45 },
        { type: 'pour', startS: 0, endS: 5, targetG: 20 }, // 时间重叠 + 目标不递增
      ],
    },
  })
  assert.equal(r.ok, false)
})

test('分页参数越界收敛为合法值', async () => {
  const r = await get('/api/brewRecord/pageQuery?page=0&size=999')
  assert.equal(r.ok, true)
  assert.equal(r.data.page, 1)
  assert.equal(r.data.size, 50)
})

test('导出 JSON/CSV 与统计使用相同筛选条件', async () => {
  const created = await post('/api/brewRecord/save', {
    mode: 'pour',
    startedAt: 1_700_100_000_000,
    durationMs: 120_000,
    coffeeWeight: 15,
    waterTotal: 240,
    peakFlow: 3.5,
    rating: 4,
    beanName: '统计测试豆',
    samples: { t: [0, 1000], w: [0, 240], f: [0, 3.5] },
  })
  assert.equal(created.ok, true)

  const stats = await get('/api/brewRecord/stats?beanName=' + encodeURIComponent('统计测试豆'))
  assert.equal(stats.ok, true)
  assert.equal(stats.data.total, 1)
  assert.equal(stats.data.averageRatio, 16)
  assert.equal(stats.data.averageRating, 4)
  assert.equal(stats.data.byBean[0].name, '统计测试豆')

  const jsonExport = await fetch(base + '/api/brewRecord/export?beanName=' + encodeURIComponent('统计测试豆'))
  assert.equal(jsonExport.status, 200)
  const backup = await jsonExport.json()
  assert.equal(backup.records.length, 1)
  assert.equal(backup.records[0].samples.w[1], 240)
  assert.ok(Array.isArray(backup.plans))

  const csvExport = await fetch(base + '/api/brewRecord/export?format=csv&beanName=' + encodeURIComponent('统计测试豆'))
  assert.equal(csvExport.status, 200)
  const csv = await csvExport.text()
  assert.ok(csv.replace(/^\uFEFF/, '').startsWith('startedAt,beanName'))
  assert.ok(csv.includes('统计测试豆'))

  await post(`/api/brewRecord/delete/${created.data.id}`, {})
})

test('接口拒绝非法筛选、评分与乱序采样时间', async () => {
  const q = await raw('/api/brewRecord/pageQuery?planId=abc')
  assert.equal(q.status, 400)
  const date = await raw('/api/brewRecord/stats?startDate=NaN')
  assert.equal(date.status, 400)
  const rating = await postRaw('/api/brewRecord/save', {
    mode: 'pour', startedAt: Date.now(), rating: 'abc',
  })
  assert.equal(rating.status, 400)
  const samples = await postRaw('/api/brewRecord/save', {
    mode: 'pour', startedAt: Date.now(), samples: { t: [0, 100, 50], w: [0, 1, 2], f: [0, 1, 1] },
  })
  assert.equal(samples.status, 400)
  const plan = await postRaw('/api/brewPlan/save', { ...PLAN, coffeeWeight: -15 })
  assert.equal(plan.status, 400)
})

test('历史详情遇到损坏曲线数据仍返回记录字段', async () => {
  const created = await post('/api/brewRecord/save', {
    mode: 'pour', startedAt: Date.now(), samples: { t: [0, 100], w: [0, 20], f: [0, 2] },
  })
  assert.equal(created.ok, true)
  await dbm.db.execute('UPDATE brew_record SET samples=? WHERE id=?', ['{broken', created.data.id])
  const detail = await get(`/api/brewRecord/getById/${created.data.id}`)
  assert.equal(detail.ok, true)
  assert.equal(detail.data.samples, null)
  assert.equal(detail.data.samplesInvalid, true)
  await post(`/api/brewRecord/delete/${created.data.id}`, {})
})

test('结构化冲煮参数：保存、部分更新与 beanName 筛选', async () => {
  const rec = await post('/api/brewRecord/save', {
    mode: 'pour',
    startedAt: 1700000100000,
    coffeeWeight: 15,
    waterTotal: 240,
    beanName: '埃塞俄比亚 耶加雪菲',
    grindSetting: 'C40 24格',
    waterTemp: 92.5,
    dripper: 'V60',
  })
  assert.equal(rec.ok, true)
  const id = rec.data.id

  const q = await get('/api/brewRecord/pageQuery?page=1&size=10&beanName=' + encodeURIComponent('耶加'))
  assert.equal(q.ok, true)
  const hit = q.data.list.find((x) => x.id === id)
  assert.ok(hit)
  assert.equal(hit.beanName, '埃塞俄比亚 耶加雪菲')
  assert.equal(hit.grindSetting, 'C40 24格')
  assert.equal(hit.waterTemp, 92.5)
  assert.equal(hit.dripper, 'V60')

  // 部分更新仅改 waterTemp，不清空其他字段
  const up = await post(`/api/brewRecord/update/${id}`, { waterTemp: 90 })
  assert.equal(up.ok, true)
  const d = await get(`/api/brewRecord/getById/${id}`)
  assert.equal(d.data.waterTemp, 90)
  assert.equal(d.data.beanName, '埃塞俄比亚 耶加雪菲')
  assert.equal(d.data.dripper, 'V60')

  // 非法水温被拒
  const bad = await postRaw(`/api/brewRecord/update/${id}`, { waterTemp: 120 })
  assert.equal(bad.status, 400)

  await post(`/api/brewRecord/delete/${id}`, {})
})

test('非法 JSON 请求体返回 400 JSON 而非 HTML', async () => {
  const r = await fetch(base + '/api/brewRecord/save', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{not-json',
  })
  assert.equal(r.status, 400)
  const body = await r.json()
  assert.equal(body.ok, false)
})

test('未匹配的 /api 路径返回 JSON 404', async () => {
  const r = await raw('/api/nothing/here')
  assert.equal(r.status, 404)
  assert.equal(r.body.ok, false)
})
