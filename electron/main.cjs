const { app, BrowserWindow, ipcMain, safeStorage } = require('electron')
const crypto = require('node:crypto')
const path = require('node:path')
const fs = require('node:fs')
const Database = require('better-sqlite3')

let database

// Keep Windows toast notifications associated with the installed REDRO Medix app.
if (process.platform === 'win32') app.setAppUserModelId('com.redro.medix')
const APP_KV_ENCRYPTION_PREFIX = 'redro-medix:safe-storage:v1:'

function encodeAppData(value) {
  if (!safeStorage.isEncryptionAvailable()) {
    if (process.platform === 'win32') throw new Error('Windows data encryption is unavailable; refusing to save clinic data')
    return value
  }
  return APP_KV_ENCRYPTION_PREFIX + safeStorage.encryptString(String(value)).toString('base64')
}

function decodeAppData(value) {
  if (typeof value !== 'string') throw new Error('Invalid stored data')
  if (!value.startsWith(APP_KV_ENCRYPTION_PREFIX)) return value
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows data decryption is unavailable')
  const encoded = value.slice(APP_KV_ENCRYPTION_PREFIX.length)
  return safeStorage.decryptString(Buffer.from(encoded, 'base64'))
}

function migrateAppKvEncryption(encode = encodeAppData) {
  if (!safeStorage.isEncryptionAvailable()) {
    if (process.platform === 'win32') throw new Error('Windows data encryption is unavailable; database migration was stopped safely')
    return
  }
  const rows = database.prepare('SELECT key, value FROM app_kv').all()
    .filter(row => !row.value.startsWith(APP_KV_ENCRYPTION_PREFIX))
  if (!rows.length) return
  const update = database.prepare('UPDATE app_kv SET value = ?, updatedAt = ? WHERE key = ?')
  const migrate = database.transaction(items => {
    const now = new Date().toISOString()
    for (const row of items) update.run(encode(row.value), now, row.key)
  })
  migrate(rows)
}

const authenticatedSenders = new Map()
const loginAttempts = new Map()

function assertTrustedFrame(event) {
  const frame = event.senderFrame
  if (!frame || frame !== event.sender.mainFrame) throw new Error('Untrusted IPC frame')
  let url
  try { url = new URL(frame.url) } catch { throw new Error('Untrusted IPC origin') }
  const trusted = app.isPackaged
    ? url.protocol === 'file:' && url.pathname.endsWith('/dist/index.html')
    : url.origin === 'http://127.0.0.1:5173'
  if (!trusted) throw new Error('Untrusted IPC origin')
}

function protectedHandle(channel, handler) {
  ipcMain.handle(channel, (event, ...args) => {
    assertTrustedFrame(event)
    const session = authenticatedSenders.get(event.sender.id)
    if (!session) throw new Error('Authentication required')
    if (session.role !== 'owner') {
      const account = database.prepare('SELECT active, employee_id, role FROM employee_accounts WHERE id = ?').get(session.userId)
      const employee = account ? employeeCollection().find(item => String(item.id) === String(account.employee_id)) : null
      if (!account || !account.active || !employee || employee.status === 'غير نشط' || employeeRoleToAccountRole(employee.role) !== session.role || account.role !== session.role) {
        authenticatedSenders.delete(event.sender.id)
        throw new Error('Employee account is no longer active')
      }
    }
    return handler(event, session, ...args)
  })
}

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
  database.exec(`CREATE TABLE IF NOT EXISTS app_kv (key TEXT PRIMARY KEY, value TEXT NOT NULL, updatedAt TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY, appliedAt TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS local_users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL COLLATE NOCASE UNIQUE,
    password_hash TEXT NOT NULL,
    password_salt TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('owner')),
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS employee_accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    employee_id TEXT NOT NULL UNIQUE,
    username TEXT NOT NULL COLLATE NOCASE UNIQUE,
    password_hash TEXT NOT NULL,
    password_salt TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('manager','doctor','receptionist','accountant')),
    active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    actor_username TEXT NOT NULL DEFAULT '',
    action TEXT NOT NULL,
    entity TEXT NOT NULL,
    entity_id TEXT DEFAULT '',
    summary TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY(user_id) REFERENCES local_users(id) ON DELETE SET NULL
  )`)
  const auditColumns = database.pragma('table_info(audit_logs)')
  if (!auditColumns.some(column => column.name === 'actor_username')) database.exec("ALTER TABLE audit_logs ADD COLUMN actor_username TEXT NOT NULL DEFAULT ''")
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
  migrateAppKvEncryption()
}

function hashPassword(password, salt = crypto.randomBytes(16)) {
  return {
    salt: salt.toString('hex'),
    hash: crypto.scryptSync(String(password), salt, 64).toString('hex')
  }
}

function verifyPassword(password, storedHash, storedSalt) {
  const salt = Buffer.from(storedSalt, 'hex')
  const expected = Buffer.from(storedHash, 'hex')
  const actual = crypto.scryptSync(String(password), salt, 64)
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual)
}

function recordAudit(action, entity, entityId = '', summary = '', actor = null) {
  const owner = actor?.role === 'owner' ? { id: actor.userId } : database.prepare('SELECT id FROM local_users ORDER BY id LIMIT 1').get()
  const actorName = actor?.username || 'system'
  database.prepare('INSERT INTO audit_logs(user_id, actor_username, action, entity, entity_id, summary, created_at) VALUES(?, ?, ?, ?, ?, ?, ?)')
    .run(owner?.id ?? null, actorName, action, entity, String(entityId ?? ''), String(summary).slice(0, 240), new Date().toISOString())
}

const ROLE_PERMISSIONS = {
  owner: { read: ['patients','appointments','transactions','documents','employees','clinic'], write: ['patients','appointments','transactions','documents','employees','clinic'], admin: true },
  manager: { read: ['patients','appointments','transactions','documents','employees','clinic'], write: ['patients','appointments','transactions','documents','employees','clinic'], admin: false },
  doctor: { read: ['patients','appointments','documents','clinic'], write: ['patients','appointments','documents'], admin: false },
  receptionist: { read: ['patients','appointments','clinic'], write: ['patients','appointments'], admin: false },
  accountant: { read: ['patients','transactions','clinic'], write: ['transactions'], admin: false }
}
function assertPermission(session, collection, operation) {
  const permissions = ROLE_PERMISSIONS[session.role]
  if (!permissions || !permissions[operation]?.includes(collection)) throw new Error('Permission denied')
}
function assertOwner(session) {
  if (session.role !== 'owner') throw new Error('Owner permission required')
}
function employeeCollection() {
  const row = database.prepare("SELECT value FROM app_kv WHERE key = 'redro-medix-employees'").get()
  try { const value = row ? JSON.parse(decodeAppData(row.value)) : []; return Array.isArray(value) ? value : [] } catch { return [] }
}
function employeeRoleToAccountRole(role) {
  return ({ 'مدير العيادة':'manager', 'طبيب':'doctor', 'استقبال':'receptionist', 'محاسب':'accountant' })[role]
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

function runDatabaseSmokeTest() {
  const testPassword = 'REDRO-Test-Password-2026!'
  const passwordRecord = hashPassword(testPassword)
  if (!verifyPassword(testPassword, passwordRecord.hash, passwordRecord.salt)) throw new Error('Password hash verification failed')
  if (verifyPassword(testPassword + '-wrong', passwordRecord.hash, passwordRecord.salt)) throw new Error('Incorrect password was accepted')
  const authMarker = 'redro_smoke_' + Date.now()
  let authUserId
  let employeeAccountId
  try {
    const result = database.prepare('INSERT INTO local_users(username, password_hash, password_salt, role, created_at) VALUES(?, ?, ?, ?, ?)')
      .run(authMarker, passwordRecord.hash, passwordRecord.salt, 'owner', new Date().toISOString())
    authUserId = Number(result.lastInsertRowid)
    const stored = database.prepare('SELECT password_hash, password_salt, role FROM local_users WHERE id = ?').get(authUserId)
    if (stored.role !== 'owner' || !verifyPassword(testPassword, stored.password_hash, stored.password_salt)) throw new Error('Local account persistence test failed')
    let duplicateRejected = false
    try {
      database.prepare('INSERT INTO local_users(username, password_hash, password_salt, role, created_at) VALUES(?, ?, ?, ?, ?)')
        .run(authMarker, passwordRecord.hash, passwordRecord.salt, 'owner', new Date().toISOString())
    } catch { duplicateRejected = true }
    if (!duplicateRejected) throw new Error('Duplicate local username was accepted')
    const employeeAccount = database.prepare('INSERT INTO employee_accounts(employee_id, username, password_hash, password_salt, role, active, created_at) VALUES(?, ?, ?, ?, ?, 1, ?)')
      .run('smoke-employee-' + Date.now(), authMarker + '_doctor', passwordRecord.hash, passwordRecord.salt, 'doctor', new Date().toISOString())
    employeeAccountId = Number(employeeAccount.lastInsertRowid)
    const employeeStored = database.prepare('SELECT role, active, password_hash, password_salt FROM employee_accounts WHERE id = ?').get(employeeAccountId)
    if (employeeStored.role !== 'doctor' || employeeStored.active !== 1 || !verifyPassword(testPassword, employeeStored.password_hash, employeeStored.password_salt)) throw new Error('Employee account persistence test failed')
    database.prepare('UPDATE employee_accounts SET active = 0 WHERE id = ?').run(employeeAccountId)
    if (database.prepare('SELECT active FROM employee_accounts WHERE id = ?').get(employeeAccountId).active !== 0) throw new Error('Employee account disable test failed')
    assertPermission({ role: 'doctor' }, 'patients', 'read')
    let denied = false
    try { assertPermission({ role: 'doctor' }, 'transactions', 'write') } catch { denied = true }
    if (!denied) throw new Error('Role permission test failed')
    let receptionistDenied = false
    try { assertPermission({ role: 'receptionist' }, 'documents', 'read') } catch { receptionistDenied = true }
    if (!receptionistDenied) throw new Error('Reception permission test failed')
  } finally {
    if (employeeAccountId) database.prepare('DELETE FROM employee_accounts WHERE id = ?').run(employeeAccountId)
    if (authUserId) database.prepare('DELETE FROM local_users WHERE id = ?').run(authUserId)
  }

  if (safeStorage.isEncryptionAvailable()) {
    const encryptionMarker = 'REDRO_ENCRYPTION_TEST_' + Date.now()
    const encrypted = encodeAppData(encryptionMarker)
    if (!encrypted.startsWith(APP_KV_ENCRYPTION_PREFIX) || decodeAppData(encrypted) !== encryptionMarker) {
      throw new Error('OS-backed local data encryption round-trip failed')
    }
    const legacyKeys = [
      'redro-medix-encryption-migration-test-a',
      'redro-medix-encryption-migration-test-b'
    ]
    const legacyValues = [encryptionMarker + '_A', encryptionMarker + '_B']
    const writeLegacy = database.prepare('INSERT INTO app_kv(key, value, updatedAt) VALUES(?, ?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updatedAt=excluded.updatedAt')
    legacyKeys.forEach((key, index) => writeLegacy.run(key, legacyValues[index], new Date().toISOString()))
    try {
      let rollbackObserved = false
      try {
        let calls = 0
        migrateAppKvEncryption(value => {
          calls += 1
          if (calls === 2) throw new Error('Injected encryption failure for rollback test')
          return encodeAppData(value)
        })
      } catch (error) {
        rollbackObserved = error.message === 'Injected encryption failure for rollback test'
      }
      if (!rollbackObserved) throw new Error('Encryption migration did not propagate the injected failure')
      const afterFailedMigration = database.prepare('SELECT key, value FROM app_kv WHERE key IN (?, ?) ORDER BY key').all(...legacyKeys)
      if (afterFailedMigration.length !== 2 || afterFailedMigration.some((row, index) => row.value !== legacyValues[legacyKeys.indexOf(row.key)])) {
        throw new Error('Encryption migration rollback left partially migrated data')
      }

      migrateAppKvEncryption()
      const migratedRows = database.prepare('SELECT key, value FROM app_kv WHERE key IN (?, ?)').all(...legacyKeys)
      if (migratedRows.length !== 2) throw new Error('Legacy migration did not preserve every row')
      for (const row of migratedRows) {
        const index = legacyKeys.indexOf(row.key)
        if (!row.value.startsWith(APP_KV_ENCRYPTION_PREFIX) || decodeAppData(row.value) !== legacyValues[index]) {
          throw new Error('Legacy local data encryption migration failed')
        }
      }
    } finally {
      database.prepare('DELETE FROM app_kv WHERE key IN (?, ?)').run(...legacyKeys)
    }
  }

  const marker = `REDRO_SMOKE_${Date.now()}`
  const now = new Date().toISOString()
  const key = 'redro-medix-smoke-test'
  let patientId
  let appointmentId
  let transactionId
  let documentId

  try {
    const patient = insertRecord('patients', {
      fullName: marker, phone: '000', age: 30, gender: 'test', notes: 'temporary smoke test', createdAt: now
    })
    patientId = patient.id
    const appointment = insertRecord('appointments', {
      patientId, date: '2099-01-01', time: '09:00', service: 'smoke test', status: 'confirmed'
    })
    appointmentId = appointment.id
    const transaction = insertRecord('transactions', {
      kind: 'income', category: 'smoke test', amount: 1, date: '2099-01-01', note: marker
    })
    transactionId = transaction.id
    const document = insertRecord('documents', { patientId, name: marker, createdAt: now })
    documentId = document.id

    const savedValue = { marker, patientId, appointmentId, transactionId, documentId }
    database.prepare('INSERT INTO app_kv(key, value, updatedAt) VALUES(?, ?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updatedAt=excluded.updatedAt')
      .run(key, encodeAppData(JSON.stringify(savedValue)), now)

    const loaded = JSON.parse(decodeAppData(database.prepare('SELECT value FROM app_kv WHERE key = ?').get(key).value))
    if (loaded.marker !== marker) throw new Error('SQLite key/value persistence check failed')
    if (database.prepare('SELECT fullName FROM patients WHERE id = ?').get(patientId)?.fullName !== marker) throw new Error('Patient insert/read check failed')
    if (database.prepare('SELECT patientId FROM appointments WHERE id = ?').get(appointmentId)?.patientId !== patientId) throw new Error('Appointment relation check failed')
    if (database.prepare('SELECT amount FROM transactions WHERE id = ?').get(transactionId)?.amount !== 1) throw new Error('Transaction insert/read check failed')
    if (database.prepare('SELECT name FROM documents WHERE id = ?').get(documentId)?.name !== marker) throw new Error('Document insert/read check failed')

    let foreignKeyRejected = false
    try {
      insertRecord('appointments', { patientId: -999999, date: '2099-01-01', time: '10:00', service: 'invalid relation' })
    } catch {
      foreignKeyRejected = true
    }
    if (!foreignKeyRejected) throw new Error('SQLite foreign-key constraint check failed')

    console.log('REDRO_MEDIX_AUTH_AND_SQLITE_SMOKE_TEST: PASS')
  } finally {
    if (appointmentId) database.prepare('DELETE FROM appointments WHERE id = ?').run(appointmentId)
    if (documentId) database.prepare('DELETE FROM documents WHERE id = ?').run(documentId)
    if (transactionId) database.prepare('DELETE FROM transactions WHERE id = ?').run(transactionId)
    if (patientId) database.prepare('DELETE FROM patients WHERE id = ?').run(patientId)
    database.prepare('DELETE FROM app_kv WHERE key = ?').run(key)
  }
}

ipcMain.handle('auth:status', event => {
  assertTrustedFrame(event)
  const session = authenticatedSenders.get(event.sender.id)
  if (session && session.role !== 'owner') {
    const account = database.prepare('SELECT active, employee_id, role FROM employee_accounts WHERE id = ?').get(session.userId)
    const employee = account ? employeeCollection().find(item => String(item.id) === String(account.employee_id)) : null
    if (!account || !account.active || !employee || employee.status === 'غير نشط' || employeeRoleToAccountRole(employee.role) !== session.role || account.role !== session.role) {
      authenticatedSenders.delete(event.sender.id)
    }
  }
  return ({
    configured: database.prepare('SELECT COUNT(*) AS count FROM local_users').get().count > 0,
    authenticated: authenticatedSenders.has(event.sender.id),
    ...(authenticatedSenders.get(event.sender.id) || {})
  })
})
ipcMain.handle('auth:setup', (event, credentials) => {
  assertTrustedFrame(event)
  if (database.prepare('SELECT COUNT(*) AS count FROM local_users').get().count > 0) throw new Error('Initial account already exists')
  const username = String(credentials?.username || '').trim()
  const password = String(credentials?.password || '')
  if (username.length > 32 || !/^[a-zA-Z0-9_.-]{3,32}$/.test(username)) throw new Error('Username must be 3-32 characters')
  if (password.length < 12 || password.length > 128) throw new Error('Password must be at least 12 characters')
  const credentialsHash = hashPassword(password)
  const create = database.transaction(() => {
    if (database.prepare('SELECT COUNT(*) AS count FROM local_users').get().count > 0) throw new Error('Initial account already exists')
    database.prepare('INSERT INTO local_users(username, password_hash, password_salt, role, created_at) VALUES(?, ?, ?, ?, ?)')
      .run(username, credentialsHash.hash, credentialsHash.salt, 'owner', new Date().toISOString())
  })
  create()
  const owner = database.prepare('SELECT id FROM local_users WHERE username = ? COLLATE NOCASE').get(username)
  authenticatedSenders.set(event.sender.id, { username, role: 'owner', userId: owner.id })
  return { authenticated: true, username, role: 'owner' }
})
ipcMain.handle('auth:login', (event, credentials) => {
  assertTrustedFrame(event)
  const now = Date.now()
  const attempts = loginAttempts.get(event.sender.id) || { count: 0, resetAt: now + 15 * 60 * 1000 }
  if (now > attempts.resetAt) { attempts.count = 0; attempts.resetAt = now + 15 * 60 * 1000 }
  if (attempts.count >= 5) throw new Error('Too many attempts. Restart the app after 15 minutes.')
  const username = String(credentials?.username || '').trim()
  const password = String(credentials?.password || '')
  if (username.length > 32 || password.length > 128) throw new Error('Invalid username or password')
  const owner = database.prepare('SELECT id, username, password_hash, password_salt, role FROM local_users WHERE username = ? COLLATE NOCASE').get(username)
  const employeeAccount = owner ? null : database.prepare('SELECT id, employee_id, username, password_hash, password_salt, role, active FROM employee_accounts WHERE username = ? COLLATE NOCASE').get(username)
  const account = owner || employeeAccount
  let valid = false
  if (account) valid = verifyPassword(password, account.password_hash, account.password_salt)
  else crypto.scryptSync(password, Buffer.alloc(16), 64)
  if (!valid || (employeeAccount && !employeeAccount.active)) {
    attempts.count += 1
    loginAttempts.set(event.sender.id, attempts)
    throw new Error('Invalid username or password')
  }
  if (employeeAccount) {
    const employee = employeeCollection().find(item => String(item.id) === String(employeeAccount.employee_id))
    if (!employee || employee.status === 'غير نشط' || employeeRoleToAccountRole(employee.role) !== employeeAccount.role) {
      attempts.count += 1
      loginAttempts.set(event.sender.id, attempts)
      throw new Error('Invalid username or password')
    }
  }
  loginAttempts.delete(event.sender.id)
  authenticatedSenders.set(event.sender.id, { username: account.username, role: account.role, userId: account.id, employeeId: employeeAccount?.employee_id || null })
  return { authenticated: true, username: account.username, role: account.role, employeeId: employeeAccount?.employee_id || null }
})
ipcMain.handle('auth:logout', event => {
  assertTrustedFrame(event)
  authenticatedSenders.delete(event.sender.id)
  return true
})
ipcMain.handle('team:list', (event) => {
  assertTrustedFrame(event)
  const session = authenticatedSenders.get(event.sender.id)
  if (!session) throw new Error('Authentication required')
  assertOwner(session)
  return database.prepare('SELECT id, employee_id AS employeeId, username, role, active, created_at AS createdAt FROM employee_accounts ORDER BY id DESC').all()
})
ipcMain.handle('team:create', (event, input) => {
  assertTrustedFrame(event)
  const session = authenticatedSenders.get(event.sender.id)
  if (!session) throw new Error('Authentication required')
  assertOwner(session)
  const employeeId = String(input?.employeeId || '')
  const username = String(input?.username || '').trim()
  const password = String(input?.password || '')
  const role = String(input?.role || '')
  if (!employeeId || !/^[a-zA-Z0-9_.-]{3,32}$/.test(username) || password.length < 12 || password.length > 128) throw new Error('Invalid account details')
  if (!['manager','doctor','receptionist','accountant'].includes(role)) throw new Error('Unsupported employee role')
  if (database.prepare('SELECT 1 FROM local_users WHERE username = ? COLLATE NOCASE').get(username)) throw new Error('Username is already in use')
  const employee = employeeCollection().find(item => String(item.id) === employeeId)
  if (!employee || employee.status === 'غير نشط') throw new Error('Employee is missing or inactive')
  if (employeeRoleToAccountRole(employee.role) !== role) throw new Error('Account role must match employee role')
  const credentialsHash = hashPassword(password)
  const result = database.prepare('INSERT INTO employee_accounts(employee_id, username, password_hash, password_salt, role, active, created_at) VALUES(?, ?, ?, ?, ?, 1, ?)')
    .run(employeeId, username, credentialsHash.hash, credentialsHash.salt, role, new Date().toISOString())
  recordAudit('create', 'employee_account', result.lastInsertRowid, 'إنشاء حساب دخول لموظف', session)
  return { id: Number(result.lastInsertRowid), employeeId, username, role, active: 1 }
})
ipcMain.handle('team:sync-role', (event, accountId) => {
  assertTrustedFrame(event)
  const session = authenticatedSenders.get(event.sender.id)
  if (!session) throw new Error('Authentication required')
  assertOwner(session)
  if (!Number.isInteger(accountId) || accountId < 1) throw new Error('Invalid account')
  const account = database.prepare('SELECT employee_id FROM employee_accounts WHERE id = ?').get(accountId)
  if (!account) throw new Error('Employee account not found')
  const employee = employeeCollection().find(item => String(item.id) === String(account.employee_id))
  const role = employee && employeeRoleToAccountRole(employee.role)
  if (!role) throw new Error('Employee role is not supported')
  database.prepare('UPDATE employee_accounts SET role = ? WHERE id = ?').run(role, accountId)
  recordAudit('update', 'employee_account', accountId, 'مزامنة صلاحية حساب الموظف', session)
  return { role }
})
ipcMain.handle('team:set-active', (event, accountId, active) => {
  assertTrustedFrame(event)
  const session = authenticatedSenders.get(event.sender.id)
  if (!session) throw new Error('Authentication required')
  assertOwner(session)
  if (!Number.isInteger(accountId) || accountId < 1 || typeof active !== 'boolean') throw new Error('Invalid account update')
  database.prepare('UPDATE employee_accounts SET active = ? WHERE id = ?').run(active ? 1 : 0, accountId)
  recordAudit(active ? 'enable' : 'disable', 'employee_account', accountId, active ? 'تفعيل حساب موظف' : 'تعطيل حساب موظف', session)
  return true
})

ipcMain.handle('auth:change-password', (event, credentials) => {
  assertTrustedFrame(event)
  if (!authenticatedSenders.has(event.sender.id)) throw new Error('Authentication required')
  const currentPassword = String(credentials?.currentPassword || '')
  const newPassword = String(credentials?.newPassword || '')
  if (currentPassword.length > 128 || newPassword.length < 12 || newPassword.length > 128) throw new Error('New password must be at least 12 characters')
  const session = authenticatedSenders.get(event.sender.id)
  const user = session.role === 'owner'
    ? database.prepare('SELECT id, password_hash, password_salt FROM local_users WHERE id = ?').get(session.userId)
    : database.prepare('SELECT id, password_hash, password_salt FROM employee_accounts WHERE id = ? AND active = 1').get(session.userId)
  if (!user) throw new Error('Local account not found or disabled')
  if (!verifyPassword(currentPassword, user.password_hash, user.password_salt)) throw new Error('Current password is incorrect')
  const nextCredentials = hashPassword(newPassword)
  const table = session.role === 'owner' ? 'local_users' : 'employee_accounts'
  database.prepare('UPDATE ' + table + ' SET password_hash = ?, password_salt = ? WHERE id = ?')
    .run(nextCredentials.hash, nextCredentials.salt, user.id)
  recordAudit('update', 'account_password', user.id, 'تغيير كلمة مرور الحساب', session)
  return true
})

const STORAGE_KEYS = new Set([
  'redro-medix-patients', 'redro-medix-appointments', 'redro-medix-transactions',
  'redro-medix-documents', 'redro-medix-employees', 'redro-medix-clinic'
])
protectedHandle('storage:get-all', (_event, session) => Object.fromEntries(
  database.prepare('SELECT key, value FROM app_kv').all()
    .filter(row => STORAGE_KEYS.has(row.key) && ROLE_PERMISSIONS[session.role]?.read.includes(row.key.replace(/^redro-medix-/, '')))
    .map(row => [row.key, JSON.parse(decodeAppData(row.value))])
))
protectedHandle('storage:set-many', (_event, session, entries) => {
  if (!entries || typeof entries !== 'object' || Array.isArray(entries)) throw new Error('Invalid storage payload')
  const normalized = Object.entries(entries).map(([key, value]) => {
    if (!STORAGE_KEYS.has(key)) throw new Error('Unsupported storage key')
    assertPermission(session, key.replace(/^redro-medix-/, ''), 'write')
    const serialized = JSON.stringify(value)
    if (serialized === undefined) throw new Error('Invalid storage value')
    return [key, encodeAppData(serialized)]
  })
  const write = database.prepare('INSERT INTO app_kv(key, value, updatedAt) VALUES(?, ?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updatedAt=excluded.updatedAt')
  const save = database.transaction(items => {
    const now = new Date().toISOString()
    for (const [key, value] of items) write.run(key, value, now)
  })
  save(normalized)
  for (const [key] of normalized) {
    const entity = key.replace(/^redro-medix-/, '')
    recordAudit('update', entity, '', 'تحديث بيانات ' + entity, session)
  }
  return true
})
protectedHandle('storage:replace-all', (_event, session, entries) => {
  assertOwner(session)
  if (!entries || typeof entries !== 'object' || Array.isArray(entries)) throw new Error('Invalid storage payload')
  const allowedKeys = new Set([
    'redro-medix-patients', 'redro-medix-appointments', 'redro-medix-transactions',
    'redro-medix-documents', 'redro-medix-employees', 'redro-medix-clinic'
  ])
  const normalized = []
  for (const [key, value] of Object.entries(entries)) {
    if (!allowedKeys.has(key)) throw new Error('Unsupported storage key')
    const serialized = JSON.stringify(value)
    if (serialized === undefined) throw new Error('Invalid storage value')
    normalized.push([key, encodeAppData(serialized)])
  }
  const replace = database.transaction(items => {
    database.prepare("DELETE FROM app_kv WHERE key LIKE 'redro-medix-%'").run()
    const write = database.prepare('INSERT INTO app_kv(key, value, updatedAt) VALUES(?, ?, ?)')
    const now = new Date().toISOString()
    for (const [key, value] of items) write.run(key, value, now)
  })
  replace(normalized)
  recordAudit('restore', 'settings', '', 'استبدال إعدادات التطبيق', session)
  return true
})
protectedHandle('storage:remove', (_event, session, key) => {
  assertOwner(session)
  if (typeof key !== 'string' || !/^redro-medix-[a-z-]+$/.test(key)) throw new Error('Invalid storage key')
  database.prepare('DELETE FROM app_kv WHERE key = ?').run(key)
  recordAudit('delete', 'settings', key, 'حذف إعداد محلي', session)
  return true
})
protectedHandle('storage:clear', (_event, session) => {
  assertOwner(session)
  database.prepare("DELETE FROM app_kv WHERE key LIKE 'redro-medix-%'").run()
  recordAudit('delete', 'settings', '', 'مسح إعدادات التطبيق', session)
  return true
})
protectedHandle('db:count', (_event, session, table) => {
  assertTable(table)
  assertPermission(session, table, 'read')
  return database.prepare(`SELECT COUNT(*) AS count FROM "${table}"`).get().count
})
protectedHandle('db:all', (_event, session, table, order = 'id', direction = 'ASC') => {
  assertTable(table)
  assertPermission(session, table, 'read')
  const allowed = {
    patients: ['id','fullName','createdAt'], appointments: ['id','date','time'],
    transactions: ['id','date'], documents: ['id','createdAt']
  }[table]
  if (!allowed.includes(order)) order = 'id'
  const dir = direction === 'DESC' ? 'DESC' : 'ASC'
  return database.prepare(`SELECT * FROM "${table}" ORDER BY "${order}" ${dir}`).all()
})
protectedHandle('db:add', (_event, session, table, record) => {
  assertPermission(session, table, 'write')
  const saved = insertRecord(table, record)
  recordAudit('create', table, saved.id, 'إضافة سجل جديد', session)
  return saved
})
protectedHandle('db:bulk-add', (_event, session, table, records) => {
  assertTable(table)
  assertPermission(session, table, 'write')
  if (!Array.isArray(records)) throw new Error('Expected an array')
  const saved = database.transaction(items => items.map(record => insertRecord(table, record)))(records)
  recordAudit('create', table, '', `إضافة ${saved.length} سجل`, session)
  return saved
})
protectedHandle('db:clear', (_event, session, table) => {
  assertOwner(session)
  assertTable(table)
  database.prepare(`DELETE FROM "${table}"`).run()
  database.prepare("DELETE FROM sqlite_sequence WHERE name = ?").run(table)
  recordAudit('delete', table, '', 'مسح جميع السجلات', session)
  return true
})
protectedHandle('db:export-all', (_event, session) => {
  assertOwner(session)
  recordAudit('export', 'backup', '', 'تصدير نسخة احتياطية', session)
  return ({
  app: 'REDRO Medix', version: 1, exportedAt: new Date().toISOString(),
  patients: database.prepare('SELECT * FROM patients').all(),
  appointments: database.prepare('SELECT * FROM appointments').all(),
  transactions: database.prepare('SELECT * FROM transactions').all(),
  documents: database.prepare('SELECT * FROM documents').all()
  })
})
protectedHandle('db:replace-all', (_event, session, payload) => {
  assertOwner(session)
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
  recordAudit('restore', 'backup', '', 'استعادة نسخة احتياطية', session)
  return true
})

protectedHandle('db:audit', (_event, session, limit = 100) => {
  assertOwner(session)
  const safeLimit = Math.max(1, Math.min(200, Number.isInteger(limit) ? limit : 100))
  return database.prepare('SELECT id, actor_username AS actorUsername, action, entity, entity_id AS entityId, summary, created_at AS createdAt FROM audit_logs ORDER BY id DESC LIMIT ?').all(safeLimit)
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
  if (process.argv.includes('--smoke-test')) {
    try {
      runDatabaseSmokeTest()
      app.quit()
    } catch (error) {
      console.error('REDRO_MEDIX_SQLITE_SMOKE_TEST: FAIL', error)
      if (database) database.close()
      app.exit(1)
    }
    return
  }
  app.on('web-contents-created', (_event, contents) => {
    contents.on('will-navigate', (navigationEvent, targetUrl) => {
      let allowed = false
      try {
        const target = new URL(targetUrl)
        allowed = app.isPackaged
          ? target.protocol === 'file:' && target.pathname.endsWith('/dist/index.html')
          : target.origin === 'http://127.0.0.1:5173'
      } catch {}
      if (!allowed) navigationEvent.preventDefault()
    })
    contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  })
  createWindow()
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow() })
})
app.on('before-quit', () => { if (database) database.close() })
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
