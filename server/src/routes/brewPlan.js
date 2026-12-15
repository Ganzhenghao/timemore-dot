/**
 * 冲煮计划路由。计划步骤以 JSON 存 steps 列，整体读写。
 */
import { Router } from 'express'

export function brewPlanRoutes(dbm) {
  const r = Router()

  r.get('/brewPlan/list', async (req, res) => {
    const rows = await dbm.db.query('SELECT * FROM brew_plan ORDER BY updatedAt DESC')
    try {
      res.json({ ok: true, data: rows.map(parsePlan) })
    } catch (e) {
      res.status(500).json({ ok: false, error: `计划数据损坏: ${e.message}` })
    }
  })

  r.post('/brewPlan/save', async (req, res) => {
    try {
      const plan = validatePlan(req.body)
      const now = Date.now()
      if (plan.id) {
        // 先查后改：MySQL 同值更新 affectedRows=0，不能靠 changes 判断存在性
        const existing = await dbm.db.query('SELECT 1 FROM brew_plan WHERE id=? LIMIT 1', [plan.id])
        if (existing.length === 0) return res.status(404).json({ ok: false, error: '计划不存在' })
        await dbm.db.execute(
          'UPDATE brew_plan SET name=?, coffeeWeight=?, ratio=?, steps=?, updatedAt=? WHERE id=?',
          [plan.name, plan.coffeeWeight, plan.ratio, plan.stepsJson, now, plan.id],
        )
        res.json({ ok: true, data: { id: plan.id } })
      } else {
        const r2 = await dbm.db.execute(
          'INSERT INTO brew_plan (name, coffeeWeight, ratio, steps, createdAt, updatedAt) VALUES (?,?,?,?,?,?)',
          [plan.name, plan.coffeeWeight, plan.ratio, plan.stepsJson, now, now],
        )
        res.json({ ok: true, data: { id: r2.insertId } })
      }
    } catch (e) {
      res.status(400).json({ ok: false, error: e.message })
    }
  })

  r.post('/brewPlan/delete/:id', async (req, res) => {
    const id = parseId(req.params.id)
    if (id == null) return res.status(400).json({ ok: false, error: 'id 无效' })
    const r2 = await dbm.db.execute('DELETE FROM brew_plan WHERE id=?', [id])
    if (r2.changes === 0) return res.status(404).json({ ok: false, error: '计划不存在' })
    res.json({ ok: true, data: {} })
  })

  return r
}

function parsePlan(row) {
  const steps = JSON.parse(row.steps ?? '[]')
  if (!Array.isArray(steps)) throw new Error(`计划「${row.name}」的 steps 不是数组`)
  return {
    ...row,
    steps,
    stepsJson: undefined,
  }
}

export function validatePlan(body) {
  const name = String(body?.name ?? '').trim()
  if (!name || name.length > 64) throw new Error('计划名称必填（1-64 字符）')
  const steps = validateSteps(body?.steps)
  return {
    id: body.id == null || body.id === '' ? null : requirePositiveInteger(body.id, 'id'),
    name,
    coffeeWeight: positiveOrNull(body.coffeeWeight, 'coffeeWeight'),
    ratio: positiveOrNull(body.ratio, 'ratio'),
    stepsJson: JSON.stringify(steps),
  }
}

/**
 * 校验并规范化步骤数组，非法时 throw（时间递增、注水目标递增）。
 * validatePlan 与冲煮记录的计划快照（brewRecord）共用。
 */
export function validateSteps(steps) {
  if (!Array.isArray(steps) || steps.length === 0) throw new Error('至少需要一个步骤')
  let prevEnd = null
  let prevTarget = 0
  return steps.map((s) => {
    if (s.type !== 'pour' && s.type !== 'pause') throw new Error(`步骤类型必须为 pour 或 pause`)
    const startS = Number(s.startS)
    const endS = Number(s.endS)
    if (!Number.isFinite(startS) || !Number.isFinite(endS) || startS < 0 || endS <= startS) {
      throw new Error('步骤起止时间无效（需 ≥0 且 endS > startS）')
    }
    if (prevEnd !== null && startS < prevEnd) throw new Error('步骤时间区间有重叠')
    if (s.type === 'pour') {
      const targetG = Number(s.targetG)
      if (!Number.isFinite(targetG) || targetG <= prevTarget) {
        throw new Error('注水步骤的目标克重必须递增')
      }
      prevTarget = targetG
    }
    if (s.label !== undefined && String(s.label).length > 32) throw new Error('步骤标签过长')
    prevEnd = endS
    return {
      type: s.type,
      label: s.label ? String(s.label) : undefined,
      startS,
      endS,
      targetG: s.type === 'pour' ? Number(s.targetG) : undefined,
    }
  })
}

/** 路径参数转正整数 id，非法返回 null */
export function parseId(v) {
  const n = Number(v)
  return Number.isInteger(n) && n > 0 ? n : null
}

function numOrNull(v) {
  if (v === undefined || v === null || v === '') return null
  const n = Number(v)
  if (!Number.isFinite(n)) throw new Error('数值字段无效')
  return n
}

function positiveOrNull(value, name) {
  const number = numOrNull(value)
  if (number === null) return null
  if (number <= 0) throw new Error(`${name} 必须为正数`)
  return number
}

function requirePositiveInteger(value, name) {
  const number = Number(value)
  if (!Number.isInteger(number) || number <= 0) throw new Error(`${name} 必须为正整数`)
  return number
}
