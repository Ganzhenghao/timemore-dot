/**
 * 冲煮记录路由：分页查询、详情（含曲线 samples）、保存、更新备注评分、删除。
 */
import { Router } from 'express'
import { parseId, validateSteps } from './brewPlan.js'

// 10Hz 一小时的上限，防异常写入
const MAX_SAMPLES = 36_000

export function brewRecordRoutes(dbm) {
  const r = Router()

  // 无副作用查询；筛选条件超过 3 个仍为简单等值匹配，保持 GET + query 传参
  r.get('/brewRecord/pageQuery', async (req, res) => {
    try {
      const { whereSql, params } = buildRecordFilter(req.query)
      const page = parsePage(req.query.page)
      const size = parseSize(req.query.size)
      const totalRows = await dbm.db.query(`SELECT COUNT(*) AS c FROM brew_record ${whereSql}`, params)
      const rows = await dbm.db.query(
        `SELECT id, mode, planId, planName, startedAt, endedAt, durationMs, coffeeWeight, waterTotal, peakFlow, avgFlow, deviceName, rating, notes, beanName, grindSetting, waterTemp, dripper
         FROM brew_record ${whereSql} ORDER BY startedAt DESC LIMIT ? OFFSET ?`,
        [...params, size, (page - 1) * size],
      )
      res.json({ ok: true, data: { total: totalRows[0]?.c ?? 0, page, size, list: rows } })
    } catch (e) {
      res.status(400).json({ ok: false, error: e.message })
    }
  })

  r.get('/brewRecord/export', async (req, res) => {
    try {
      const { whereSql, params } = buildRecordFilter(req.query)
      const records = await dbm.db.query(`SELECT * FROM brew_record ${whereSql} ORDER BY startedAt DESC`, params)
      const plans = await dbm.db.query('SELECT * FROM brew_plan ORDER BY id')
      const data = {
        exportedAt: Date.now(),
        plans: plans.map(parsePlanRow),
        records: records.map(parseRecordRow),
      }
      if (req.query.format === 'csv') {
        res.type('text/csv; charset=utf-8')
        res.setHeader('Content-Disposition', 'attachment; filename="timemore-records.csv"')
        return res.send('\uFEFF' + recordsToCsv(records))
      }
      res.type('application/json; charset=utf-8')
      res.setHeader('Content-Disposition', 'attachment; filename="timemore-backup.json"')
      res.send(JSON.stringify(data, null, 2))
    } catch (e) {
      res.status(400).json({ ok: false, error: e.message })
    }
  })

  r.get('/brewRecord/stats', async (req, res) => {
    try {
      const { whereSql, params } = buildRecordFilter(req.query)
      const rows = await dbm.db.query(`SELECT * FROM brew_record ${whereSql} ORDER BY startedAt`, params)
      res.json({ ok: true, data: buildStatistics(rows) })
    } catch (e) {
      res.status(400).json({ ok: false, error: e.message })
    }
  })

  r.get('/brewRecord/getById/:id', async (req, res) => {
    const id = parseId(req.params.id)
    if (id == null) return res.status(400).json({ ok: false, error: 'id 无效' })
    const rows = await dbm.db.query('SELECT * FROM brew_record WHERE id=?', [id])
    const row = rows[0]
    if (!row) return res.status(404).json({ ok: false, error: '记录不存在' })
    // 快照 JSON 损坏时降级为 null，不让单条旧数据阻塞详情页
    let planSnapshot = null
    if (row.planSnapshot) {
      try {
        planSnapshot = JSON.parse(row.planSnapshot)
      } catch {
        planSnapshot = null
      }
    }
    const samples = normalizeSamples(safeJson(row.samples))
    const samplesInvalid = Boolean(row.samples) && samples === null
    res.json({ ok: true, data: { ...row, samples, samplesInvalid, planSnapshot } })
  })

  r.post('/brewRecord/save', async (req, res) => {
    try {
      const b = req.body ?? {}
      if (b.mode !== 'pour' && b.mode !== 'standard') throw new Error('mode 无效')
      const samples = validateSamples(b.samples)
      const snapshot = validateSnapshot(b.planSnapshot)
      const planName =
        b.planName != null && String(b.planName).trim() !== ''
          ? String(b.planName).trim().slice(0, 64)
          : snapshot?.name ?? null
      const waterTemp = parseWaterTemp(b.waterTemp)
      const r2 = await dbm.db.execute(
        `INSERT INTO brew_record (mode, planId, startedAt, endedAt, durationMs, coffeeWeight, waterTotal, peakFlow, avgFlow, deviceName, rating, notes, samples, planName, planSnapshot, beanName, grindSetting, waterTemp, dripper)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          b.mode,
          b.planId == null || b.planId === '' ? null : requirePositiveInteger(b.planId, 'planId'),
          reqNum(b.startedAt, 'startedAt'),
          intOrNull(b.endedAt),
          intOrNull(b.durationMs),
          numOrNull(b.coffeeWeight),
          numOrNull(b.waterTotal),
          numOrNull(b.peakFlow),
          numOrNull(b.avgFlow),
          b.deviceName ? String(b.deviceName).slice(0, 64) : null,
          parseRating(b.rating),
          b.notes ? String(b.notes).slice(0, 2000) : null,
          samples ? JSON.stringify(samples) : null,
          planName,
          snapshot ? JSON.stringify(snapshot) : null,
          trimOrNull(b.beanName, 64),
          trimOrNull(b.grindSetting, 32),
          waterTemp,
          trimOrNull(b.dripper, 32),
        ],
      )
      res.json({ ok: true, data: { id: r2.insertId } })
    } catch (e) {
      res.status(400).json({ ok: false, error: e.message })
    }
  })

  r.post('/brewRecord/update/:id', async (req, res) => {
    const id = parseId(req.params.id)
    if (id == null) return res.status(400).json({ ok: false, error: 'id 无效' })
    const b = req.body ?? {}
    // 动态拼 SET：只更新传入字段，避免单字段更新把另一字段覆盖为 null
    const sets = []
    const params = []
    if (b.rating !== undefined) {
      if (b.rating === null) {
        sets.push('rating = NULL')
      } else {
        let n
        try {
          n = parseRating(b.rating)
        } catch (e) {
          return res.status(400).json({ ok: false, error: e.message })
        }
        sets.push('rating = ?')
        params.push(Math.min(5, Math.max(1, Math.round(n))))
      }
    }
    if (b.notes !== undefined) {
      sets.push('notes = ?')
      params.push(String(b.notes).slice(0, 2000))
    }
    if (b.beanName !== undefined) {
      sets.push('beanName = ?')
      params.push(trimOrNull(b.beanName, 64))
    }
    if (b.grindSetting !== undefined) {
      sets.push('grindSetting = ?')
      params.push(trimOrNull(b.grindSetting, 32))
    }
    if (b.dripper !== undefined) {
      sets.push('dripper = ?')
      params.push(trimOrNull(b.dripper, 32))
    }
    if (b.waterTemp !== undefined) {
      try {
        sets.push('waterTemp = ?')
        params.push(parseWaterTemp(b.waterTemp))
      } catch (e) {
        return res.status(400).json({ ok: false, error: e.message })
      }
    }
    if (sets.length === 0) return res.status(400).json({ ok: false, error: '没有可更新字段' })
    // 先查后改：MySQL 同值更新 affectedRows=0，不能靠 changes 判断存在性
    const existing = await dbm.db.query('SELECT 1 FROM brew_record WHERE id=? LIMIT 1', [id])
    if (existing.length === 0) return res.status(404).json({ ok: false, error: '记录不存在' })
    await dbm.db.execute(`UPDATE brew_record SET ${sets.join(', ')} WHERE id=?`, [...params, id])
    res.json({ ok: true, data: {} })
  })

  r.post('/brewRecord/delete/:id', async (req, res) => {
    const id = parseId(req.params.id)
    if (id == null) return res.status(400).json({ ok: false, error: 'id 无效' })
    const r2 = await dbm.db.execute('DELETE FROM brew_record WHERE id=?', [id])
    if (r2.changes === 0) return res.status(404).json({ ok: false, error: '记录不存在' })
    res.json({ ok: true, data: {} })
  })

  return r
}

function validateSamples(samples) {
  if (samples === undefined || samples === null) return null
  if (typeof samples !== 'object') throw new Error('samples 格式无效')
  const { t, w, f } = samples
  if (!Array.isArray(t) || !Array.isArray(w) || !Array.isArray(f)) throw new Error('samples 需含 t/w/f 数组')
  if (t.length !== w.length || t.length !== f.length) throw new Error('samples 数组长度不一致')
  if (t.length > MAX_SAMPLES) throw new Error(`samples 超过上限 ${MAX_SAMPLES}`)
  let previousTime = -1
  for (const v of t) {
    if (!Number.isFinite(v) || v < 0 || v < previousTime) throw new Error('samples.t 必须为非递减的非负数字')
    previousTime = v
  }
  for (const v of w) {
    if (!Number.isFinite(v)) throw new Error('samples.w 含非数值')
  }
  for (const v of f) {
    if (!Number.isFinite(v)) throw new Error('samples.f 含非数值')
  }
  return { t, w, f }
}

/** 校验计划快照（保存时刻的计划副本）：复用 brewPlan 的步骤校验，返回可 JSON 化对象 */
function validateSnapshot(s) {
  if (s === undefined || s === null) return null
  if (typeof s !== 'object' || Array.isArray(s)) throw new Error('planSnapshot 格式无效')
  const name = String(s.name ?? '').trim()
  if (!name || name.length > 64) throw new Error('planSnapshot.name 必填（1-64 字符）')
  return {
    name,
    coffeeWeight: positiveOrNull(s.coffeeWeight, 'coffeeWeight'),
    ratio: positiveOrNull(s.ratio, 'ratio'),
    steps: validateSteps(s.steps),
  }
}

const reqNum = (v, name) => {
  const n = Number(v)
  if (!Number.isFinite(n) || n < 0) throw new Error(`${name} 无效`)
  return n
}
const parseRating = (value) => {
  if (value === undefined || value === null || value === '') return null
  const number = Number(value)
  if (!Number.isFinite(number) || number < 1 || number > 5) throw new Error('rating 无效（需 1-5）')
  return Math.round(number)
}
const requirePositiveInteger = (value, name) => {
  const number = Number(value)
  if (!Number.isInteger(number) || number <= 0) throw new Error(`${name} 必须为正整数`)
  return number
}
const parsePage = (value) => {
  if (value === undefined || value === '') return 1
  const number = Number(value)
  if (!Number.isSafeInteger(number)) throw new Error('page 无效')
  return Math.max(1, number)
}
const parseSize = (value) => {
  if (value === undefined || value === '') return 10
  const number = Number(value)
  if (!Number.isSafeInteger(number)) throw new Error('size 无效')
  return Math.min(50, Math.max(1, number))
}
const positiveOrNull = (value, name) => {
  const number = numOrNull(value)
  if (number === null) return null
  if (number <= 0) throw new Error(`${name} 必须为正数`)
  return number
}
function buildRecordFilter(query) {
  const where = []
  const params = []
  if (query.mode) {
    if (query.mode !== 'pour' && query.mode !== 'standard') throw new Error('mode 无效')
    where.push('mode = ?')
    params.push(String(query.mode))
  }
  if (query.planId) {
    where.push('planId = ?')
    params.push(requirePositiveInteger(query.planId, 'planId'))
  }
  for (const key of ['startDate', 'endDate']) {
    if (query[key] !== undefined && query[key] !== '') {
      const value = Number(query[key])
      if (!Number.isSafeInteger(value) || value < 0) throw new Error(`${key} 无效`)
      where.push(`${key === 'startDate' ? 'startedAt >=' : 'startedAt <='} ?`)
      params.push(value)
    }
  }
  if (query.beanName && String(query.beanName).trim()) {
    where.push('beanName LIKE ?')
    params.push(`%${String(query.beanName).trim()}%`)
  }
  if (query.startDate && query.endDate && Number(query.startDate) > Number(query.endDate)) {
    throw new Error('startDate 不能晚于 endDate')
  }
  return { whereSql: where.length ? `WHERE ${where.join(' AND ')}` : '', params }
}
const safeJson = (value) => {
  if (!value) return null
  try {
    return JSON.parse(value)
  } catch {
    return null
  }
}
const parseRecordRow = (row) => ({ ...row, samples: safeJson(row.samples), planSnapshot: safeJson(row.planSnapshot) })
const parsePlanRow = (row) => ({ ...row, steps: safeJson(row.steps) ?? [] })
function normalizeSamples(samples) {
  if (samples === null) return null
  if (!samples || !Array.isArray(samples.t) || !Array.isArray(samples.w) || !Array.isArray(samples.f)) return null
  if (samples.t.length !== samples.w.length || samples.t.length !== samples.f.length) return null
  if (samples.t.some((value, index) => !Number.isFinite(value) || value < 0 || (index > 0 && value < samples.t[index - 1]))) return null
  if (samples.w.some((value) => !Number.isFinite(value)) || samples.f.some((value) => !Number.isFinite(value))) return null
  return samples
}
function recordsToCsv(records) {
  const headers = ['startedAt', 'beanName', 'planName', 'coffeeWeight', 'waterTotal', 'durationMs', 'peakFlow', 'avgFlow', 'rating', 'notes', 'grindSetting', 'waterTemp', 'dripper']
  const quote = (value) => {
    const text = String(value ?? '')
    const safeText = /^[=+@-]/.test(text) ? `'${text}` : text
    return `"${safeText.replaceAll('"', '""')}"`
  }
  return [headers.join(','), ...records.map((record) => headers.map((key) => quote(record[key])).join(','))].join('\r\n')
}
function buildStatistics(rows) {
  const average = (key) => {
    const values = rows.filter((row) => row[key] != null && row[key] !== '').map((row) => Number(row[key])).filter(Number.isFinite)
    return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null
  }
  const daily = new Map()
  const grouped = new Map()
  const plans = new Map()
  for (const row of rows) {
    const date = new Date(Number(row.startedAt))
    const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
    const dailyItem = daily.get(day) ?? { date: day, count: 0, ratingTotal: 0, ratingCount: 0 }
    dailyItem.count++
    if (row.rating != null && Number.isFinite(Number(row.rating))) { dailyItem.ratingTotal += Number(row.rating); dailyItem.ratingCount++ }
    daily.set(day, dailyItem)
    const beanName = row.beanName || '未记录豆名'
    addGroup(grouped, beanName, row)
    addGroup(plans, row.planName || '自由冲煮', row)
  }
  return {
    total: rows.length,
    averageDurationMs: average('durationMs'),
    averageRatio: averageRatio(rows),
    averageWaterTotal: average('waterTotal'),
    averagePeakFlow: average('peakFlow'),
    averageRating: average('rating'),
    daily: [...daily.values()].map((item) => ({ date: item.date, count: item.count, averageRating: item.ratingCount ? item.ratingTotal / item.ratingCount : null })),
    byBean: [...grouped].map(([name, group]) => groupResult(name, group)).sort((a, b) => b.count - a.count),
    byPlan: [...plans].map(([name, group]) => groupResult(name, group)).sort((a, b) => b.count - a.count),
  }
}
function averageRatio(rows) {
  const values = rows.filter((row) => Number(row.coffeeWeight) > 0 && row.waterTotal != null && Number.isFinite(Number(row.waterTotal))).map((row) => Number(row.waterTotal) / Number(row.coffeeWeight))
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null
}
function addGroup(map, name, row) {
  const group = map.get(name) ?? { count: 0, durationTotal: 0, durationCount: 0, ratingTotal: 0, ratingCount: 0 }
  group.count++
  if (row.durationMs != null && Number.isFinite(Number(row.durationMs))) { group.durationTotal += Number(row.durationMs); group.durationCount++ }
  if (row.rating != null && Number.isFinite(Number(row.rating))) { group.ratingTotal += Number(row.rating); group.ratingCount++ }
  map.set(name, group)
}
function groupResult(name, group) {
  return { name, count: group.count, averageDurationMs: group.durationCount ? group.durationTotal / group.durationCount : null, averageRating: group.ratingCount ? group.ratingTotal / group.ratingCount : null }
}
const numOrNull = (v) => {
  if (v === undefined || v === null || v === '') return null
  const n = Number(v)
  if (!Number.isFinite(n) || n < 0) throw new Error('数值字段无效（需为非负有限数）')
  return n
}
const intOrNull = (v) => {
  const n = numOrNull(v)
  return n === null ? null : Math.round(n)
}
const trimOrNull = (v, maxLen) => {
  if (v === undefined || v === null) return null
  const s = String(v).trim()
  return s ? s.slice(0, maxLen) : null
}
const parseWaterTemp = (v) => {
  if (v === undefined || v === null || v === '') return null
  const n = Number(v)
  if (!Number.isFinite(n) || n < 0 || n > 100) throw new Error('waterTemp 无效（需 0-100）')
  return Math.round(n * 10) / 10
}
