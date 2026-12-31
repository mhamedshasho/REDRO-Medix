export function getUpcomingAppointmentReminders(appointments, now = Date.now(), windowMs = 30 * 60 * 1000) {
  if (!Array.isArray(appointments) || !Number.isFinite(now) || !Number.isFinite(windowMs) || windowMs < 0) return []
  return appointments.flatMap(appointment => {
    if (!appointment || appointment.id == null || !appointment.date || !appointment.time) return []
    if (['ملغي', 'مكتمل'].includes(appointment.status)) return []
    const time = String(appointment.time).slice(0, 5)
    if (!/^\d{2}:\d{2}$/.test(time)) return []
    const scheduledAt = new Date(`${appointment.date}T${time}:00`).getTime()
    if (!Number.isFinite(scheduledAt)) return []
    const remainingMs = scheduledAt - now
    if (remainingMs < 0 || remainingMs > windowMs) return []
    return [{ appointment, scheduledAt, remainingMs }]
  })
}
