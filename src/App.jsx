import { useMemo, useState } from 'react'
import { Activity, CalendarDays, Users, Wallet, Plus, Search, ShieldCheck, X, Stethoscope, FileText, Eye, Save } from 'lucide-react'

const today = () => new Date().toISOString().slice(0, 10)
const money = value => new Intl.NumberFormat('ar-SY').format(Number(value || 0)) + ' ل.س'
const initialPatients = [
  { id: 1, name: 'سارة أحمد', phone: '—', age: 28, created: today() },
  { id: 2, name: 'عمر خالد', phone: '—', age: 41, created: today() }
]
const read = (key, fallback) => {
  try { const value = localStorage.getItem(key); return value ? JSON.parse(value) : fallback }
  catch { return fallback }
}

export default function App() {
  const [patients, setPatients] = useState(() => read('redro-medix-patients', initialPatients))
  const [appointments, setAppointments] = useState(() => read('redro-medix-appointments', []))
  const [transactions, setTransactions] = useState(() => read('redro-medix-transactions', []))
  const [tab, setTab] = useState('overview')
  const [search, setSearch] = useState('')
  const [modal, setModal] = useState('')
  const [notice, setNotice] = useState('')
  const [selectedPatient, setSelectedPatient] = useState(null)
  const [detailDraft, setDetailDraft] = useState({ notes: '', allergies: '', emergencyContact: '' })
  const [editingAppointment, setEditingAppointment] = useState(null)
  const save = (key, value, setter) => { localStorage.setItem(key, JSON.stringify(value)); setter(value) }
  const income = transactions.filter(x => x.kind === 'income').reduce((s, x) => s + Number(x.amount), 0)
  const expenses = transactions.filter(x => x.kind === 'expense').reduce((s, x) => s + Number(x.amount), 0)
  const filtered = useMemo(() => patients.filter(p => (p.name + ' ' + p.phone).toLowerCase().includes(search.toLowerCase())), [patients, search])
  const notify = text => { setNotice(text); setTimeout(() => setNotice(''), 2600) }
  const add = event => {
    event.preventDefault()
    const data = Object.fromEntries(new FormData(event.currentTarget))
    if (modal === 'patient') save('redro-medix-patients', [...patients, { ...data, id: Date.now(), age: Number(data.age || 0), created: today() }], setPatients)
    if (modal === 'appointment') {
      const patient = patients.find(p => String(p.id) === data.patientId)
      const record = { ...data, patientId: Number(data.patientId), patient: patient?.name || 'مريض', status: editingAppointment?.status || 'مؤكد' }
      const next = editingAppointment ? appointments.map(a => a.id === editingAppointment.id ? { ...a, ...record } : a) : [...appointments, { ...record, id: Date.now() }]
      save('redro-medix-appointments', next, setAppointments)
      setEditingAppointment(null)
    }
    if (modal === 'transaction') save('redro-medix-transactions', [...transactions, { ...data, id: Date.now(), amount: Number(data.amount) }], setTransactions)
    setModal(''); notify('تم حفظ البيانات على هذا الجهاز')
  }
  const changeAppointmentStatus = (id, status) => { save('redro-medix-appointments', appointments.map(a => a.id === id ? { ...a, status } : a), setAppointments); notify(status === 'ملغي' ? 'تم إلغاء الموعد' : 'تم تحديث حالة الموعد') }
  const editAppointment = appointment => { setEditingAppointment(appointment); setModal('appointment') }
  const openPatient = patient => { setSelectedPatient(patient); setDetailDraft({ notes: patient.notes || '', allergies: patient.allergies || '', emergencyContact: patient.emergencyContact || '' }) }
  const savePatientDetails = event => { event.preventDefault(); const updated = patients.map(p => p.id === selectedPatient.id ? { ...p, ...detailDraft } : p); save('redro-medix-patients', updated, setPatients); setSelectedPatient(null); notify('تم تحديث ملف المريض محلياً') }
  const exportData = () => {
    const blob = new Blob([JSON.stringify({ app: 'REDRO Medix', patients, appointments, transactions }, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob); const link = document.createElement('a')
    link.href = url; link.download = 'redro-medix-backup.json'; link.click(); URL.revokeObjectURL(url)
  }
  const nav = [['overview','الرئيسية',Activity],['patients','المرضى',Users],['appointments','المواعيد',CalendarDays],['finance','المالية',Wallet],['settings','الإعدادات',FileText]]
  return <div className="shell" dir="rtl">
    <aside className="sidebar"><div className="brand"><span className="mark">R</span><div><b>REDRO</b><small>MEDIX</small></div></div><div className="clinic"><Stethoscope size={19}/><span><b>عيادتي الطبية</b><small>نظام الإدارة المحلي</small></span></div><p className="nav-title">القائمة الرئيسية</p><nav>{nav.map(([id,label,Icon])=><button key={id} className={tab===id?'active':''} onClick={()=>setTab(id)}><Icon size={18}/>{label}</button>)}</nav><div className="side-foot"><span className="online-dot"/> يعمل محلياً على هذا الجهاز</div></aside>
    <main><header><div><small>نظام إدارة العيادات</small><h1>{nav.find(x=>x[0]===tab)?.[1]}</h1></div><span className="date">{new Date().toLocaleDateString('ar-SY',{weekday:'long',day:'numeric',month:'long'})}</span></header>
    {tab==='overview'&&<section className="content"><div className="hero"><div><span>منصة REDRO الطبية</span><h2>إدارة عيادتك، بصورة أوضح.</h2><p>تابع المرضى والمواعيد والحسابات من لوحة واحدة.</p></div><Activity size={48}/></div><div className="stats"><Stat icon={Users} label="المرضى" value={patients.length}/><Stat icon={CalendarDays} label="مواعيد اليوم" value={appointments.filter(a=>a.date===today()).length}/><Stat icon={Wallet} label="الإيرادات" value={money(income)}/><Stat icon={Activity} label="المصروفات" value={money(expenses)}/></div><div className="columns"><div className="panel"><div className="panel-head"><h3>آخر المواعيد</h3><button onClick={()=>setTab('appointments')}>عرض الكل ←</button></div>{appointments.slice(-5).reverse().map(a=><div className="line" key={a.id}><b>{a.patient}</b><span>{a.date} · {a.time}</span></div>)}{!appointments.length&&<Empty>لا توجد مواعيد مسجلة بعد.</Empty>}</div><div className="panel"><h3>إجراءات سريعة</h3><button className="quick" onClick={()=>setModal('patient')}><Users/> إضافة مريض جديد <Plus/></button><button className="quick" onClick={()=>setModal('appointment')}><CalendarDays/> حجز موعد <Plus/></button><button className="quick" onClick={()=>setModal('transaction')}><Wallet/> تسجيل حركة مالية <Plus/></button></div></div><div className="privacy"><ShieldCheck/><span><b>خصوصية محلية</b><small>في هذه النسخة التجريبية تُحفظ البيانات في متصفح هذا الجهاز فقط.</small></span></div></section>}
    {tab==='patients'&&<section className="content"><div className="section-head"><div><h2>ملفات المرضى</h2><p>إدارة بيانات المرضى المسجلة محلياً</p></div><button className="primary" onClick={()=>setModal('patient')}><Plus size={17}/> إضافة مريض</button></div><div className="search"><Search/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="ابحث بالاسم أو الهاتف"/></div><div className="panel table-wrap"><table><thead><tr><th>الاسم</th><th>الهاتف</th><th>العمر</th><th>تاريخ التسجيل</th><th>الملف</th></tr></thead><tbody>{filtered.map(p=><tr key={p.id}><td>{p.name}</td><td>{p.phone||'—'}</td><td>{p.age||'—'}</td><td>{p.created}</td><td><button className="table-action" onClick={()=>openPatient(p)}><Eye size={15}/> عرض الملف</button></td></tr>)}</tbody></table>{!filtered.length&&<Empty>لا توجد نتائج.</Empty>}</div></section>}
    {tab==='appointments'&&<section className="content"><div className="section-head"><div><h2>المواعيد</h2><p>جدول مواعيد العيادة</p></div><button className="primary" onClick={()=>setModal('appointment')}><Plus size={17}/> حجز موعد</button></div><div className="panel table-wrap"><table><thead><tr><th>المريض</th><th>التاريخ</th><th>الوقت</th><th>الخدمة</th><th>الحالة</th><th>الإجراءات</th></tr></thead><tbody>{appointments.map(a=><tr key={a.id}><td>{a.patient}</td><td>{a.date}</td><td>{a.time}</td><td>{a.service}</td><td><span className={'status status-'+(a.status==='مكتمل'?'done':a.status==='ملغي'?'cancelled':a.status==='حضر'?'arrived':'confirmed')}>{a.status||'مؤكد'}</span></td><td><div className="appointment-actions"><button className="table-action" onClick={()=>editAppointment(a)}>تعديل</button><select aria-label={'حالة موعد '+a.patient} value={a.status||'مؤكد'} onChange={e=>changeAppointmentStatus(a.id,e.target.value)}><option>مؤكد</option><option>حضر</option><option>مكتمل</option><option>ملغي</option></select></div></td></tr>)}</tbody></table>{!appointments.length&&<Empty>لا توجد مواعيد حتى الآن.</Empty>}</div></section>}
    {tab==='finance'&&<section className="content"><div className="section-head"><div><h2>الإدارة المالية</h2><p>سجل الإيرادات والمصروفات</p></div><button className="primary" onClick={()=>setModal('transaction')}><Plus size={17}/> إضافة حركة</button></div><div className="stats"><Stat icon={Wallet} label="الإيرادات" value={money(income)}/><Stat icon={Activity} label="المصروفات" value={money(expenses)}/><Stat icon={Activity} label="الصافي" value={money(income-expenses)}/></div><div className="panel table-wrap"><table><thead><tr><th>النوع</th><th>التصنيف</th><th>المبلغ</th><th>التاريخ</th></tr></thead><tbody>{transactions.map(t=><tr key={t.id}><td>{t.kind==='income'?'إيراد':'مصروف'}</td><td>{t.category}</td><td>{money(t.amount)}</td><td>{t.date}</td></tr>)}</tbody></table>{!transactions.length&&<Empty>لا توجد حركات مالية.</Empty>}</div></section>}
    {tab==='settings'&&<section className="content"><div className="panel settings"><ShieldCheck size={32}/><h2>النسخة المحلية</h2><p>لا يوجد خادم متصل في هذا الإصدار. البيانات محفوظة في مساحة التخزين المحلية للمتصفح.</p><button className="primary" onClick={exportData}>تصدير نسخة احتياطية JSON</button><p className="warning">هذه نسخة تأسيسية للعرض والتجربة فقط. لا تستخدم بيانات مرضى حقيقية قبل استكمال متطلبات الأمان والخصوصية.</p></div></section>}
    {notice&&<div className="toast">{notice}</div>}
    {selectedPatient&&<div className="backdrop" onClick={e=>e.target===e.currentTarget&&setSelectedPatient(null)}><form className="modal patient-modal" onSubmit={savePatientDetails}><div className="modal-head"><div><small className="profile-kicker">ملف المريض</small><h2>{selectedPatient.name}</h2></div><button type="button" onClick={()=>setSelectedPatient(null)}><X/></button></div><div className="profile-summary"><div><small>العمر</small><b>{selectedPatient.age || '—'}</b></div><div><small>الهاتف</small><b>{selectedPatient.phone || '—'}</b></div><div><small>تاريخ التسجيل</small><b>{selectedPatient.created || '—'}</b></div></div><label>ملاحظات طبية تجريبية<textarea value={detailDraft.notes} onChange={e=>setDetailDraft({...detailDraft,notes:e.target.value})} rows="4" placeholder="أدخل ملاحظات الملف هنا"/></label><label>الحساسية المعروفة<textarea value={detailDraft.allergies} onChange={e=>setDetailDraft({...detailDraft,allergies:e.target.value})} rows="2" placeholder="لا توجد بيانات مسجلة"/></label><label>جهة اتصال للطوارئ<input value={detailDraft.emergencyContact} onChange={e=>setDetailDraft({...detailDraft,emergencyContact:e.target.value})} placeholder="الاسم ورقم التواصل"/></label><p className="profile-warning">هذه مساحة تجريبية محلية وليست سجلاً طبياً معتمداً. لا تدخل بيانات مرضى حقيقية.</p><button className="primary submit" type="submit"><Save size={16}/> حفظ الملف</button></form></div>}
    {modal&&<div className="backdrop" onClick={e=>e.target===e.currentTarget&&setModal('')}><form className="modal" onSubmit={add}><div className="modal-head"><h2>{modal==='patient'?'إضافة مريض':modal==='appointment'?(editingAppointment?'تعديل الموعد':'حجز موعد'):'حركة مالية'}</h2><button type="button" onClick={()=>{setModal('');setEditingAppointment(null)}}><X/></button></div>
      {modal==='patient'&&<><label>الاسم الكامل<input name="name" required/></label><label>رقم الهاتف<input name="phone"/></label><label>العمر<input name="age" type="number" min="0" max="120"/></label></>}
      {modal==='appointment'&&<><label>المريض<select name="patientId" defaultValue={editingAppointment?.patientId ?? patients[0]?.id ?? ''} required>{patients.map(p=><option value={p.id} key={p.id}>{p.name}</option>)}</select></label><label>التاريخ<input name="date" type="date" defaultValue={editingAppointment?.date || today()} required/></label><label>الوقت<input name="time" type="time" defaultValue={editingAppointment?.time || ''} required/></label><label>الخدمة<input name="service" defaultValue={editingAppointment?.service || ''} required/></label></>}
      {modal==='transaction'&&<><label>النوع<select name="kind"><option value="income">إيراد</option><option value="expense">مصروف</option></select></label><label>التصنيف<input name="category" required/></label><label>المبلغ<input name="amount" type="number" min="1" required/></label><label>التاريخ<input name="date" type="date" defaultValue={today()} required/></label></>}
      <button className="primary submit">{modal==='appointment'&&editingAppointment?'حفظ التعديلات':'حفظ'}</button></form></div>}
    </main>
  </div>
}
function Stat({icon:Icon,label,value}){return <div className="stat"><span><Icon size={20}/></span><small>{label}</small><b>{value}</b></div>}
function Empty({children}){return <p className="empty">{children}</p>}
