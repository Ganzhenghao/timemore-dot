/**
 * 建表 DDL：SQLite / MySQL 两套方言。
 * 规范：不使用物理外键，表关联仅存业务 ID（planId 引用 brew_plan.id）。
 * 列名采用驼峰，与 API 字段一致，省去映射层。
 */

const SQLITE_DDL = [
  `CREATE TABLE IF NOT EXISTS brew_plan (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    coffeeWeight REAL,
    ratio REAL,
    steps TEXT NOT NULL DEFAULT '[]',
    createdAt INTEGER NOT NULL,
    updatedAt INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS brew_record (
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
    samples TEXT,
    planName TEXT,
    planSnapshot TEXT,
    beanName TEXT,
    grindSetting TEXT,
    waterTemp REAL,
    dripper TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_brew_record_startedAt ON brew_record(startedAt)`,
  `CREATE TABLE IF NOT EXISTS app_setting (
    id INTEGER PRIMARY KEY,
    schemaVersion INTEGER NOT NULL,
    brewSettings TEXT NOT NULL,
    shortcutSettings TEXT NOT NULL,
    audioSettings TEXT NOT NULL,
    revision INTEGER NOT NULL,
    updatedAt INTEGER NOT NULL
  )`,
]

const MYSQL_DDL = [
  `CREATE TABLE IF NOT EXISTS brew_plan (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(64) NOT NULL,
    coffeeWeight DOUBLE,
    ratio DOUBLE,
    steps MEDIUMTEXT NOT NULL,
    createdAt BIGINT NOT NULL,
    updatedAt BIGINT NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS brew_record (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    mode VARCHAR(20) NOT NULL,
    planId BIGINT UNSIGNED,
    startedAt BIGINT NOT NULL,
    endedAt BIGINT,
    durationMs BIGINT,
    coffeeWeight DOUBLE,
    waterTotal DOUBLE,
    peakFlow DOUBLE,
    avgFlow DOUBLE,
    deviceName VARCHAR(64),
    rating TINYINT,
    notes TEXT,
    samples MEDIUMTEXT,
    planName VARCHAR(64),
    planSnapshot MEDIUMTEXT,
    beanName VARCHAR(64),
    grindSetting VARCHAR(32),
    waterTemp DOUBLE,
    dripper VARCHAR(32),
    KEY idx_brew_record_startedAt (startedAt)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS app_setting (
    id TINYINT UNSIGNED PRIMARY KEY,
    schemaVersion INT UNSIGNED NOT NULL,
    brewSettings MEDIUMTEXT NOT NULL,
    shortcutSettings MEDIUMTEXT NOT NULL,
    audioSettings MEDIUMTEXT NOT NULL,
    revision BIGINT UNSIGNED NOT NULL,
    updatedAt BIGINT NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
]

export function ddl(dialect) {
  return dialect === 'mysql' ? MYSQL_DDL : SQLITE_DDL
}

/**
 * 旧库增量迁移清单：建表后仍需补齐的列（新列只增不改，可空，回滚只需忽略）。
 * MySQL 8 不支持 ADD COLUMN IF NOT EXISTS，由 adapter 先查 information_schema 再执行。
 */
export function incrementalColumns(dialect) {
  const mysql = dialect === 'mysql'
  return [
    {
      table: 'brew_record',
      column: 'planName',
      alter: `ALTER TABLE brew_record ADD COLUMN planName ${mysql ? 'VARCHAR(64)' : 'TEXT'}`,
    },
    {
      table: 'brew_record',
      column: 'planSnapshot',
      alter: `ALTER TABLE brew_record ADD COLUMN planSnapshot ${mysql ? 'MEDIUMTEXT' : 'TEXT'}`,
    },
    {
      table: 'brew_record',
      column: 'beanName',
      alter: `ALTER TABLE brew_record ADD COLUMN beanName ${mysql ? 'VARCHAR(64)' : 'TEXT'}`,
    },
    {
      table: 'brew_record',
      column: 'grindSetting',
      alter: `ALTER TABLE brew_record ADD COLUMN grindSetting ${mysql ? 'VARCHAR(32)' : 'TEXT'}`,
    },
    {
      table: 'brew_record',
      column: 'waterTemp',
      alter: `ALTER TABLE brew_record ADD COLUMN waterTemp ${mysql ? 'DOUBLE' : 'REAL'}`,
    },
    {
      table: 'brew_record',
      column: 'dripper',
      alter: `ALTER TABLE brew_record ADD COLUMN dripper ${mysql ? 'VARCHAR(32)' : 'TEXT'}`,
    },
  ]
}
