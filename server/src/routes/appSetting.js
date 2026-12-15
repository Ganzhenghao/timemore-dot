/**
 * 应用设置路由：单行持久化三组用户设置。
 * 使用 revision 做乐观并发控制，避免多标签页静默覆盖彼此修改。
 */
import { Router } from 'express'

const SETTING_ID = 1
const SCHEMA_VERSION = 1
const AUTO_STOP_MODES = new Set(['none', 'planEnd', 'scaleRemoved'])
const LEAD_SECONDS = new Set([0, 3, 5])
const SHORTCUT_MODIFIERS = new Set(['mod', 'alt', 'shift'])
const SHORTCUT_COMMANDS = [
  'openHelp',
  'goWeigh',
  'goPlans',
  'goHistory',
  'goStats',
  'goSettings',
  'primaryAction',
  'stopAndSave',
  'cycleWeighView',
  'tare',
  'setCoffee',
]
const GLOBAL_COMMANDS = new Set(['openHelp', 'goWeigh', 'goPlans', 'goHistory', 'goStats', 'goSettings'])
const RESERVED_MOD_CODES = new Set([
  'KeyA', 'KeyB', 'KeyC', 'KeyD', 'KeyF', 'KeyG', 'KeyH', 'KeyJ', 'KeyK', 'KeyL',
  'KeyN', 'KeyO', 'KeyP', 'KeyQ', 'KeyR', 'KeyS', 'KeyT', 'KeyU', 'KeyV', 'KeyW',
  'KeyX', 'KeyY', 'KeyZ', 'Digit0', 'Digit1', 'Digit2', 'Digit3', 'Digit4',
  'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Tab', 'Comma', 'Minus', 'Equal',
])

export function appSettingRoutes(dbm) {
  const r = Router()

  r.get('/appSetting/getCurrent', async (req, res) => {
    try {
      res.json({ ok: true, data: await readCurrent(dbm.db) })
    } catch (e) {
      res.status(500).json({ ok: false, error: `读取应用设置失败: ${e.message}` })
    }
  })

  r.post('/appSetting/save', async (req, res) => {
    try {
      const { expectedRevision, patch } = validateSaveBody(req.body)
      const existing = await readStoredSetting(dbm.db)

      if (!existing) {
        if (expectedRevision !== 0) return conflict(res, await readCurrent(dbm.db))
        const settings = validateSettings({
          brew: patch.brew,
          shortcuts: patch.shortcuts,
          audio: patch.audio,
        })
        const now = Date.now()
        try {
          await dbm.db.execute(
            `INSERT INTO app_setting
              (id, schemaVersion, brewSettings, shortcutSettings, audioSettings, revision, updatedAt)
             VALUES (?,?,?,?,?,?,?)`,
            [
              SETTING_ID,
              SCHEMA_VERSION,
              JSON.stringify(settings.brew),
              JSON.stringify(settings.shortcuts),
              JSON.stringify(settings.audio),
              1,
              now,
            ],
          )
        } catch (e) {
          // 两个标签页可能同时首次初始化，唯一主键冲突时由先写入者获胜。
          const winner = await readStoredSetting(dbm.db)
          if (winner) return conflict(res, toView(winner))
          throw e
        }
        return res.json({
          ok: true,
          data: { initialized: true, revision: 1, updatedAt: now, settings },
        })
      }

      const currentRevision = Number(existing.revision)
      if (expectedRevision !== currentRevision) return conflict(res, toView(existing))

      const current = parseStoredSetting(existing)
      const settings = validateSettings({
        brew: { ...current.brew, ...patch.brew },
        shortcuts: { ...current.shortcuts, ...patch.shortcuts },
        audio: { ...current.audio, ...patch.audio },
      })
      const revision = currentRevision + 1
      const now = Date.now()
      const result = await dbm.db.execute(
        `UPDATE app_setting
         SET schemaVersion=?, brewSettings=?, shortcutSettings=?, audioSettings=?, revision=?, updatedAt=?
         WHERE id=? AND revision=?`,
        [
          SCHEMA_VERSION,
          JSON.stringify(settings.brew),
          JSON.stringify(settings.shortcuts),
          JSON.stringify(settings.audio),
          revision,
          now,
          SETTING_ID,
          expectedRevision,
        ],
      )
      if (result.changes === 0) return conflict(res, await readCurrent(dbm.db))
      res.json({ ok: true, data: { initialized: true, revision, updatedAt: now, settings } })
    } catch (e) {
      const status = e instanceof ValidationError ? 400 : 500
      res.status(status).json({ ok: false, error: e.message })
    }
  })

  return r
}

class ValidationError extends Error {}

function validateSaveBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new ValidationError('请求体必须是对象')
  }
  const expectedRevision = Number(body.expectedRevision)
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) {
    throw new ValidationError('expectedRevision 必须是非负整数')
  }
  const patch = body.patch
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    throw new ValidationError('patch 必须是对象')
  }
  const allowed = new Set(['brew', 'shortcuts', 'audio'])
  for (const key of Object.keys(patch)) {
    if (!allowed.has(key)) throw new ValidationError(`未知设置分组: ${key}`)
  }
  if (Object.keys(patch).length === 0) throw new ValidationError('至少提交一个设置分组')
  if (patch.brew !== undefined && (!patch.brew || typeof patch.brew !== 'object' || Array.isArray(patch.brew))) {
    throw new ValidationError('brew 设置必须是对象')
  }
  if (
    patch.shortcuts !== undefined &&
    (!patch.shortcuts || typeof patch.shortcuts !== 'object' || Array.isArray(patch.shortcuts))
  ) {
    throw new ValidationError('shortcuts 设置必须是对象')
  }
  if (patch.audio !== undefined && (!patch.audio || typeof patch.audio !== 'object' || Array.isArray(patch.audio))) {
    throw new ValidationError('audio 设置必须是对象')
  }
  return { expectedRevision, patch }
}

async function readStoredSetting(db) {
  const rows = await db.query('SELECT * FROM app_setting WHERE id=? LIMIT 1', [SETTING_ID])
  return rows[0] ?? null
}

async function readCurrent(db) {
  const row = await readStoredSetting(db)
  if (!row) {
    return {
      initialized: false,
      revision: 0,
      updatedAt: null,
      settings: createDefaultSettings(),
    }
  }
  return toView(row)
}

function toView(row) {
  return {
    initialized: true,
    revision: Number(row.revision),
    updatedAt: Number(row.updatedAt),
    settings: parseStoredSetting(row),
  }
}

function parseStoredSetting(row) {
  try {
    return validateSettings({
      brew: JSON.parse(row.brewSettings),
      shortcuts: JSON.parse(row.shortcutSettings),
      audio: JSON.parse(row.audioSettings),
    })
  } catch (e) {
    throw new Error(`数据库中的设置无效: ${e.message}`)
  }
}

function validateSettings(value) {
  return {
    brew: validateBrew(value?.brew),
    shortcuts: validateShortcuts(value?.shortcuts),
    audio: validateAudio(value?.audio),
  }
}

function validateBrew(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ValidationError('brew 设置无效')
  if (typeof value.rememberLastPlan !== 'boolean') throw new ValidationError('rememberLastPlan 必须是布尔值')
  if (!AUTO_STOP_MODES.has(value.autoStopMode)) throw new ValidationError('autoStopMode 无效')
  return {
    rememberLastPlan: value.rememberLastPlan,
    autoStopMode: value.autoStopMode,
  }
}

function validateAudio(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ValidationError('audio 设置无效')
  for (const key of ['enabled', 'beepEnabled', 'ttsEnabled']) {
    if (typeof value[key] !== 'boolean') throw new ValidationError(`${key} 必须是布尔值`)
  }
  if (!LEAD_SECONDS.has(value.leadSeconds)) throw new ValidationError('提前提醒秒数无效')
  if (typeof value.volume !== 'number' || !Number.isFinite(value.volume) || value.volume < 0.1 || value.volume > 1) {
    throw new ValidationError('音量必须在 0.1 到 1 之间')
  }
  return {
    enabled: value.enabled,
    beepEnabled: value.beepEnabled,
    ttsEnabled: value.ttsEnabled,
    leadSeconds: value.leadSeconds,
    volume: Math.round(value.volume * 100) / 100,
  }
}

function validateShortcuts(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ValidationError('shortcuts 设置无效')
  const unknown = Object.keys(value).find((key) => !SHORTCUT_COMMANDS.includes(key))
  if (unknown) throw new ValidationError(`未知快捷键命令: ${unknown}`)

  const normalized = {}
  const seen = new Set()
  for (const command of SHORTCUT_COMMANDS) {
    if (!Object.hasOwn(value, command)) throw new ValidationError(`缺少快捷键配置: ${command}`)
    const raw = value[command]
    if (raw === null) {
      normalized[command] = null
      continue
    }
    const binding = validateShortcutBinding(command, raw)
    const key = bindingKey(binding)
    if (seen.has(key)) throw new ValidationError('快捷键存在重复绑定')
    seen.add(key)
    normalized[command] = binding
  }
  return normalized
}

function validateShortcutBinding(command, raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new ValidationError(`${command} 快捷键无效`)
  if (typeof raw.code !== 'string' || !raw.code || raw.code === 'Unidentified' || isModifierCode(raw.code)) {
    throw new ValidationError(`${command} 快捷键的按键无效`)
  }

  if (raw.kind === 'double') {
    if (GLOBAL_COMMANDS.has(command)) throw new ValidationError('全局快捷键必须包含修饰键')
    if (!/^(Key[A-Z]|Digit[0-9]|Space)$/.test(raw.code)) {
      throw new ValidationError('连续按键仅支持空格、字母和数字键')
    }
    return { kind: 'double', code: raw.code }
  }
  if (raw.kind !== 'chord' || !Array.isArray(raw.mods)) throw new ValidationError(`${command} 快捷键格式无效`)
  if (raw.mods.some((mod) => !SHORTCUT_MODIFIERS.has(mod))) throw new ValidationError('快捷键修饰键无效')
  const mods = [...new Set(raw.mods)].sort((a, b) => modifierOrder(a) - modifierOrder(b))
  if (mods.length !== raw.mods.length) throw new ValidationError('快捷键修饰键不可重复')
  if (mods.length === 0) throw new ValidationError('组合键至少需要一个修饰键')
  if (raw.code === 'Escape' || raw.code === 'Tab' || ['F5', 'F11', 'F12'].includes(raw.code)) {
    throw new ValidationError('该按键由浏览器或弹层保留')
  }
  if (mods.includes('alt') && raw.code === 'F4') throw new ValidationError('该快捷键由系统保留')
  if (mods.includes('mod') && !mods.includes('alt') && RESERVED_MOD_CODES.has(raw.code)) {
    throw new ValidationError('该组合键由浏览器或操作系统保留')
  }
  return { kind: 'chord', mods, code: raw.code }
}

function isModifierCode(code) {
  return /^(Shift|Control|Alt|Meta)(Left|Right)$/.test(code)
}

function bindingKey(binding) {
  return binding.kind === 'double'
    ? `double:${binding.code}`
    : `chord:${binding.mods.join('+')}:${binding.code}`
}

function modifierOrder(mod) {
  return { mod: 0, alt: 1, shift: 2 }[mod]
}

function conflict(res, view) {
  return res.status(409).json({
    ok: false,
    error: '设置已在其他页面更新，请基于最新数据重试',
    data: view,
  })
}

export function createDefaultSettings() {
  return {
    brew: { rememberLastPlan: true, autoStopMode: 'none' },
    shortcuts: {
      openHelp: { kind: 'chord', mods: ['shift'], code: 'Slash' },
      goWeigh: { kind: 'chord', mods: ['alt'], code: 'Digit1' },
      goPlans: { kind: 'chord', mods: ['alt'], code: 'Digit2' },
      goHistory: { kind: 'chord', mods: ['alt'], code: 'Digit3' },
      goStats: { kind: 'chord', mods: ['alt'], code: 'Digit4' },
      goSettings: { kind: 'chord', mods: ['alt'], code: 'Digit5' },
      primaryAction: { kind: 'chord', mods: ['mod'], code: 'Enter' },
      stopAndSave: { kind: 'chord', mods: ['mod', 'shift'], code: 'Enter' },
      cycleWeighView: { kind: 'chord', mods: ['alt'], code: 'KeyV' },
      tare: { kind: 'double', code: 'Space' },
      setCoffee: { kind: 'double', code: 'KeyS' },
    },
    audio: {
      enabled: false,
      beepEnabled: true,
      ttsEnabled: true,
      leadSeconds: 3,
      volume: 0.7,
    },
  }
}
