const { app, BrowserWindow, ipcMain } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const Database = require('better-sqlite3')

let database

const TABLES = new Set(['patients', 'appointments', 'transactions', 'documents'])
const TABLE_SQL = {
  patients: `CREATE TABLE IF NOT EXISTS patients (
    id INTEGER PRIMARY KEY AUTOINCREMENT, fullName TEXT NOT NULL, phone TEXT DEFAULT '',
    age INTEGER DEFAULT 0, gender TEXT DEFAULT '', notes TEXT DEFAULT '', createdAt TEXT NOT NULL
  )`,
  appointments: `CREATE TABLE IF NOT EXISTS appointments (
    id INTEGER PRIMARY KEY AUTOINCREMENT, patientId INTEGER NOT NULL, date TEXT NOT NULL,
    time TEXT NOT NULL, service TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'confirmed',
    FOREIGN KEY(patientId) REFERENCES patients(id) ON DELETE RESTRICT
  )`,
  transactions: `CREATE TABLE IF NOT EXISTS transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL CHECK(kind IN ('income','expense')),
    category TEXT NOT NULL, amount REAL NOT NULL CHECK(amount > 0), date TEXT NOT NULL, note TEXT DEFAULT ''
  )`,
  documents: `CREATE TABLE IF NOT EXISTS documents (
    id INTEGER PRIMARY KEY AUTOINCREMENT, patientId INTEGER, name TEXT NOT NULL,
    createdAt TEXT NOT NULL, FOREIGN KEY(patientId) REFERENCES patients(id) ON DELETE SET NULL
  )`
}

function initDatabase() {
  const dir = path.join(app.getPath('userData'), 'data')
  fs.mkdirSync(dir, { recursive: true })
  database = new Database(path.join(dir, 'redro-medix.sqlite'))
  database.pragma('journal_mode = WAL')
  database.pragma('foreign_keys = ON')
  database.pragma('busy_timeout = 5000')
  database.exec(`CREATE TABLE IF NOT EXISTS app_kv (key TEXT PRIMARY KEY, value TEXT NOT NULL, updatedAt TEXT NOT NULL);\n  CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY, appliedAt TEXT NOT NULL
  )`)
  const applied = database.prepare('SELECT version FROM schema_migrations WHERE version = 1').get()
  if (!applied) {
    const migrate = database.transaction(() => {
      Object.values(TABLE_SQL).forEach(sql => database.exec(sql))
      database.prepare('INSERT INTO schema_migrations(version, appliedAt) VALUES(1, ?)').run(new Date().toISOString())
    })
    migrate()
  } else {
    Object.values(TABLE_SQL).forEach(sql => database.exec(sql))
  }
}

function assertTable(table) {
  if (!TABLES.has(table)) throw new Error('Unsupported data collection')
}
function cleanRecord(table, record) {
  assertTable(table)
  const fields = {
    patients: ['fullName','phone','age','gender','notes','createdAt'],
    appointments: ['patientId','date','time','service','status'],
    transactions: ['kind','category','amount','date','note'],
    documents: ['patientId','name','createdAt']
  }[table]
  const clean = {}
  for (const field of fields) if (record[field] !== undefined) clean[field] = record[field]
  return clean
}
function insertRecord(table, record) {
  const clean = cleanRecord(table, record)
  const keys = Object.keys(clean)
  if (!keys.length) throw new Error('Empty record')
  const columns = keys.map(k => `"${k}"`).join(',')
  const placeholders = keys.map(() => '?').join(',')
  const result = database.prepare(`INSERT INTO "${table}" (${columns}) VALUES (${placeholders})`).run(...keys.map(k => clean[k]))
  return { ...clean, id: Number(result.lastInsertRowid) }
}

ipcMain.handle('storage:get-all', () => Object.fromEntries(database.prepare('SELECT key, value FROM app_kv').all().map(row => [row.key, JSON.parse(row.value)])))
ipcMain.handle('storage:set-many', (_event, entries) => {
  if (!entries || typeof entries !== 'object' || Array.isArray(entries)) throw new Error('Invalid storage payload')
  const write = database.prepare('INSERT INTO app_kv(key, value, updatedAt) VALUES(?, ?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updatedAt=excluded.updatedAt')
  const save = database.transaction(items => {
    for (const [key, value] of Object.entries(items)) {
      if (!/^redro-medix-[a-z-]+$/.test(key)) continue
      write.run(key, JSON.stringify(value), new Date().toISOString())
    }
  })
  save(entries)
  return true
})
ipcMain.handle('storage:remove', (_event, key) => {
  if (typeof key !== 'string' || !/^redro-medix-[a-z-]+$/.test(key)) throw new Error('Invalid storage key')
  database.prepare('DELETE FROM app_kv WHERE key = ?').run(key)
  return true
})
ipcMain.handle('storage:clear', () => {
  database.prepare("DELETE FROM app_kv WHERE key LIKE 'redro-medix-%'").run()
  return true
})
ipcMain.handle('db:count', (_event, table) => {
  assertTable(table)
  return database.prepare(`SELECT COUNT(*) AS count FROM "${table}"`).get().count
})
ipcMain.handle('db:all', (_event, table, order = 'id', direction = 'ASC') => {
  assertTable(table)
  const allowed = {
    patients: ['id','fullName','createdAt'], appointments: ['id','date','time'],
    transactions: ['id','date'], documents: ['id','createdAt']
  }[table]
  if (!allowed.includes(order)) order = 'id'
  const dir = direction === 'DESC' ? 'DESC' : 'ASC'
  return database.prepare(`SELECT * FROM "${table}" ORDER BY "${order}" ${dir}`).all()
})
ipcMain.handle('db:add', (_event, table, record) => insertRecord(table, record))
ipcMain.handle('db:bulk-add', (_event, table, records) => {
  assertTable(table)
  if (!Array.isArray(records)) throw new Error('Expected an array')
  return database.transaction(items => items.map(record => insertRecord(table, record)))(records)
})
ipcMain.handle('db:clear', (_event, table) => {
  assertTable(table)
  database.prepare(`DELETE FROM "${table}"`).run()
  database.prepare("DELETE FROM sqlite_sequence WHERE name = ?").run(table)
  return true
})
ipcMain.handle('db:export-all', () => ({
  app: 'REDRO Medix', version: 1, exportedAt: new Date().toISOString(),
  patients: database.prepare('SELECT * FROM patients').all(),
  appointments: database.prepare('SELECT * FROM appointments').all(),
  transactions: database.prepare('SELECT * FROM transactions').all(),
  documents: database.prepare('SELECT * FROM documents').all()
}))
ipcMain.handle('db:replace-all', (_event, payload) => {
  if (!payload || payload.app !== 'REDRO Medix' || !Array.isArray(payload.patients)) throw new Error('Invalid backup')
  const collections = ['patients','appointments','transactions','documents']
  for (const table of collections) if (payload[table] !== undefined && !Array.isArray(payload[table])) throw new Error('Invalid collection')
  const replace = database.transaction(() => {
    database.pragma('defer_foreign_keys = ON')
    for (const table of ['appointments','transactions','documents','patients']) database.prepare(`DELETE FROM "${table}"`).run()
    for (const table of collections) {
      for (const item of payload[table] || []) {
        const clean = cleanRecord(table, item)
        if (Number.isInteger(item.id) && item.id > 0) {
          const keys = Object.keys(clean)
          const cols = ['id', ...keys].map(k => `"${k}"`).join(',')
          const vals = [item.id, ...keys.map(k => clean[k])]
          database.prepare(`INSERT INTO "${table}" (${cols}) VALUES (${vals.map(()=>'?').join(',')})`).run(...vals)
        } else insertRecord(table, clean)
      }
    }
  })
  replace()
  return true
})

function createWindow() {
  const win = new BrowserWindow({
    width: 1440, height: 920, minWidth: 1050, minHeight: 700,
    backgroundColor: '#f5f5f7',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true, nodeIntegration: false, sandbox: true
    }
  })
  if (!app.isPackaged) win.loadURL('http://127.0.0.1:5173')
  else win.loadFile(path.join(__dirname, '../dist/index.html'))
}
app.whenReady().then(() => {
  initDatabase()
  createWindow()
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow() })
})
app.on('before-quit', () => { if (database) database.close() })
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
