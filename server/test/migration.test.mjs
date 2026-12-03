/**
 * 旧库增量迁移测试（node:test）：模拟无 planName/planSnapshot 列的历史库文件，
 * createApp 打开后应自动补列，且旧记录可读、快照字段降级为 null。
 */
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import BetterSqlite3 from 'better-sqlite3'
import { createApp } from '../src/index.js'

const tmp = mkdtempSync(path.join(tmpdir(), 'timemore-mig-'))
const file = path.join(tmp, 'old.db')

// 手工建旧结构（无 planName/planSnapshot），写入一条旧记录
{
  const db = new BetterSqlite3(file)
  db.exec(`
    CREATE TABLE brew_plan (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      coffeeWeight REAL,
      ratio REAL,
      steps TEXT NOT NULL DEFAULT '[]',
      createdAt INTEGER NOT NULL,
      updatedAt INTEGER NOT NULL
    );
    CREATE TABLE brew_record (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      mode TEXT NOT NULL,
      planId INTEGER,
      startedAt INTEGER NOT NULL,
      endedAt INTEGER,
      durationMs INTEGER,
      coffeeWeight REAL,
      waterTotal REAL,
      peakFlow REAL,
      avgFlow REAL,
      deviceName TEXT,
      rating INTEGER,
      notes TEXT,
      samples TEXT
    );
    INSERT INTO brew_record (mode, startedAt, samples)
      VALUES ('pour', 1700000000000, '{"t":[0,1000],"w":[0,45],"f":[0,45]}');
  `)
  db.close()
}

const { app, dbm } = await createApp({ type: 'sqlite', sqlite: { file } })
const server = app.listen(0, '127.0.0.1')
await new Promise((r) => server.once('listening', r))
const base = `http://127.0.0.1:${server.address().port}`

after(async () => {
  server.close()
  await dbm.db.close()
  rmSync(tmp, { recursive: true, force: true })
})

test('旧库自动补列且旧记录可读', async () => {
  // 新列已补齐
  const cols = await dbm.db.query('PRAGMA table_info(brew_record)')
  const names = cols.map((c) => c.name)
  assert.ok(names.includes('planName'))
  assert.ok(names.includes('planSnapshot'))
  assert.ok(names.includes('beanName'))
  assert.ok(names.includes('grindSetting'))
  assert.ok(names.includes('waterTemp'))
  assert.ok(names.includes('dripper'))

  // 旧记录仍可读，快照与新参数字段为 null
  const page = await fetch(base + '/api/brewRecord/pageQuery?page=1&size=10').then((x) => x.json())
  assert.equal(page.ok, true)
  assert.equal(page.data.total, 1)
  assert.equal(page.data.list[0].planName, null)
  assert.equal(page.data.list[0].beanName, null)
  assert.equal(page.data.list[0].waterTemp, null)

  const detail = await fetch(base + '/api/brewRecord/getById/1').then((x) => x.json())
  assert.equal(detail.ok, true)
  assert.equal(detail.data.planSnapshot, null)
  assert.deepEqual(detail.data.samples, { t: [0, 1000], w: [0, 45], f: [0, 45] })
})
