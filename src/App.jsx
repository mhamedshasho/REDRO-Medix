import { useEffect, useMemo, useRef, useState } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { getUpcomingAppointmentReminders } from './notification-utils.mjs'
import { Activity, CalendarDays, Users, Wallet, Plus, Search, ShieldCheck, X, Stethoscope, FileText, Eye, EyeOff, Save, PanelLeftClose, PanelLeftOpen, Printer, UserRound, CircleUserRound, CreditCard, UsersRound, LockKeyhole, KeyRound, ChevronLeft, ArrowLeft } from 'lucide-react'

const MEDIX_LOGO = `${import.meta.env.BASE_URL}medix-logo.svg`

const today = () => { const date = new Date(); const offset = date.getTimezoneOffset(); return new Date(date.getTime() - offset * 60000).toISOString().slice(0, 10) }
const money = value => new Intl.NumberFormat('ar-SY').format(Number(value || 0)) + ' ل.س'
const initialPatients = []
const STORAGE_DEFAULTS = {
  'redro-medix-patients': [],
  'redro-medix-appointments': [],
  'redro-medix-transactions': [],
  'redro-medix-documents': [],
  'redro-medix-employees': [],
  'redro-medix-clinic': { name: 'عيادتي الطبية', phone: '', address: '', specialty: '', logo: '' }
}

const BACKUP_FORMAT = 'REDRO_MEDIX_ENCRYPTED_BACKUP'
const BACKUP_ITERATIONS = 310000
async function deriveBackupKey(password, salt) {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: BACKUP_ITERATIONS, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  )
}
async function encryptBackup(payload, password) {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await deriveBackupKey(password, salt)
  const plaintext = new TextEncoder().encode(JSON.stringify(payload))
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext)
  const toBase64 = bytes => {
    let binary = ''
    const chunkSize = 0x8000
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize))
    }
    return btoa(binary)
  }
  return {
    format: BACKUP_FORMAT,
    version: 1,
    cipher: 'AES-256-GCM',
    kdf: 'PBKDF2-SHA-256',
    iterations: BACKUP_ITERATIONS,
    salt: toBase64(salt),
    iv: toBase64(iv),
    ciphertext: toBase64(new Uint8Array(ciphertext))
  }
}
async function decryptBackup(envelope, password) {
  if (!envelope || envelope.format !== BACKUP_FORMAT || envelope.version !== 1 || envelope.cipher !== 'AES-256-GCM' || envelope.kdf !== 'PBKDF2-SHA-256' || envelope.iterations !== BACKUP_ITERATIONS || typeof envelope.salt !== 'string' || typeof envelope.iv !== 'string' || typeof envelope.ciphertext !== 'string' || envelope.ciphertext.length > 140 * 1024 * 1024) throw new Error('نسخة احتياطية مشفرة غير مدعومة')
  const fromBase64 = value => Uint8Array.from(atob(value), character => character.charCodeAt(0))
  const key = await deriveBackupKey(password, fromBase64(envelope.salt))
  const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(envelope.iv) }, key, fromBase64(envelope.ciphertext))
  return JSON.parse(new TextDecoder().decode(plaintext))
}

const read = (key, fallback) => {
  try { const value = localStorage.getItem(key); return value ? JSON.parse(value) : fallback }
  catch { return fallback }
}

function MedixApp({ role = 'owner' }) {
  const [patients, setPatients] = useState(() => read('redro-medix-patients', initialPatients))
  const [appointments, setAppointments] = useState(() => read('redro-medix-appointments', []))
  const [transactions, setTransactions] = useState(() => read('redro-medix-transactions', []))
  const [documents, setDocuments] = useState(() => read('redro-medix-documents', []))
  const [employees, setEmployees] = useState(() => read('redro-medix-employees', []))
  const [clinic, setClinic] = useState(() => read('redro-medix-clinic', STORAGE_DEFAULTS['redro-medix-clinic']))
  const [storageReady, setStorageReady] = useState(() => !window.medixDB)
  const [storageError, setStorageError] = useState('')
  useEffect(() => {
    if (!window.medixDB) return
    let active = true
    const hydrate = async () => {
      try {
        let stored = await window.medixDB.storageGetAll()
        stored = stored && typeof stored === 'object' ? stored : {}
        const roleKeys = {
          owner: Object.keys(STORAGE_DEFAULTS),
          manager: Object.keys(STORAGE_DEFAULTS),
          doctor: ['redro-medix-patients','redro-medix-appointments','redro-medix-documents','redro-medix-clinic'],
          receptionist: ['redro-medix-patients','redro-medix-appointments','redro-medix-clinic'],
          accountant: ['redro-medix-patients','redro-medix-transactions','redro-medix-clinic']
        }
        const allowedKeys = new Set(roleKeys[role] || [])
        const legacyMissing = {}
        for (const key of Object.keys(STORAGE_DEFAULTS)) {
          if (!allowedKeys.has(key)) { localStorage.removeItem(key); continue }
          if (Object.prototype.hasOwnProperty.call(stored, key)) continue
          const value = localStorage.getItem(key)
          if (value !== null) {
            try { legacyMissing[key] = JSON.parse(value) } catch { /* ignore invalid legacy entry */ }
          }
        }
        if (Object.keys(legacyMissing).length) {
          await window.medixDB.storageSetMany(legacyMissing)
          stored = { ...stored, ...legacyMissing }
        }
        if (!active) return
        const value = (key) => stored?.[key] ?? STORAGE_DEFAULTS[key]
        const nextPatients = Array.isArray(value('redro-medix-patients')) ? value('redro-medix-patients') : []
        const nextAppointments = Array.isArray(value('redro-medix-appointments')) ? value('redro-medix-appointments') : []
        const nextTransactions = Array.isArray(value('redro-medix-transactions')) ? value('redro-medix-transactions') : []
        const nextDocuments = Array.isArray(value('redro-medix-documents')) ? value('redro-medix-documents') : []
        const nextEmployees = Array.isArray(value('redro-medix-employees')) ? value('redro-medix-employees') : []
        const nextClinic = value('redro-medix-clinic')
        setPatients(nextPatients); setAppointments(nextAppointments); setTransactions(nextTransactions)
        setDocuments(nextDocuments); setEmployees(nextEmployees); setClinic(nextClinic)
        // Electron data belongs in encrypted SQLite only; remove any legacy plaintext browser copies.
        for (const key of allowedKeys) localStorage.removeItem(key)
      } catch (error) {
        console.error('REDRO Medix SQLite hydration failed:', error)
        if (active) {
          // Fail closed: never expose stale plaintext localStorage data when SQLite cannot be loaded.
          setPatients([]); setAppointments([]); setTransactions([]); setDocuments([]); setEmployees([])
          setClinic(STORAGE_DEFAULTS['redro-medix-clinic'])
          setStorageError('تعذر فتح قاعدة البيانات المحلية. لم يتم تحميل أي بيانات قديمة غير محمية.')
        }
      } finally {
        if (active) setStorageReady(true)
      }
    }
    hydrate()
    return () => { active = false }
  }, [])
  const [tab, setTab] = useState('overview')
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const sidebarPillRef = useRef(null)
  useEffect(() => {
    const handleShortcut = event => {
      const target = event.target
      const isEditing = target instanceof HTMLElement && (target.isContentEditable || Boolean(target.closest('input, textarea, select, [contenteditable="true"]')))
      if (!isEditing && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'b') {
        event.preventDefault()
        setSidebarCollapsed(value => !value)
      }
    }
    window.addEventListener('keydown', handleShortcut)
    return () => window.removeEventListener('keydown', handleShortcut)
  }, [])
  const moveSidebarPill = event => {
    if (!sidebarPillRef.current || window.matchMedia('(max-width: 700px)').matches) return
    const item = event.currentTarget
    const navElement = item.parentElement
    const navRect = navElement.getBoundingClientRect()
    const itemRect = item.getBoundingClientRect()
    sidebarPillRef.current.style.transform = `translateY(${itemRect.top - navRect.top + navElement.scrollTop}px)`
    sidebarPillRef.current.style.height = `${itemRect.height}px`
    sidebarPillRef.current.style.opacity = '1'
  }
  const hideSidebarPill = () => { if (sidebarPillRef.current) sidebarPillRef.current.style.opacity = '0' }
  const [search, setSearch] = useState('')
  const [modal, setModal] = useState('')
  const [notice, setNotice] = useState('')
  const noticeTimerRef = useRef(null)
  const [notificationSettings, setNotificationSettings] = useState(() => {
    try { return { appointments: true, ...(JSON.parse(localStorage.getItem('redro-medix-notification-settings') || '{}')) } }
    catch { return { appointments: true } }
  })
  const [notificationPermission, setNotificationPermission] = useState(() => typeof Notification === 'undefined' ? 'unsupported' : Notification.permission)
  const [selectedPatient, setSelectedPatient] = useState(null)
  const [receipt, setReceipt] = useState(null)
  const [reportPeriod, setReportPeriod] = useState('month')
  const [reportKind, setReportKind] = useState('all')
  const [reportPatient, setReportPatient] = useState('all')
  const [reportFrom, setReportFrom] = useState('')
  const [reportTo, setReportTo] = useState('')
  const [appointmentDate, setAppointmentDate] = useState('')
  const [appointmentStatus, setAppointmentStatus] = useState('all')
  const [detailDraft, setDetailDraft] = useState({ notes: '', allergies: '', emergencyContact: '', visits: [] })
  const [visitDraft, setVisitDraft] = useState({ date: today(), complaint: '', diagnosis: '', plan: '' })
  const [editingAppointment, setEditingAppointment] = useState(null)
  const [editingEmployee, setEditingEmployee] = useState(null)
  const [employeeSearch, setEmployeeSearch] = useState('')
  const [employeeRole, setEmployeeRole] = useState('all')
  const [financeSearch, setFinanceSearch] = useState('')
  const [settingsSearch, setSettingsSearch] = useState('')
  const [teamAccounts, setTeamAccounts] = useState([])
  const [teamLoading, setTeamLoading] = useState(false)
  const [teamEmployeeId, setTeamEmployeeId] = useState('')
  const [teamUsername, setTeamUsername] = useState('')
  const [teamPassword, setTeamPassword] = useState('')
  const [teamError, setTeamError] = useState('')
  const [accountPasswordMessage, setAccountPasswordMessage] = useState('')
  const [settingsTab, setSettingsTab] = useState('general')
  const [auditLogs, setAuditLogs] = useState([])
  const [auditLoading, setAuditLoading] = useState(false)
  useEffect(() => {
    if (settingsTab !== 'audit' || !window.medixDB) return
    let active = true
    setAuditLoading(true)
    window.medixDB.audit(100).then(rows => { if (active) setAuditLogs(Array.isArray(rows) ? rows : []) }).catch(error => {
      console.error('REDRO Medix audit load failed:', error)
      if (active) setAuditLogs([])
    }).finally(() => { if (active) setAuditLoading(false) })
    return () => { active = false }
  }, [settingsTab])
  const [settingsSection, setSettingsSection] = useState('profile')
  useEffect(() => {
    if (role !== 'owner' || tab !== 'employees' || !window.medixDB) return
    let active = true
    setTeamLoading(true)
    window.medixDB.teamList().then(rows => { if (active) setTeamAccounts(Array.isArray(rows) ? rows : []) }).catch(error => {
      console.error('Employee account load failed:', error)
      if (active) setTeamError('تعذر تحميل حسابات الموظفين')
    }).finally(() => { if (active) setTeamLoading(false) })
    return () => { active = false }
  }, [role, tab])
  const save = async (key, value, setter) => {
    try {
      if (!window.medixDB) {
        localStorage.setItem(key, JSON.stringify(value))
      } else {
        await window.medixDB.storageSetMany({ [key]: value })
      }
      setter(value)
      return true
    } catch (error) {
      console.error('REDRO Medix data save failed:', error)
      notify('تعذر حفظ التغيير. لم يتم اعتماد التعديل.')
      return false
    }
  }
  const income = transactions.filter(x => x.kind === 'income').reduce((s, x) => s + Number(x.amount), 0)
  const expenses = transactions.filter(x => x.kind === 'expense').reduce((s, x) => s + Number(x.amount), 0)
  const filtered = useMemo(() => patients.filter(p => (p.name + ' ' + p.phone).toLowerCase().includes(search.toLowerCase())), [patients, search])
  const filteredEmployees = useMemo(() => employees.filter(employee => (employee.name + ' ' + (employee.phone || '') + ' ' + (employee.email || '')).toLowerCase().includes(employeeSearch.toLowerCase()) && (employeeRole === 'all' || employee.role === employeeRole)), [employees, employeeSearch, employeeRole])
  const reportTransactions = useMemo(() => {
    const now = new Date()
    const start = reportFrom || (reportPeriod === 'day' ? today() : reportPeriod === 'year' ? `${now.getFullYear()}-01-01` : `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-01`)
    const end = reportTo || today()
    return transactions.filter(t => t.date >= start && t.date <= end && (reportKind === 'all' || t.kind === reportKind) && (reportPatient === 'all' || String(t.patientId || '') === reportPatient))
  }, [transactions, reportFrom, reportTo, reportPeriod, reportKind, reportPatient])
  const financeRows = useMemo(() => reportTransactions.filter(t => [t.invoiceNo, t.patient, t.category, t.paymentMethod, t.date].join(' ').toLowerCase().includes(financeSearch.toLowerCase())).sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))), [reportTransactions, financeSearch])
  const appointmentRows = useMemo(() => appointments.filter(a => (!appointmentDate || a.date === appointmentDate) && (appointmentStatus === 'all' || (a.status || 'مؤكد') === appointmentStatus)).sort((a,b) => (a.date + ' ' + a.time).localeCompare(b.date + ' ' + b.time)), [appointments, appointmentDate, appointmentStatus])
  const appointmentSummary = useMemo(() => ({ today: appointments.filter(a=>a.date===today()).length, confirmed: appointments.filter(a=>(a.status||'مؤكد')==='مؤكد').length, completed: appointments.filter(a=>a.status==='مكتمل').length, cancelled: appointments.filter(a=>a.status==='ملغي').length }), [appointments])
  const reportIncome = reportTransactions.filter(t => t.kind === 'income').reduce((sum,t)=>sum+Number(t.amount||0),0)
  const reportExpenses = reportTransactions.filter(t => t.kind === 'expense').reduce((sum,t)=>sum+Number(t.amount||0),0)
  const monthlyFinance = useMemo(() => {
    const months = Array.from({ length: 6 }, (_, index) => {
      const date = new Date()
      date.setDate(1)
      date.setMonth(date.getMonth() - (5 - index))
      const key = date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0')
      return { key, label: date.toLocaleDateString('ar-SY', { month: 'short' }), income: 0, expenses: 0 }
    })
    transactions.forEach(item => {
      const month = months.find(entry => entry.key === String(item.date || '').slice(0, 7))
      if (!month) return
      if (item.kind === 'income') month.income += Number(item.amount || 0)
      else if (item.kind === 'expense') month.expenses += Number(item.amount || 0)
    })
    const max = Math.max(1, ...months.flatMap(item => [item.income, item.expenses]))
    return months.map(item => ({ ...item, incomeHeight: item.income / max * 100, expenseHeight: item.expenses / max * 100 }))
  }, [transactions])
  const notify = text => {
    setNotice(text)
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current)
    noticeTimerRef.current = setTimeout(() => { setNotice(''); noticeTimerRef.current = null }, 3200)
  }
  useEffect(() => () => { if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current) }, [])
  const updateNotificationSettings = patch => {
    setNotificationSettings(current => {
      const next = { ...current, ...patch }
      localStorage.setItem('redro-medix-notification-settings', JSON.stringify(next))
      return next
    })
  }
  const requestNotificationPermission = async () => {
    if (typeof Notification === 'undefined') { notify('إشعارات النظام غير مدعومة في هذا التشغيل'); return }
    try {
      const permission = await Notification.requestPermission()
      setNotificationPermission(permission)
      notify(permission === 'granted' ? 'تم تفعيل إشعارات النظام' : permission === 'denied' ? 'تم رفض الإشعارات من إعدادات النظام' : 'لم يتم منح إذن الإشعارات')
    } catch (error) { console.error('Notification permission request failed:', error); notify('تعذر طلب إذن الإشعارات') }
  }
  const sendTestNotification = () => {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') { notify('فعّل إذن إشعارات النظام أولاً'); return }
    try { const item = new Notification('REDRO Medix', { body: 'الإشعارات تعمل بشكل صحيح على هذا الجهاز.', tag: 'redro-medix-test' }); item.onclick = () => window.focus(); notify('تم إرسال إشعار تجريبي') }
    catch (error) { console.error('Test notification failed:', error); notify('تعذر إرسال الإشعار التجريبي') }
  }
  useEffect(() => {
    if (!notificationSettings.appointments || typeof Notification === 'undefined' || Notification.permission !== 'granted') return
    const checkAppointments = () => {
      for (const { appointment } of getUpcomingAppointmentReminders(appointments, Date.now())) {
        const key = `redro-medix-reminder-${appointment.id}-${appointment.date}-${appointment.time}`
        if (sessionStorage.getItem(key)) continue
        try {
          const reminder = new Notification('REDRO Medix — تذكير موعد', { body: `لديك موعد قريب عند ${String(appointment.time).slice(0, 5)}.`, tag: key })
          reminder.onclick = () => { window.focus(); setTab('appointments') }
          sessionStorage.setItem(key, 'sent')
        } catch (error) { console.error('Appointment notification failed:', error) }
      }
    }
    checkAppointments()
    const timer = setInterval(checkAppointments, 30000)
    return () => clearInterval(timer)
  }, [appointments, notificationSettings.appointments])
  const add = async event => {
    event.preventDefault()
    const data = Object.fromEntries(new FormData(event.currentTarget))
    let saved = false
    if (modal === 'patient') {
      saved = await save('redro-medix-patients', [...patients, { ...data, id: Date.now(), age: Number(data.age || 0), created: today() }], setPatients)
    }
    if (modal === 'employee') {
      const next = editingEmployee ? employees.map(item => item.id === editingEmployee.id ? { ...item, ...data } : item) : [...employees, { ...data, id: Date.now(), created: today() }]
      saved = await save('redro-medix-employees', next, setEmployees)
      if (saved) setEditingEmployee(null)
    }
    if (modal === 'appointment') {
      const patient = patients.find(p => String(p.id) === data.patientId)
      const record = { ...data, patientId: Number(data.patientId), patient: patient?.name || 'مريض', status: editingAppointment?.status || 'مؤكد' }
      const next = editingAppointment ? appointments.map(a => a.id === editingAppointment.id ? { ...a, ...record } : a) : [...appointments, { ...record, id: Date.now() }]
      saved = await save('redro-medix-appointments', next, setAppointments)
      if (saved) setEditingAppointment(null)
    }
    if (modal === 'transaction') {
      const patient = patients.find(p => String(p.id) === data.patientId)
      const id = Date.now()
      const total = Number(data.amount)
      const paidAmount = data.kind === 'income' ? Math.min(total, Math.max(0, Number(data.paidAmount || 0))) : total
      const record = { ...data, id, amount: total, paidAmount, balance: data.kind === 'income' ? Math.max(0, total - paidAmount) : 0, patientId: patient?.id || null, patient: patient?.name || '', invoiceNo: 'RM-' + String(id).slice(-8), dueDate: data.dueDate || '', description: (data.description || '').trim() }
      saved = await save('redro-medix-transactions', [...transactions, record], setTransactions)
    }
    if (saved) { setModal(''); notify('تم حفظ البيانات على هذا الجهاز') }
  }
  const changeAppointmentStatus = async (id, status) => {
    const saved = await save('redro-medix-appointments', appointments.map(a => a.id === id ? { ...a, status } : a), setAppointments)
    if (saved) notify(status === 'ملغي' ? 'تم إلغاء الموعد' : 'تم تحديث حالة الموعد')
  }
  const editAppointment = appointment => { setEditingAppointment(appointment); setModal('appointment') }
  const openPatient = patient => { setSelectedPatient(patient); setDetailDraft({ notes: patient.notes || '', allergies: patient.allergies || '', emergencyContact: patient.emergencyContact || '', visits: patient.visits || [] }); setVisitDraft({ date: today(), complaint: '', diagnosis: '', plan: '' }) }
  const addVisitToDraft = () => { if (!visitDraft.complaint.trim()) { notify('أدخل سبب الزيارة أولاً'); return } setDetailDraft(current => ({ ...current, visits: [{ ...visitDraft, id: Date.now() }, ...(current.visits || [])] })); setVisitDraft({ date: today(), complaint: '', diagnosis: '', plan: '' }); notify('أضيفت الزيارة إلى المسودة') }
  const savePatientDetails = async event => {
    event.preventDefault()
    const updated = patients.map(p => p.id === selectedPatient.id ? { ...p, ...detailDraft } : p)
    if (await save('redro-medix-patients', updated, setPatients)) {
      setSelectedPatient(null)
      notify('تم تحديث ملف المريض محلياً')
    }
  }
  const importData = event => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (file.size > 100 * 1024 * 1024) { notify('حجم النسخة الاحتياطية يتجاوز الحد المسموح (100 ميغابايت)'); return }
    const reader = new FileReader()
    reader.onload = async () => {
      try {
        const envelope = JSON.parse(reader.result)
        let data
        if (envelope?.format === BACKUP_FORMAT) {
          const backupPassword = window.prompt('أدخل كلمة مرور النسخة الاحتياطية لفك التشفير:')
          if (backupPassword === null) return
          if (!backupPassword) throw new Error('يجب إدخال كلمة مرور النسخة الاحتياطية')
          data = await decryptBackup(envelope, backupPassword)
        } else {
          if (!window.confirm('هذه نسخة قديمة غير مشفرة. قد تحتوي على بيانات مرضى بصيغة مقروءة. هل تريد استيرادها؟')) return
          data = envelope
        }
        if (!data || data.app !== 'REDRO Medix' || !Array.isArray(data.patients) || !Array.isArray(data.appointments) || !Array.isArray(data.transactions)) throw new Error('invalid')
        if (!window.confirm('سيؤدي الاستيراد إلى استبدال البيانات الحالية على هذا الجهاز. هل تريد المتابعة؟')) return
        const next = {
          'redro-medix-patients': data.patients,
          'redro-medix-appointments': data.appointments,
          'redro-medix-transactions': data.transactions,
          'redro-medix-documents': Array.isArray(data.documents) ? data.documents : [],
          'redro-medix-employees': Array.isArray(data.employees) ? data.employees : [],
          'redro-medix-clinic': data.clinic && typeof data.clinic === 'object' && !Array.isArray(data.clinic)
            ? data.clinic
            : { name: 'عيادتي الطبية', phone: '', address: '', specialty: '', logo: '' }
        }
        if (window.medixDB) {
          await window.medixDB.storageReplaceAll(next)
          for (const key of Object.keys(next)) localStorage.removeItem(key)
        } else {
          for (const [key, value] of Object.entries(next)) localStorage.setItem(key, JSON.stringify(value))
        }
        setPatients(next['redro-medix-patients'])
        setAppointments(next['redro-medix-appointments'])
        setTransactions(next['redro-medix-transactions'])
        setDocuments(next['redro-medix-documents'])
        setEmployees(next['redro-medix-employees'])
        setClinic(next['redro-medix-clinic'])
        notify('تم فك تشفير النسخة واستيرادها بنجاح')
      } catch (error) {
        console.error('REDRO Medix backup import failed:', error)
        notify('تعذر فك التشفير أو استيراد النسخة. تحقق من كلمة المرور وسلامة الملف.')
      }
    }
    reader.onerror = () => notify('تعذرت قراءة ملف النسخة الاحتياطية')
    reader.readAsText(file)
  }
  const exportData = async () => {
    try {
      if (!window.crypto?.subtle) throw new Error('التشفير غير متاح في هذا الجهاز')
      const backupPassword = window.prompt('أنشئ كلمة مرور للنسخة الاحتياطية (12 محرفاً على الأقل):')
      if (backupPassword === null) return
      if (backupPassword.length < 12) { notify('كلمة مرور النسخة يجب أن تتكون من 12 محرفاً على الأقل'); return }
      const confirmation = window.prompt('أعد إدخال كلمة مرور النسخة الاحتياطية للتأكيد:')
      if (confirmation === null) return
      if (confirmation !== backupPassword) { notify('كلمتا المرور غير متطابقتين'); return }
      const payload = { app: 'REDRO Medix', version: 2, exportedAt: new Date().toISOString(), clinic, patients, appointments, transactions, documents, employees }
      const encrypted = await encryptBackup(payload, backupPassword)
      const blob = new Blob([JSON.stringify(encrypted)], { type: 'application/vnd.redro.medix-backup+json' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = 'redro-medix-encrypted-backup.redromedix'
      link.click()
      URL.revokeObjectURL(url)
      notify('تم إنشاء نسخة احتياطية مشفرة AES-256-GCM')
    } catch (error) {
      console.error('REDRO Medix backup export failed:', error)
      notify('تعذر إنشاء النسخة الاحتياطية المشفرة')
    }
  }

  const saveClinicSettings = event => {
    event.preventDefault()
    const form = event.currentTarget
    const next = { name: form.elements.name.value.trim(), phone: form.elements.phone.value.trim(), address: form.elements.address.value.trim(), specialty: form.elements.specialty.value.trim(), logo: clinic.logo || '' }
    const file = form.elements.logo.files?.[0]
    const persist = async value => {
      if (await save('redro-medix-clinic', value, setClinic)) notify('تم حفظ إعدادات العيادة')
    }
    if (!file) { void persist(next); return }
    if (file.size > 350000) { notify('حجم الشعار يجب ألا يتجاوز 350 كيلوبايت'); return }
    if (!file.type.startsWith('image/')) { notify('يرجى اختيار صورة للشعار'); return }
    const reader = new FileReader()
    reader.onload = () => { void persist({ ...next, logo: reader.result }) }
    reader.onerror = () => notify('تعذرت قراءة صورة الشعار')
    reader.readAsDataURL(file)
  }
  const exportAppointments = () => {
    const columns = ['المريض','التاريخ','الوقت','الخدمة','الحالة']
    const rows = appointmentRows.map(a => [a.patient || '', a.date || '', a.time || '', a.service || '', a.status || 'مؤكد'])
    const csv = '\uFEFF' + [columns, ...rows].map(row => row.map(value => '"' + String(value).replaceAll('"','""') + '"').join(',')).join('\r\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a'); link.href = url; link.download = 'redro-medix-appointments.csv'; link.click(); URL.revokeObjectURL(url)
  }
  const exportFinanceReport = () => {
    const columns = ['رقم السند','النوع','المريض','التصنيف','طريقة الدفع','المبلغ','التاريخ']
    const rows = reportTransactions.map(t => [t.invoiceNo || '', t.kind === 'income' ? 'إيراد' : 'مصروف', t.patient || '', t.category || '', t.paymentMethod || '', t.amount || 0, t.date || ''])
    const csv = '\uFEFF' + [columns, ...rows].map(row => row.map(value => '"' + String(value).replaceAll('"','""') + '"').join(',')).join('\r\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a'); link.href = url; link.download = 'redro-medix-finance-report.csv'; link.click(); URL.revokeObjectURL(url)
  }
    const addDocument = event => {
    event.preventDefault()
    const form = event.currentTarget
    const file = form.elements.file.files?.[0]
    if (!file) { notify('اختر ملفاً أولاً'); return }
    if (file.size > 1500000) { notify('الحد الأقصى لحجم الملف 1.5 ميغابايت'); return }
    const reader = new FileReader()
    reader.onload = async () => {
      const patientId = form.elements.patientId.value
      const patient = patients.find(p => String(p.id) === patientId)
      const item = { id: Date.now(), name: file.name, type: file.type || 'application/octet-stream', size: file.size, date: today(), patientId: patient?.id || null, patient: patient?.name || '', data: reader.result }
      if (await save('redro-medix-documents', [...documents, item], setDocuments)) {
        setModal('')
        notify('تم حفظ المستند محلياً')
      }
    }
    reader.onerror = () => notify('تعذرت قراءة الملف')
    reader.readAsDataURL(file)
  }
  const downloadDocument = doc => {
    const link = document.createElement('a'); link.href = doc.data; link.download = doc.name; link.click()
  }
  const removeDocument = async doc => {
    if (!window.confirm('هل تريد حذف هذا المستند من الجهاز؟')) return
    if (await save('redro-medix-documents', documents.filter(item => item.id !== doc.id), setDocuments)) notify('تم حذف المستند')
  }
  const editEmployee = employee => { setEditingEmployee(employee); setModal('employee') }
  const removeEmployee = async employee => {
    if (!window.confirm('هل تريد حذف سجل هذا الموظف؟')) return
    if (await save('redro-medix-employees', employees.filter(item => item.id !== employee.id), setEmployees)) notify('تم حذف سجل الموظف')
  }
  const allNav = [['overview','الرئيسية',Activity],['patients','المرضى',Users],['appointments','المواعيد',CalendarDays],['employees','الموظفون',Users],['finance','المالية',Wallet],['documents','المستندات',FileText],['settings','الإعدادات',FileText],['account','حسابي',UserRound]]
  const roleTabs = { owner: allNav.map(item=>item[0]), manager: ['overview','patients','appointments','employees','finance','documents','account'], doctor: ['overview','patients','appointments','documents','account'], receptionist: ['overview','patients','appointments','account'], accountant: ['overview','finance','account'] }
  const nav = allNav.filter(item => (roleTabs[role] || ['overview']).includes(item[0]))
  const patientActivityRows = selectedPatient ? [
    ...appointments.filter(item => String(item.patientId) === String(selectedPatient.id)).map(item => ({ ...item, activityType: 'appointment', activityDate: item.date, activityLabel: 'موعد', activityTitle: item.service || 'موعد عيادة', activityMeta: (item.time || '') + ' · ' + (item.status || 'مؤكد') })),
    ...transactions.filter(item => String(item.patientId) === String(selectedPatient.id)).map(item => ({ ...item, activityType: 'transaction', activityDate: item.date, activityLabel: item.kind === 'income' ? 'سند قبض' : 'سند صرف', activityTitle: item.category || 'حركة مالية', activityMeta: money(item.amount) + ' · ' + (item.invoiceNo || 'بدون رقم سند') })),
    ...documents.filter(item => String(item.patientId) === String(selectedPatient.id)).map(item => ({ ...item, activityType: 'document', activityDate: item.date, activityLabel: 'مستند', activityTitle: item.name, activityMeta: (item.type || 'ملف') + ' · ' + Math.max(1, Math.round((item.size || 0) / 1024)) + ' KB' })),
    ...(detailDraft.visits || []).map(item => ({ ...item, activityType: 'visit', activityDate: item.date, activityLabel: 'زيارة', activityTitle: item.complaint, activityMeta: item.diagnosis || 'سجل زيارة' }))
  ].sort((a, b) => String(b.activityDate || '').localeCompare(String(a.activityDate || ''))).slice(0, 12) : []
  if (storageError) return <main className="storage-loading" dir="rtl" role="alert"><img src={MEDIX_LOGO} alt="REDRO Medix" style={{width:220,maxWidth:'72vw',height:'auto',objectFit:'contain'}}/><h2>تعذر تحميل البيانات بأمان</h2><p>{storageError}</p><button type="button" className="primary" onClick={() => window.location.reload()}>إعادة المحاولة</button></main>
  if (!storageReady) return <div className="storage-loading" dir="rtl" role="status"><img src={MEDIX_LOGO} alt="MEDIX — نظام إدارة العيادات" style={{width:240,maxWidth:'72vw',height:'auto',objectFit:'contain'}}/><p>جارٍ تحميل قاعدة البيانات المحلية…</p></div>
  return <div className="shell" dir="rtl">
    <aside className={`sidebar${sidebarCollapsed ? " collapsed" : ""}`}><div className="brand"><img className="brand-medix-logo" src={MEDIX_LOGO} alt="MEDIX — نظام إدارة العيادات" style={{width:sidebarCollapsed?54:174,height:sidebarCollapsed?48:96,objectFit:'contain',flexShrink:0,transition:'width .25s ease,height .25s ease'}}/><button type="button" className="sidebar-toggle" onClick={()=>setSidebarCollapsed(value=>!value)} aria-label={sidebarCollapsed?"توسيع القائمة":"طي القائمة"} aria-keyshortcuts="Control+B Meta+B" title={sidebarCollapsed?"توسيع القائمة (Ctrl+B)":"طي القائمة (Ctrl+B)"}>{sidebarCollapsed?<PanelLeftOpen size={17}/>:<PanelLeftClose size={17}/>}</button></div><div className="clinic"><Stethoscope size={19}/><span><b>{clinic.name || "عيادتي الطبية"}</b><small>{clinic.specialty || "نظام الإدارة المحلي"}</small></span></div><p className="nav-title">القائمة الرئيسية</p><nav onMouseLeave={hideSidebarPill} onBlur={event=>{if(!event.currentTarget.contains(event.relatedTarget))hideSidebarPill()}}><div ref={sidebarPillRef} className="glass-pill" aria-hidden="true"/>{nav.map(([id,label,Icon])=><button key={id} type="button" aria-label={label} title={sidebarCollapsed?label:undefined} className={tab===id?'active':''} onClick={()=>setTab(id)} onMouseEnter={moveSidebarPill} onFocus={moveSidebarPill}><Icon size={18}/><span className="sidebar-label">{label}</span></button>)}</nav><div className="side-foot"><span className="online-dot"/> يعمل محلياً على هذا الجهاز</div></aside>
    <main><header><div><small>نظام إدارة العيادات</small><h1>{nav.find(x=>x[0]===tab)?.[1]}</h1></div><span className="date">{new Date().toLocaleDateString('ar-SY',{weekday:'long',day:'numeric',month:'long'})}</span></header>
    {tab==='account'&&<section className="content account-page"><div className="section-head"><div><h2>إعدادات الحساب</h2><p>إدارة كلمة مرور حساب الدخول المحلي لهذا الجهاز.</p></div></div><div className="account-security-card"><div className="account-security-identity"><div className="account-avatar"><UserRound size={22}/></div><div><b>{role==='owner'?'المالك':role==='manager'?'مدير العيادة':role==='doctor'?'طبيب':role==='receptionist'?'الاستقبال':'المحاسب'}</b><span>حساب محلي · صلاحيات {role}</span></div></div><form className="account-password-form" onSubmit={async event=>{event.preventDefault();const form=event.currentTarget;const data=new FormData(form);const currentPassword=String(data.get('currentPassword')||'');const newPassword=String(data.get('newPassword')||'');const confirmPassword=String(data.get('confirmPassword')||'');if(newPassword!==confirmPassword){setAccountPasswordMessage('تأكيد كلمة المرور غير مطابق');return}try{await window.medixDB.authChangePassword({currentPassword,newPassword});form.reset();setAccountPasswordMessage('تم تغيير كلمة المرور بنجاح')}catch(error){setAccountPasswordMessage(error?.message||'تعذر تغيير كلمة المرور')}}}><label>كلمة المرور الحالية<input name="currentPassword" type="password" required maxLength="128" autoComplete="current-password"/></label><label>كلمة المرور الجديدة<input name="newPassword" type="password" required minLength="12" maxLength="128" autoComplete="new-password"/></label><label>تأكيد كلمة المرور الجديدة<input name="confirmPassword" type="password" required minLength="12" maxLength="128" autoComplete="new-password"/></label><button className="primary" type="submit">تحديث كلمة المرور</button></form>{accountPasswordMessage&&<p className="account-password-message" role="status">{accountPasswordMessage}</p>}</div></section>}
    {tab==='overview'&&<section className="content"><div className="hero"><div><span>منصة REDRO الطبية</span><h2>إدارة عيادتك، بصورة أوضح.</h2><p>تابع المرضى والمواعيد والحسابات من لوحة واحدة.</p></div><img src={MEDIX_LOGO} alt="شعار MEDIX" style={{width:190,maxWidth:'30%',height:112,objectFit:'contain',flexShrink:0}}/></div><div className="stats"><Stat icon={Users} label="المرضى" value={patients.length}/><Stat icon={CalendarDays} label="مواعيد اليوم" value={appointmentSummary.today}/><Stat icon={Wallet} label="الإيرادات" value={money(income)}/><Stat icon={Activity} label="المصروفات" value={money(expenses)}/></div><div className="columns"><div className="panel"><div className="panel-head"><h3>مواعيد اليوم</h3><button onClick={()=>{setAppointmentDate(today());setAppointmentStatus('all');setTab('appointments')}}>عرض الجدول ←</button></div>{appointments.filter(a=>a.date===today()).sort((a,b)=>(a.time||'').localeCompare(b.time||'')).slice(0,6).map(a=><div className="line" key={a.id}><b>{a.patient}</b><span>{a.time} · {a.status||'مؤكد'}</span></div>)}{!appointmentSummary.today&&<Empty>لا توجد مواعيد لهذا اليوم.</Empty>}</div><div className="panel"><h3>ملخص المواعيد</h3><div className="appointment-mini-stats"><div><b>{appointmentSummary.confirmed}</b><span>مؤكد</span></div><div><b>{appointmentSummary.completed}</b><span>مكتمل</span></div><div><b>{appointmentSummary.cancelled}</b><span>ملغي</span></div></div><h3 className="quick-actions-title">إجراءات سريعة</h3><button className="quick" onClick={()=>setModal('patient')}><Users/> إضافة مريض جديد <Plus/></button><button className="quick" onClick={()=>setModal(patients.length?'appointment':'patient')}><CalendarDays/> {patients.length?'حجز موعد':'أضف مريضاً قبل الحجز'} <Plus/></button><button className="quick" onClick={()=>setModal('transaction')}><Wallet/> تسجيل حركة مالية <Plus/></button></div></div><div className="privacy"><ShieldCheck/><span><b>خصوصية محلية</b><small>في هذه النسخة التجريبية تُحفظ البيانات في متصفح هذا الجهاز فقط.</small></span></div></section>}
    {tab==='patients'&&<section className="content"><div className="section-head"><div><h2>ملفات المرضى</h2><p>إدارة بيانات المرضى المسجلة محلياً</p></div><button className="primary" onClick={()=>setModal('patient')}><Plus size={17}/> إضافة مريض</button></div><div className="search"><Search/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="ابحث بالاسم أو الهاتف"/></div><div className="panel table-wrap"><table><thead><tr><th>الاسم</th><th>الهاتف</th><th>العمر</th><th>تاريخ التسجيل</th><th>الملف</th></tr></thead><tbody>{filtered.map(p=><tr key={p.id}><td>{p.name}</td><td>{p.phone||'—'}</td><td>{p.age||'—'}</td><td>{p.created}</td><td><button className="table-action" onClick={()=>openPatient(p)}><Eye size={15}/> عرض الملف</button></td></tr>)}</tbody></table>{!filtered.length&&<Empty>لا توجد نتائج.</Empty>}</div></section>}
    {tab==='appointments'&&<section className="content"><div className="section-head"><div><h2>المواعيد</h2><p>جدول مواعيد العيادة</p></div><div className="section-actions"><button className="table-action" onClick={()=>window.print()}>طباعة جدول المواعيد</button><button className="primary" onClick={()=>setModal(patients.length?'appointment':'patient')}><Plus size={17}/> {patients.length?'حجز موعد':'إضافة مريض أولاً'}</button></div></div><div className="appointment-filters panel"><label>تصفية حسب التاريخ<input type="date" value={appointmentDate} onChange={e=>setAppointmentDate(e.target.value)}/></label><label>حالة الموعد<select value={appointmentStatus} onChange={e=>setAppointmentStatus(e.target.value)}><option value="all">جميع الحالات</option><option>مؤكد</option><option>حضر</option><option>مكتمل</option><option>ملغي</option></select></label><button className="table-action" onClick={()=>{setAppointmentDate('');setAppointmentStatus('all')}}>إعادة ضبط</button><button className="table-action" onClick={exportAppointments}>تصدير CSV</button><span className="appointment-count">النتائج: {appointmentRows.length} من {appointments.length}</span></div><div className="panel table-wrap appointment-print-area"><div className="appointment-print-heading"><div><strong>{clinic.name || 'REDRO Medix'}</strong><span>{clinic.specialty || 'نظام إدارة العيادات'}</span>{clinic.phone&&<span>{clinic.phone}</span>}</div><h2>جدول المواعيد</h2><small>تاريخ الطباعة: {new Date().toLocaleDateString('ar-SY')} · عدد المواعيد: {appointmentRows.length}</small></div><table><thead><tr><th>المريض</th><th>التاريخ</th><th>الوقت</th><th>الخدمة</th><th>الحالة</th><th>الإجراءات</th></tr></thead><tbody>{appointmentRows.map(a=><tr key={a.id}><td>{a.patient}</td><td>{a.date}</td><td>{a.time}</td><td>{a.service}</td><td><span className={'status status-'+(a.status==='مكتمل'?'done':a.status==='ملغي'?'cancelled':a.status==='حضر'?'arrived':'confirmed')}>{a.status||'مؤكد'}</span></td><td><div className="appointment-actions"><button className="table-action" onClick={()=>editAppointment(a)}>تعديل</button><select aria-label={'حالة موعد '+a.patient} value={a.status||'مؤكد'} onChange={e=>changeAppointmentStatus(a.id,e.target.value)}><option>مؤكد</option><option>حضر</option><option>مكتمل</option><option>ملغي</option></select></div></td></tr>)}</tbody></table>{!appointmentRows.length&&<Empty>لا توجد مواعيد تطابق عوامل التصفية.</Empty>}</div></section>}
    {tab==='employees'&&<section className="content"><div className="section-head"><div><h2>إدارة الموظفين والأدوار</h2><p>سجل محلي لأعضاء فريق العيادة وتعيين الدور الوظيفي</p></div><button className="primary" onClick={()=>setModal('employee')}><Plus size={17}/> إضافة موظف</button></div><div className="role-notice"><ShieldCheck size={18}/><span>صلاحيات الحسابات المحلية تُفرض داخل عملية Electron. الوصول إلى بيانات العيادة يتحدد حسب الدور الوظيفي.</span></div>{role==='owner'&&<section className="team-account-panel"><div className="team-account-heading"><div><h3>حسابات دخول الموظفين</h3><p>أنشئ حساباً لموظف نشط. صلاحية الحساب تطابق دوره الوظيفي.</p></div><span className="status-pill neutral">إدارة المالك</span></div><form className="team-account-form" onSubmit={async event=>{event.preventDefault();setTeamError('');try{const employee=employees.find(item=>String(item.id)===teamEmployeeId);if(!employee)throw new Error('اختر موظفاً أولاً');const roleMap={'مدير العيادة':'manager','طبيب':'doctor','استقبال':'receptionist','محاسب':'accountant'};await window.medixDB.teamCreate({employeeId:teamEmployeeId,username:teamUsername,password:teamPassword,role:roleMap[employee.role]});setTeamUsername('');setTeamPassword('');setTeamEmployeeId('');setTeamAccounts(await window.medixDB.teamList());notify('تم إنشاء حساب الموظف')}catch(error){setTeamError(error?.message||'تعذر إنشاء الحساب')}}}><label>الموظف<select required value={teamEmployeeId} onChange={event=>setTeamEmployeeId(event.target.value)}><option value="">اختر موظفاً نشطاً</option>{employees.filter(employee=>employee.status!=='غير نشط'&&!teamAccounts.some(account=>String(account.employeeId)===String(employee.id))).map(employee=><option key={employee.id} value={employee.id}>{employee.name} — {employee.role}</option>)}</select></label><label>اسم المستخدم<input required minLength="3" maxLength="32" pattern="[A-Za-z0-9_.-]+" value={teamUsername} onChange={event=>setTeamUsername(event.target.value)} autoComplete="off"/></label><label>كلمة مرور مؤقتة<input required type="password" minLength="12" maxLength="128" value={teamPassword} onChange={event=>setTeamPassword(event.target.value)} autoComplete="new-password"/></label><button className="primary" type="submit" disabled={!teamEmployeeId||teamLoading}>إنشاء الحساب</button></form>{teamError&&<p className="team-account-error" role="alert">{teamError}</p>}<div className="team-account-list">{teamLoading?<p>جارٍ تحميل الحسابات…</p>:teamAccounts.length?teamAccounts.map(account=>{const employee=employees.find(item=>String(item.id)===String(account.employeeId));const expectedRole=({'مدير العيادة':'manager','طبيب':'doctor','استقبال':'receptionist','محاسب':'accountant'})[employee?.role];const needsSync=Boolean(expectedRole&&expectedRole!==account.role);return <div className="team-account-row" key={account.id}><div><b>{employee?.name||'موظف غير موجود'}</b><span>{account.username} · {account.role}{needsSync?' · الدور الوظيفي تغيّر':''}</span></div><span className={'status-pill '+(account.active?'neutral':'danger')}>{account.active?'نشط':'معطل'}</span>{needsSync&&<button className="table-action" type="button" onClick={async()=>{try{await window.medixDB.teamSyncRole(account.id);setTeamAccounts(await window.medixDB.teamList());notify('تمت مزامنة صلاحية الحساب')}catch(error){notify('تعذرت مزامنة الصلاحية')}}}>مزامنة الدور</button>}<button className="table-action" type="button" onClick={async()=>{try{await window.medixDB.teamSetActive(account.id,!account.active);setTeamAccounts(await window.medixDB.teamList());notify(account.active?'تم تعطيل الحساب':'تم تفعيل الحساب')}catch(error){notify('تعذر تحديث الحساب')}}}>{account.active?'تعطيل':'تفعيل'}</button></div>}):<p>لا توجد حسابات موظفين بعد.</p>}</div></section>}<div className="role-grid"><article><b>مدير العيادة</b><p>إدارة التشغيل والإعدادات والموظفين.</p></article><article><b>طبيب</b><p>متابعة ملفات المرضى وسجل الزيارات والمواعيد.</p></article><article><b>استقبال</b><p>تنظيم بيانات المرضى وحجوزات المواعيد.</p></article><article><b>محاسب</b><p>متابعة الحركات المالية والسندات والتقارير.</p></article></div><div className="search employee-search"><Search/><input value={employeeSearch} onChange={e=>setEmployeeSearch(e.target.value)} placeholder="ابحث باسم الموظف أو الهاتف أو البريد"/><select aria-label="تصفية حسب الدور" value={employeeRole} onChange={e=>setEmployeeRole(e.target.value)}><option value="all">كل الأدوار</option><option>مدير العيادة</option><option>طبيب</option><option>استقبال</option><option>محاسب</option></select></div><div className="panel table-wrap"><table><thead><tr><th>اسم الموظف</th><th>الدور</th><th>الهاتف</th><th>البريد الإلكتروني</th><th>الحالة</th><th>الإجراءات</th></tr></thead><tbody>{filteredEmployees.map(employee=><tr key={employee.id}><td>{employee.name}</td><td><span className="role-pill">{employee.role}</span></td><td>{employee.phone||'—'}</td><td>{employee.email||'—'}</td><td>{employee.status||'نشط'}</td><td><div className="employee-actions"><button className="table-action" onClick={()=>editEmployee(employee)}>تعديل</button><button className="table-action danger-action" onClick={()=>removeEmployee(employee)}>حذف السجل</button></div></td></tr>)}</tbody></table>{!filteredEmployees.length&&<Empty>{employees.length?'لا توجد نتائج تطابق البحث والتصفية.':'لا يوجد موظفون مسجلون. أضف أول عضو إلى فريق العيادة.'}</Empty>}</div></section>}
    {tab==='finance'&&<section className="content"><div className="section-head"><div><h2>الإدارة المالية</h2><p>سجل الإيرادات والمصروفات</p></div><button className="primary" onClick={()=>setModal('transaction')}><Plus size={17}/> إضافة حركة</button></div><div className="report-tools panel"><div className="report-periods"><button className={reportPeriod==='day'?'selected':''} onClick={()=>{setReportPeriod('day');setReportFrom('');setReportTo('')}}>اليوم</button><button className={reportPeriod==='month'?'selected':''} onClick={()=>{setReportPeriod('month');setReportFrom('');setReportTo('')}}>هذا الشهر</button><button className={reportPeriod==='year'?'selected':''} onClick={()=>{setReportPeriod('year');setReportFrom('');setReportTo('')}}>هذه السنة</button></div><div className="report-filters"><label>من تاريخ<input type="date" value={reportFrom} onChange={e=>setReportFrom(e.target.value)}/></label><label>إلى تاريخ<input type="date" value={reportTo} onChange={e=>setReportTo(e.target.value)}/></label><label>نوع الحركة<select value={reportKind} onChange={e=>setReportKind(e.target.value)}><option value="all">الكل</option><option value="income">الإيرادات</option><option value="expense">المصروفات</option></select></label><label>المريض<select value={reportPatient} onChange={e=>setReportPatient(e.target.value)}><option value="all">جميع المرضى</option>{patients.map(p=><option key={p.id} value={String(p.id)}>{p.name}</option>)}</select></label><button className="table-action" onClick={()=>{setReportFrom('');setReportTo('');setReportPeriod('month');setReportKind('all');setReportPatient('all')}}>إعادة ضبط</button></div></div><div className="stats"><Stat icon={Wallet} label="إيرادات الفترة" value={money(reportIncome)}/><Stat icon={Activity} label="مصروفات الفترة" value={money(reportExpenses)}/><Stat icon={Activity} label="صافي الفترة" value={money(reportIncome-reportExpenses)}/></div><div className="finance-trend panel"><div className="finance-trend-head"><div><h3>اتجاه الحركة المالية</h3><p>مقارنة الإيرادات والمصروفات خلال آخر ستة أشهر</p></div><div className="finance-legend"><span><i className="income-dot"/> الإيرادات</span><span><i className="expense-dot"/> المصروفات</span></div></div><div className="finance-bars" role="img" aria-label="مخطط مقارنة الإيرادات والمصروفات لآخر ستة أشهر">{monthlyFinance.map(month=><div className="finance-month" key={month.key}><div className="finance-bar-pair"><div className="finance-bar income-bar" style={{height:month.incomeHeight+'%'}} title={'الإيرادات: '+money(month.income)}><span>{month.income?money(month.income):'—'}</span></div><div className="finance-bar expense-bar" style={{height:month.expenseHeight+'%'}} title={'المصروفات: '+money(month.expenses)}><span>{month.expenses?money(month.expenses):'—'}</span></div></div><small>{month.label}</small></div>)}</div></div><div className="finance-list-tools"><label className="search finance-search"><Search size={17}/><input value={financeSearch} onChange={e=>setFinanceSearch(e.target.value)} placeholder="ابحث برقم السند أو المريض أو التصنيف"/></label><button className="table-action" onClick={()=>window.print()}><Printer size={16}/> طباعة التقرير</button></div><div className="finance-report-print"><div className="report-caption">عدد الحركات ضمن التقرير: {financeRows.length}<button className="table-action" onClick={exportFinanceReport}>تصدير التقرير CSV</button></div><div className="panel table-wrap"><table><thead><tr><th>رقم السند</th><th>النوع</th><th>المريض</th><th>التصنيف</th><th>طريقة الدفع</th><th>الإجمالي</th><th>المدفوع</th><th>المتبقي</th><th>الحالة</th><th>التاريخ</th><th>السند</th></tr></thead><tbody>{financeRows.map(t=><tr key={t.id}><td>{t.invoiceNo || '—'}</td><td>{t.kind==='income'?'إيراد':'مصروف'}</td><td>{t.patient || 'غير مرتبط'}</td><td>{t.category}</td><td>{t.paymentMethod || '—'}</td><td>{money(t.amount)}</td><td>{money(t.kind==='income'?(t.paidAmount ?? t.amount):t.amount)}</td><td>{money(t.kind==='income'?Math.max(0,Number(t.amount||0)-Number(t.paidAmount ?? t.amount)):0)}</td><td>{t.kind==='expense'?'مصروف':Number(t.amount||0)-Number(t.paidAmount ?? t.amount)<=0?'مدفوعة':'غير مكتملة'}</td><td>{t.date}</td><td><button className="table-action" onClick={()=>setReceipt(t)}>عرض السند</button></td></tr>)}</tbody></table>{!financeRows.length&&<Empty>لا توجد حركات تطابق البحث والفلاتر المحددة.</Empty>}</div></div></section>}
    {tab==='documents'&&<section className="content"><div className="section-head"><div><h2>المستندات والمرفقات</h2><p>حفظ ملفات العيادة محلياً وربطها بملفات المرضى</p></div><button className="primary" onClick={()=>setModal('document')}><Plus size={17}/> إضافة مستند</button></div><div className="document-notice"><ShieldCheck size={18}/><span>الملفات تُحفظ داخل مساحة المتصفح على هذا الجهاز. الحد الأقصى للملف الواحد 1.5 ميغابايت.</span></div><div className="panel table-wrap"><table><thead><tr><th>اسم المستند</th><th>المريض</th><th>النوع</th><th>الحجم</th><th>تاريخ الإضافة</th><th>الإجراءات</th></tr></thead><tbody>{documents.map(doc=><tr key={doc.id}><td>{doc.name}</td><td>{doc.patient || 'عام'}</td><td>{doc.type}</td><td>{(doc.size/1024).toFixed(0)} KB</td><td>{doc.date}</td><td><div className="document-actions"><button className="table-action" onClick={()=>downloadDocument(doc)}>تنزيل</button><button className="table-action" onClick={()=>removeDocument(doc)}>حذف</button></div></td></tr>)}</tbody></table>{!documents.length&&<Empty>لا توجد مستندات مضافة حتى الآن.</Empty>}</div></section>}
    {tab==='settings'&&<section className="content settings-page">
      <div className="settings-page-title"><div><small>إدارة النظام</small><h2>الإعدادات</h2><p>إدارة بيانات العيادة وتفضيلات التشغيل والنسخ الاحتياطي.</p></div><label className="settings-search"><Search size={17}/><input value={settingsSearch} onChange={e=>setSettingsSearch(e.target.value)} placeholder="ابحث في الإعدادات..." /></label></div>
      <div className="settings-tabs" role="tablist" aria-label="أقسام الإعدادات">{[['general','عام'],['notifications','الإشعارات'],['integrations','التكاملات'],['audit','سجل النشاط'],['security','الأمان']].map(([id,label])=><button type="button" role="tab" aria-selected={settingsTab===id} className={settingsTab===id?'active':''} onClick={()=>setSettingsTab(id)}>{label}</button>)}</div>
      {settingsTab==='general'&&<div className="settings-layout"><aside className="settings-rail"><b>الإعدادات</b>{[['profile','الملف الشخصي'],['account','الحساب'],['billing','الفوترة'],['team','الفريق'],['security','الأمان'],['keys','مفاتيح API']].map(([id,label])=><button type="button" className={settingsSection===id?'active':''} onClick={()=>setSettingsSection(id)}>{label}</button>)}</aside><nav className="settings-mobile-nav" aria-label="أقسام الإعدادات">{[{id:'profile',label:'الملف الشخصي',desc:'بيانات العيادة والشعار',Icon:UserRound},{id:'account',label:'الحساب',desc:'وضع التشغيل المحلي',Icon:CircleUserRound},{id:'billing',label:'الفوترة',desc:'ملخص الإيرادات والمصروفات',Icon:CreditCard},{id:'team',label:'الفريق',desc:'إدارة الموظفين',Icon:UsersRound},{id:'security',label:'الأمان',desc:'الجلسات والتحقق والحماية',Icon:LockKeyhole},{id:'keys',label:'مفاتيح API',desc:'التكاملات الخادمية',Icon:KeyRound}].map(({id,label,desc,Icon})=><button type="button" key={id} className={settingsSection===id?'active':''} onClick={()=>setSettingsSection(id)}><span className="settings-mobile-icon"><Icon size={18}/></span><span className="settings-mobile-copy"><b>{label}</b><small>{desc}</small></span><ChevronLeft size={17} className="settings-mobile-chevron"/></button>)}</nav><div className="settings-main">
        {settingsSection==='profile'&&<form className="settings-form" onSubmit={saveClinicSettings}><div className="settings-section-head"><h3>بيانات العيادة</h3><p>تظهر هذه المعلومات في واجهة النظام والمستندات المطبوعة.</p></div><div className="settings-field"><label>اسم العيادة</label><input name="name" defaultValue={clinic.name} required maxLength="70"/></div><div className="settings-field"><label>التخصص أو الوصف</label><input name="specialty" defaultValue={clinic.specialty} maxLength="90"/></div><div className="settings-field"><label>رقم الهاتف</label><input name="phone" defaultValue={clinic.phone} maxLength="30"/></div><div className="settings-field"><label>العنوان</label><input name="address" defaultValue={clinic.address} maxLength="160"/></div><div className="settings-field"><label>شعار العيادة</label><input name="logo" type="file" accept="image/png,image/jpeg,image/webp"/></div><div className="settings-savebar"><button type="button" className="table-action" onClick={event=>{event.currentTarget.closest('form')?.reset();notify('تم تجاهل التغييرات غير المحفوظة')}}>تجاهل</button><button className="primary" type="submit"><Save size={16}/> حفظ التغييرات</button></div></form>}
        {settingsSection==='account'&&<div className="settings-panel"><div className="settings-section-head"><h3>الحساب</h3><p>معلومات الحساب المحلي على هذا الجهاز.</p></div><div className="settings-row"><span>نوع التشغيل</span><b>محلي على هذا الجهاز</b></div><div className="settings-row"><span>حالة الاتصال بالخادم</span><span className="status-pill neutral">غير متصل</span></div></div>}
        {settingsSection==='billing'&&<div className="settings-panel"><div className="settings-section-head"><h3>الفوترة</h3><p>ملخص الحركات المالية المسجلة محلياً.</p></div><div className="settings-row"><span>إجمالي الإيرادات</span><b>{money(income)}</b></div><div className="settings-row"><span>إجمالي المصروفات</span><b>{money(expenses)}</b></div><div className="settings-row"><span>الرصيد</span><b>{money(income-expenses)}</b></div></div>}
        {settingsSection==='team'&&<div className="settings-panel"><div className="settings-section-head"><h3>الفريق</h3><p>إدارة سجلات الموظفين من قسم الموظفين.</p></div><button className="primary" type="button" onClick={()=>setTab('employees')}>فتح إدارة الموظفين</button></div>}
        {settingsSection==='security'&&<div className="settings-security-grid"><div className="settings-panel"><div className="settings-section-head"><h3>الحساب المحلي</h3><p>تسجيل الدخول المحلي يحمي عمليات قاعدة بيانات SQLite على هذا الجهاز.</p></div><div className="settings-empty"><ShieldCheck size={24}/><b>حساب المالك مفعّل</b><span>الجلسة الحالية مرتبطة بنافذة التطبيق.</span></div><button type="button" className="table-action" onClick={async()=>{try{await window.medixDB?.authLogout();window.location.reload()}catch(error){notify('تعذر إنهاء الجلسة')}}}>تسجيل الخروج</button></div><div className="settings-panel"><div className="settings-section-head"><h3>التحقق بخطوتين</h3><p>لم تتم إضافة المصادقة متعددة العوامل في هذا الإصدار.</p></div><span className="status-pill neutral">غير متاح حالياً</span></div><div className="settings-panel"><div className="settings-section-head"><h3>تغيير كلمة المرور</h3><p>أدخل كلمة المرور الحالية ثم كلمة مرور جديدة لا تقل عن 12 محرفاً.</p></div><form onSubmit={async event=>{event.preventDefault();const form=event.currentTarget;const data=new FormData(form);const currentPassword=String(data.get('currentPassword')||'');const newPassword=String(data.get('newPassword')||'');const confirmPassword=String(data.get('confirmPassword')||'');if(newPassword!==confirmPassword){notify('تأكيد كلمة المرور غير مطابق');return}try{await window.medixDB.authChangePassword({currentPassword,newPassword});form.reset();notify('تم تغيير كلمة المرور بنجاح')}catch(error){notify(error?.message||'تعذر تغيير كلمة المرور')}}}><label>كلمة المرور الحالية<input type="password" name="currentPassword" autoComplete="current-password" required minLength="1"/></label><label>كلمة المرور الجديدة<input type="password" name="newPassword" autoComplete="new-password" required minLength="12" maxLength="128"/></label><label>تأكيد كلمة المرور الجديدة<input type="password" name="confirmPassword" autoComplete="new-password" required minLength="12" maxLength="128"/></label><button type="submit" className="primary">تحديث كلمة المرور</button></form></div><div className="settings-panel"><div className="settings-section-head"><h3>صلاحيات الفريق</h3><p>هذا الإصدار يدعم حساب مالك واحد فقط؛ صلاحيات الموظفين لم تُنفذ بعد.</p></div><span className="status-pill neutral">مالك واحد</span></div></div>}
        {settingsSection==='keys'&&<div className="settings-panel"><div className="settings-section-head"><h3>مفاتيح API</h3><p>لا توجد تكاملات خادمية مفعّلة في هذه النسخة.</p></div><span className="status-pill neutral">لا توجد مفاتيح</span></div>}
        <div className="settings-danger"><div><h3>منطقة خطرة</h3><p>إزالة بيانات REDRO Medix المحلية من هذا المتصفح إجراء لا يمكن التراجع عنه.</p></div><button type="button" className="danger-button" onClick={async()=>{if(window.confirm('سيتم حذف بيانات REDRO Medix المحلية من هذا الجهاز. هل تريد المتابعة؟')){try{if(window.medixDB)await window.medixDB.storageClear();['redro-medix-patients','redro-medix-appointments','redro-medix-transactions','redro-medix-documents','redro-medix-employees','redro-medix-clinic'].forEach(key=>localStorage.removeItem(key));window.location.reload()}catch(error){console.error('SQLite clear failed:',error);notify('تعذر حذف البيانات من قاعدة البيانات المحلية')}}}}>حذف البيانات المحلية</button></div>
      </div></div>}
      {settingsTab==='notifications'&&<div className="settings-cards"><div className="settings-card"><div><h3>تذكيرات المواعيد</h3><p>إشعار قبل الموعد خلال 30 دقيقة، ما دام التطبيق مفتوحاً وإذن إشعارات النظام مفعّلاً.</p><span className="status-pill neutral">{notificationSettings.appointments?'مفعّل':'متوقف'}</span></div><button className="table-action" type="button" onClick={()=>updateNotificationSettings({appointments:!notificationSettings.appointments})}>{notificationSettings.appointments?'إيقاف':'تفعيل'}</button></div><div className="settings-card"><div><h3>إذن إشعارات النظام</h3><p>{notificationPermission==='granted'?'تم السماح بإشعارات النظام.':notificationPermission==='denied'?'الإذن مرفوض؛ غيّره من إعدادات النظام.':notificationPermission==='unsupported'?'هذا التشغيل لا يدعم إشعارات النظام.':'لم يتم طلب الإذن بعد.'}</p><span className="status-pill neutral">{notificationPermission==='granted'?'مسموح':notificationPermission==='denied'?'مرفوض':notificationPermission==='unsupported'?'غير مدعوم':'غير محدد'}</span></div><button className="table-action" type="button" onClick={requestNotificationPermission} disabled={notificationPermission==='unsupported'||notificationPermission==='granted'}>طلب الإذن</button></div><div className="settings-card"><div><h3>اختبار الإشعارات</h3><p>أرسل إشعاراً تجريبياً إلى نظام التشغيل للتحقق من ظهوره.</p></div><button className="table-action" type="button" onClick={sendTestNotification}>إرسال إشعار تجريبي</button></div><p className="settings-notice-note">التذكيرات تعمل محلياً أثناء تشغيل REDRO Medix فقط. لا توجد خدمة تعمل في الخلفية بعد إغلاق التطبيق.</p></div>}
      {settingsTab==='integrations'&&<div className="settings-cards">{[['الخادم','لا يوجد خادم متصل حالياً.'],['التخزين السحابي','البيانات محفوظة في المتصفح فقط.'],['واجهات API','التكاملات غير مفعّلة في هذه النسخة.']].filter(x=>(x[0]+' '+x[1]).includes(settingsSearch)).map(([title,desc])=><div className="settings-card"><div><h3>{title}</h3><p>{desc}</p><span className="status-pill neutral">غير متصل</span></div><button className="table-action" type="button" disabled>غير متاح</button></div>)}</div>}
      {settingsTab==='audit'&&<div className="settings-panel"><div className="settings-section-head"><h3>سجل النشاط</h3><p>آخر 100 عملية تغيير أو استيراد أو تصدير مسجلة محلياً على هذا الجهاز.</p></div>{auditLoading?<div className="settings-empty">جارٍ تحميل سجل النشاط…</div>:auditLogs.length===0?<div className="settings-empty"><FileText size={24}/><b>لا توجد أحداث مسجلة بعد</b><span>ستظهر هنا عمليات تعديل البيانات والنسخ الاحتياطي.</span></div>:<div className="audit-list">{auditLogs.map(item=><article className="audit-row" key={item.id}><div className="audit-mark"><FileText size={16}/></div><div className="audit-copy"><b>{item.summary}</b><span>{item.actorUsername ? item.actorUsername + ' · ' : ''}{item.entity} · {item.action}{item.entityId ? ' · #' + item.entityId : ''}</span></div><time>{new Date(item.createdAt).toLocaleString('ar-SY')}</time></article>)}</div>}</div>}
      <div className="settings-mobile-signout"><button type="button" onClick={()=>{setTab('overview');notify('تمت العودة إلى الرئيسية')}}>العودة إلى الرئيسية</button></div>
      <div className="settings-local-backup"><div><h3>النسخ الاحتياطي المحلي</h3><p>النسخ الجديدة مشفرة بكلمة مرور؛ ويمكن استيراد النسخ القديمة غير المشفرة مع تحذير.</p></div><button className="primary" onClick={exportData}>تصدير نسخة مشفرة</button><label className="table-action backup-import">استيراد نسخة<input type="file" accept=".redromedix,.json,application/json" onChange={importData}/></label></div>
    </section>}
    {notice&&<div className="toast">{notice}</div>}
    {selectedPatient&&<div className="backdrop" onClick={e=>e.target===e.currentTarget&&setSelectedPatient(null)}><form className="modal patient-modal" onSubmit={savePatientDetails}><div className="modal-head"><div><small className="profile-kicker">ملف المريض</small><h2>{selectedPatient.name}</h2></div><button type="button" onClick={()=>setSelectedPatient(null)}><X/></button></div><div className="profile-summary"><div><small>العمر</small><b>{selectedPatient.age || '—'}</b></div><div><small>الهاتف</small><b>{selectedPatient.phone || '—'}</b></div><div><small>تاريخ التسجيل</small><b>{selectedPatient.created || '—'}</b></div></div><div className="patient-activity"><div className="visit-heading"><h3>النشاط المرتبط بالملف</h3><span>مواعيد وسندات ومستندات</span></div><div className="patient-activity-summary"><div><b>{appointments.filter(a=>String(a.patientId)===String(selectedPatient.id)).length}</b><span>مواعيد</span></div><div><b>{transactions.filter(t=>String(t.patientId)===String(selectedPatient.id)).length}</b><span>حركات مالية</span></div><div><b>{documents.filter(d=>String(d.patientId)===String(selectedPatient.id)).length}</b><span>مستندات</span></div></div><div className="patient-activity-actions"><button type="button" className="table-action" onClick={()=>{setSelectedPatient(null);setModal('appointment')}}><CalendarDays size={15}/> حجز موعد</button><button type="button" className="table-action" onClick={()=>{setSelectedPatient(null);setModal('transaction')}}><Wallet size={15}/> تسجيل حركة</button><button type="button" className="table-action" onClick={()=>{setSelectedPatient(null);setModal('document')}}><FileText size={15}/> إضافة مستند</button></div><div className="patient-activity-list">{patientActivityRows.map(item=><article className="patient-activity-item" key={item.activityType+'-'+item.id}><div><span className={'activity-kind activity-'+item.activityType}>{item.activityLabel}</span><b>{item.activityTitle}</b><small>{item.activityMeta}</small></div><time>{item.activityDate||'—'}</time>{item.activityType==='transaction'&&<button type="button" className="table-action" onClick={()=>setReceipt(item)}>السند</button>}{item.activityType==='document'&&<button type="button" className="table-action" onClick={()=>downloadDocument(item)}>تنزيل</button>}</article>)}{!appointments.some(a=>String(a.patientId)===String(selectedPatient.id))&&!transactions.some(t=>String(t.patientId)===String(selectedPatient.id))&&!documents.some(d=>String(d.patientId)===String(selectedPatient.id))&&!(detailDraft.visits||[]).length&&<p className="visit-empty">لا يوجد نشاط مرتبط بهذا الملف حتى الآن.</p>}</div></div><label>ملاحظات طبية تجريبية<textarea value={detailDraft.notes} onChange={e=>setDetailDraft({...detailDraft,notes:e.target.value})} rows="4" placeholder="أدخل ملاحظات الملف هنا"/></label><label>الحساسية المعروفة<textarea value={detailDraft.allergies} onChange={e=>setDetailDraft({...detailDraft,allergies:e.target.value})} rows="2" placeholder="لا توجد بيانات مسجلة"/></label><label>جهة اتصال للطوارئ<input value={detailDraft.emergencyContact} onChange={e=>setDetailDraft({...detailDraft,emergencyContact:e.target.value})} placeholder="الاسم ورقم التواصل"/></label><section className="visit-section"><div className="visit-heading"><h3>سجل الزيارات</h3><span>{detailDraft.visits?.length || 0} زيارة</span></div><div className="visit-editor"><label>تاريخ الزيارة<input type="date" value={visitDraft.date} onChange={e=>setVisitDraft({...visitDraft,date:e.target.value})}/></label><label>سبب الزيارة<input value={visitDraft.complaint} onChange={e=>setVisitDraft({...visitDraft,complaint:e.target.value})} placeholder="سبب المراجعة"/></label><label>التشخيص أو التقييم<input value={visitDraft.diagnosis} onChange={e=>setVisitDraft({...visitDraft,diagnosis:e.target.value})} placeholder="اختياري"/></label><label>الخطة والمتابعة<textarea rows="2" value={visitDraft.plan} onChange={e=>setVisitDraft({...visitDraft,plan:e.target.value})} placeholder="ملاحظات المتابعة"/></label><button type="button" className="visit-add" onClick={addVisitToDraft}><Plus size={15}/> إضافة الزيارة للمسودة</button></div><div className="visit-list">{(detailDraft.visits || []).map(v=><article className="visit-card" key={v.id}><div className="visit-card-top"><b>{v.complaint}</b><time>{v.date}</time></div>{v.diagnosis&&<p><strong>التقييم:</strong> {v.diagnosis}</p>}{v.plan&&<p><strong>المتابعة:</strong> {v.plan}</p>}</article>)}{!detailDraft.visits?.length&&<p className="visit-empty">لا توجد زيارات مسجلة لهذا الملف.</p>}</div></section><p className="profile-warning">هذه مساحة تجريبية محلية وليست سجلاً طبياً معتمداً. لا تدخل بيانات مرضى حقيقية.</p><button className="primary submit" type="submit"><Save size={16}/> حفظ الملف</button></form></div>}
    {receipt && (
      <div className="backdrop receipt-backdrop" onClick={(e) => e.target === e.currentTarget && setReceipt(null)}>
        <section className="modal receipt-modal">
          <div className="receipt-print" dir="rtl">
            <div className="receipt-brand">
              {clinic.logo ? <img className="receipt-logo-image" src={clinic.logo} alt="شعار العيادة" /> : <img className="receipt-logo-image" src={MEDIX_LOGO} alt="شعار MEDIX" />}
              <div><strong>{clinic.name || "MEDIX"}</strong><small>{clinic.specialty || "نظام إدارة العيادات"}</small></div>
            </div>
            <div className="receipt-title"><h2>سند مالي</h2><span>{receipt.kind === "income" ? "سند قبض" : "سند صرف"}</span></div>
            <div className="receipt-number"><b>{receipt.invoiceNo || ("RM-" + String(receipt.id).slice(-8))}</b><span>{receipt.date}</span></div>
            <div className="receipt-details">
              <div><small>اسم المريض</small><b>{receipt.patient || "غير مرتبط"}</b></div>
              <div><small>التصنيف</small><b>{receipt.category}</b></div>
              <div><small>طريقة الدفع</small><b>{receipt.paymentMethod || "غير محدد"}</b></div>
              {receipt.description && <div><small>التفاصيل</small><b>{receipt.description}</b></div>}
              {receipt.dueDate && <div><small>تاريخ الاستحقاق</small><b>{receipt.dueDate}</b></div>}
            </div>
            <div className="receipt-total"><span>المبلغ الإجمالي</span><strong>{money(receipt.amount)}</strong></div>
            {receipt.kind === "income" && (
              <div className="receipt-payment-summary">
                <div><span>المدفوع</span><b>{money(receipt.paidAmount !== undefined ? receipt.paidAmount : receipt.amount)}</b></div>
                <div><span>المتبقي</span><b>{money(Math.max(0, Number(receipt.amount || 0) - Number(receipt.paidAmount !== undefined ? receipt.paidAmount : receipt.amount)))}</b></div>
              </div>
            )}
            <p className="receipt-note">{clinic.phone ? "هاتف: " + clinic.phone + " · " : ""}{clinic.address || "تم إنشاء هذا السند بواسطة REDRO Medix."}</p>
          </div>
          <div className="receipt-actions">
            <button className="table-action" type="button" onClick={() => setReceipt(null)}>إغلاق</button>
            <button className="primary" type="button" onClick={() => window.print()}>طباعة السند</button>
          </div>
        </section>
      </div>
    )}
    {modal&&<div className="backdrop" onClick={e=>e.target===e.currentTarget&&setModal('')}><form className="modal" onSubmit={modal==='document'?addDocument:add}><div className="modal-head"><h2>{modal==='document'?'إضافة مستند':modal==='employee'?(editingEmployee?'تعديل بيانات الموظف':'إضافة موظف'):modal==='patient'?'إضافة مريض':modal==='appointment'?(editingAppointment?'تعديل الموعد':'حجز موعد'):'حركة مالية'}</h2><button type="button" onClick={()=>{setModal('');setEditingAppointment(null);setEditingEmployee(null)}}><X/></button></div>
      {modal==='document'&&<><p className="document-form-hint">يمكنك إضافة ملفات PDF أو صور أو مستندات صغيرة. تُخزّن نسخة محلية داخل المتصفح.</p><label>ربط بالمريض (اختياري)<select name="patientId" defaultValue=""><option value="">مستند عام</option>{patients.map(p=><option value={p.id} key={p.id}>{p.name}</option>)}</select></label><label>اختيار الملف<input name="file" type="file" required accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.doc,.docx"/></label></>}
      {modal==='employee'&&<><label>اسم الموظف<input name="name" required maxLength="80" defaultValue={editingEmployee?.name||''}/></label><label>الدور الوظيفي<select name="role" defaultValue={editingEmployee?.role||'طبيب'}><option>مدير العيادة</option><option>طبيب</option><option>استقبال</option><option>محاسب</option></select></label><label>رقم الهاتف<input name="phone" maxLength="30" defaultValue={editingEmployee?.phone||''}/></label><label>البريد الإلكتروني<input name="email" type="email" maxLength="120" defaultValue={editingEmployee?.email||''}/></label><label>الحالة<select name="status" defaultValue={editingEmployee?.status||'نشط'}><option>نشط</option><option>غير نشط</option></select></label></>}
      {modal==='patient'&&<><label>الاسم الكامل<input name="name" required/></label><label>رقم الهاتف<input name="phone"/></label><label>العمر<input name="age" type="number" min="0" max="120"/></label></>}
      {modal==='appointment'&&<><label>المريض<select name="patientId" defaultValue={editingAppointment?.patientId ?? selectedPatient?.id ?? patients[0]?.id ?? ''} required>{patients.map(p=><option value={p.id} key={p.id}>{p.name}</option>)}</select></label><label>التاريخ<input name="date" type="date" defaultValue={editingAppointment?.date || today()} required/></label><label>الوقت<input name="time" type="time" defaultValue={editingAppointment?.time || ''} required/></label><label>الخدمة<input name="service" defaultValue={editingAppointment?.service || ''} required/></label></>}
      {modal==='transaction'&&<><label>النوع<select name="kind"><option value="income">فاتورة إيراد</option><option value="expense">مصروف</option></select></label><label>المريض المرتبط (اختياري)<select name="patientId" defaultValue={selectedPatient?.id ?? ""}><option value="">بدون ربط بمريض</option>{patients.map(p=><option value={p.id} key={p.id}>{p.name}</option>)}</select></label><label>التصنيف أو الخدمة<input name="category" required placeholder="كشف، إجراء، مستلزمات..."/></label><label>تفاصيل الفاتورة (اختياري)<input name="description" maxLength="180" placeholder="وصف مختصر للخدمة أو المصروف"/></label><label>طريقة الدفع<select name="paymentMethod"><option value="نقدي">نقدي</option><option value="بطاقة">بطاقة</option><option value="تحويل">تحويل</option><option value="غير محدد">غير محدد</option></select></label><label>إجمالي المبلغ<input name="amount" type="number" min="1" step="1" required/></label><label>المبلغ المدفوع<input name="paidAmount" type="number" min="0" step="1" defaultValue="0"/></label><label>تاريخ الإصدار<input name="date" type="date" defaultValue={today()} required/></label><label>تاريخ الاستحقاق (اختياري)<input name="dueDate" type="date"/></label><p className="invoice-form-note">يُحسب الرصيد المتبقي تلقائياً من إجمالي الفاتورة والمبلغ المدفوع. للمصروفات يُسجل كامل المبلغ كمصروف.</p></>}
      <button className="primary submit">{modal==='appointment'&&editingAppointment?'حفظ التعديلات':modal==='document'?'حفظ المستند':modal==='employee'?'حفظ الموظف':'حفظ'}</button></form></div>}
    </main>
  </div>
}
function Stat({icon:Icon,label,value}){return <motion.div className="stat" whileHover={{ y: -3 }} transition={{ duration: .18, ease: 'easeOut' }}><span><Icon size={20}/></span><small>{label}</small><b>{value}</b></motion.div>}
function Empty({children}){return <p className="empty">{children}</p>}


export default function App() {
  const reduceMotion = useReducedMotion()
  const [auth, setAuth] = useState({ loading: true, configured: false, authenticated: false, username: '' })
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!window.medixDB) {
      setAuth({ loading: false, configured: false, authenticated: true, username: 'Browser mode' })
      return
    }
    window.medixDB.authStatus()
      .then(status => setAuth({ loading: false, ...status }))
      .catch(() => setAuth({ loading: false, configured: false, authenticated: false, username: '' }))
  }, [])

  const submit = async event => {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const result = auth.configured
        ? await window.medixDB.authLogin({ username: username.trim(), password })
        : await window.medixDB.authSetup({ username: username.trim(), password })
      setAuth({ loading: false, configured: true, ...result })
      setPassword('')
    } catch (err) {
      setError(err?.message || 'تعذّر إكمال تسجيل الدخول. تحقق من البيانات وحاول مجدداً.')
    } finally {
      setBusy(false)
    }
  }

  if (auth.loading) return (
    <main className="auth-loading" aria-live="polite">
      <div className="auth-loading-mark"><img src={MEDIX_LOGO} alt="" /></div>
      <span>جارٍ التحقق من جلسة الدخول…</span>
    </main>
  )

  if (!auth.authenticated) return (
    <main className="glass-auth" dir="rtl">
      <div className="glass-auth-backdrop" aria-hidden="true" />
      <div className="glass-auth-shade" aria-hidden="true" />
      <motion.section
        className="glass-auth-card"
        initial={reduceMotion ? false : { opacity: 0, y: 22, scale: .985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={reduceMotion ? { duration: 0 } : { duration: .55, ease: [0.22, 1, 0.36, 1] }}
      >
        <section className="glass-auth-form-panel">
          <div className="glass-auth-mobile-brand">
            <img src={MEDIX_LOGO} alt="REDRO Medix" />
            <span>REDRO <b>MEDIX</b></span>
          </div>

          <div className="glass-auth-heading">
            <span className="glass-eyebrow">مساحة العمل الطبية المحلية</span>
            <h1>{auth.configured ? 'مرحباً بعودتك' : 'ابدأ إعداد عيادتك'}</h1>
            <p>{auth.configured
              ? 'سجّل الدخول للوصول إلى مساحة العمل المحفوظة على هذا الجهاز.'
              : 'أنشئ حساب المالك الأول لتأمين مساحة العمل المحلية.'}</p>
          </div>

          <form className="glass-auth-fields" onSubmit={submit}>
            <label className="glass-field">
              <span>اسم المستخدم</span>
              <div className="glass-input-wrap">
                <UserRound size={18} aria-hidden="true" />
                <input
                  type="text"
                  value={username}
                  onChange={event => setUsername(event.target.value)}
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck="false"
                  required
                  minLength={3}
                  maxLength={32}
                  pattern="[A-Za-z0-9_.-]+"
                  placeholder="أدخل اسم المستخدم"
                />
              </div>
            </label>

            <label className="glass-field">
              <span>كلمة المرور</span>
              <div className="glass-input-wrap">
                <LockKeyhole size={18} aria-hidden="true" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={event => setPassword(event.target.value)}
                  autoComplete={auth.configured ? 'current-password' : 'new-password'}
                  required
                  minLength={auth.configured ? 1 : 12}
                  maxLength={128}
                  placeholder={auth.configured ? 'أدخل كلمة المرور' : '12 محرفاً على الأقل'}
                />
                <button
                  className="glass-password-toggle"
                  type="button"
                  onClick={() => setShowPassword(value => !value)}
                  aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                  aria-pressed={showPassword}
                >
                  {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
            </label>

            {error && <p className="glass-auth-error" role="alert">{error}</p>}

            <motion.button
              className="glass-submit"
              type="submit"
              disabled={busy}
              whileHover={busy || reduceMotion ? undefined : { y: -1 }}
              whileTap={busy || reduceMotion ? undefined : { scale: .985 }}
            >
              <span>{busy ? 'جارٍ التحقق…' : auth.configured ? 'تسجيل الدخول' : 'إنشاء حساب المالك'}</span>
              {!busy && <ArrowLeft size={17} aria-hidden="true" />}
              {busy && <span className="glass-spinner" aria-hidden="true" />}
            </motion.button>
          </form>

          <div className="glass-auth-footnote">
            <ShieldCheck size={16} />
            <span>تُدار بيانات الدخول محلياً. لا تشارك كلمة المرور مع الآخرين.</span>
          </div>
        </section>

        <aside className="glass-auth-story">
          <div className="glass-story-topline">
            <img src={MEDIX_LOGO} alt="" />
            <span>REDRO <b>MEDIX</b></span>
          </div>
          <motion.div
            className="glass-story-copy"
            initial={reduceMotion ? false : { opacity: 0, x: -14 }}
            animate={{ opacity: 1, x: 0 }}
            transition={reduceMotion ? { duration: 0 } : { delay: .16, duration: .55 }}
          >
            <span className="glass-story-kicker">CLINIC MANAGEMENT · OFFLINE FIRST</span>
            <h2>إدارة أوضح.<br />رعاية أفضل.</h2>
            <p>مساحة عمل موحّدة لتنظيم المواعيد والملفات والعمليات اليومية، مع حفظ محلي على جهازك.</p>
            <div className="glass-story-rule" />
            <div className="glass-story-security">
              <span className="glass-security-icon"><ShieldCheck size={19} /></span>
              <div><b>خصوصية محلية</b><small>الوصول محمي بحساب الجهاز</small></div>
            </div>
          </motion.div>
          <div className="glass-story-footer">
            <span>DESIGNED FOR CLINIC WORKFLOWS</span>
            <span>REDRO ©</span>
          </div>
        </aside>
      </motion.section>
    </main>
  )

  return <MedixApp role={auth.role || 'owner'} />
}
