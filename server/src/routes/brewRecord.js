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
    const page = Math.max(1, Number(req.query.page) || 1)
    const size = Math.min(50, Math.max(1, Number(req.query.size) || 10))
    const where = []
    const params = []
    if (req.query.mode) {
      where.push('mode = ?')
      params.push(String(req.query.mode))
    }
    if (req.query.planId) {
      where.push('planId = ?')
      params.push(Number(req.query.planId))
    }
    if (req.query.startDate) {
      where.push('startedAt >= ?')
      params.push(Number(req.query.startDate))
    }
    if (req.query.endDate) {
      where.push('startedAt <= ?')
      params.push(Number(req.query.endDate))
    }
    if (req.query.beanName && String(req.query.beanName).trim()) {
      where.push('beanName LIKE ?')
      params.push(`%${String(req.query.beanName).trim()}%`)
    }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : ''
    const totalRows = await dbm.db.query(`SELECT COUNT(*) AS c FROM brew_record ${whereSql}`, params)
    const rows = await dbm.db.query(
      `SELECT id, mode, planId, planName, startedAt, endedAt, durationMs, coffeeWeight, waterTotal, peakFlow, avgFlow, deviceName, rating, notes, beanName, grindSetting, waterTemp, dripper
       FROM brew_record ${whereSql} ORDER BY startedAt DESC LIMIT ? OFFSET ?`,
      [...params, size, (page - 1) * size],
    )
    res.json({ ok: true, data: { total: totalRows[0]?.c ?? 0, page, size, list: rows } })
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
    res.json({ ok: true, data: { ...row, samples: JSON.parse(row.samples ?? 'null'), planSnapshot } })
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
          b.planId ? Number(b.planId) : null,
          reqNum(b.startedAt, 'startedAt'),
          intOrNull(b.endedAt),
          intOrNull(b.durationMs),
          numOrNull(b.coffeeWeight),
          numOrNull(b.waterTotal),
          numOrNull(b.peakFlow),
          numOrNull(b.avgFlow),
          b.deviceName ? String(b.deviceName).slice(0, 64) : null,
          b.rating != null ? Math.min(5, Math.max(1, Math.round(Number(b.rating)))) : null,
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
        const n = Number(b.rating)
        if (!Number.isFinite(n)) return res.status(400).json({ ok: false, error: 'rating 无效' })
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
  for (const v of t) {
    if (!Number.isFinite(v)) throw new Error('samples.t 含非数值')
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
    coffeeWeight: numOrNull(s.coffeeWeight),
    ratio: numOrNull(s.ratio),
    steps: validateSteps(s.steps),
  }
}

const reqNum = (v, name) => {
  const n = Number(v)
  if (!Number.isFinite(n)) throw new Error(`${name} 无效`)
  return n
}
const numOrNull = (v) => {
  if (v === undefined || v === null || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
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
