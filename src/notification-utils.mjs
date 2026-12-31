export function getUpcomingAppointmentReminders(appointments, now = Date.now(), windowMs = 30 * 60 * 1000) {
  if (!Array.isArray(appointments) || !Number.isFinite(now) || !Number.isFinite(windowMs) || windowMs < 0) return []
  return appointments.flatMap(appointment => {
    if (!appointment || appointment.id == null || typeof appointment.date !== 'string' || typeof appointment.time !== 'string') return []
    if (['ملغي', 'مكتمل'].includes(appointment.status)) return []

    // Accept only real calendar dates and 24-hour HH:mm times. JavaScript Date
    // otherwise normalizes invalid values such as 25:90 into another date.
    if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(appointment.date)) return []
    if (!/^\\d{2}:\\d{2}$/.test(appointment.time)) return []
    const [year, month, day] = appointment.date.split('-').map(Number)
    const [hour, minute] = appointment.time.split(':').map(Number)
    const calendarDate = new Date(year, month - 1, day)
    if (calendarDate.getFullYear() !== year || calendarDate.getMonth() !== month - 1 || calendarDate.getDate() !== day) return []
    if (hour > 23 || minute > 59) return []

    const scheduledAt = new Date(year, month - 1, day, hour, minute, 0, 0).getTime()
    if (!Number.isFinite(scheduledAt)) return []
    const remainingMs = scheduledAt - now
    if (remainingMs < 0 || remainingMs > windowMs) return []
    return [{ appointment, scheduledAt, remainingMs }]
  })
}
