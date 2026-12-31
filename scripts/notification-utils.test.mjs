import test from 'node:test'
import assert from 'node:assert/strict'
import { getUpcomingAppointmentReminders } from '../src/notification-utils.mjs'

const now = new Date(2026, 11, 31, 9, 30, 0).getTime()
const appointment = (overrides = {}) => ({
  id: 17,
  date: '2026-12-31',
  time: '09:45',
  status: 'مؤكد',
  ...overrides
})

test('includes an appointment within the 30-minute reminder window', () => {
  const result = getUpcomingAppointmentReminders([appointment()], now)
  assert.equal(result.length, 1)
  assert.equal(result[0].remainingMs, 15 * 60 * 1000)
})

test('excludes appointments more than 30 minutes away', () => {
  assert.equal(getUpcomingAppointmentReminders([appointment({ time: '10:15' })], now).length, 0)
})

test('excludes appointments that have already started', () => {
  assert.equal(getUpcomingAppointmentReminders([appointment({ time: '09:29' })], now).length, 0)
})

test('excludes cancelled and completed appointments', () => {
  const result = getUpcomingAppointmentReminders([
    appointment({ id: 1, status: 'ملغي' }),
    appointment({ id: 2, status: 'مكتمل' })
  ], now)
  assert.equal(result.length, 0)
})

test('ignores malformed appointments and invalid times', () => {
  const result = getUpcomingAppointmentReminders([
    null,
    appointment({ id: null }),
    appointment({ time: '9:45' }),
    appointment({ date: 'not-a-date' })
  ], now)
  assert.equal(result.length, 0)
})

test('returns no reminders for a missing collection', () => {
  assert.deepEqual(getUpcomingAppointmentReminders(null, now), [])
})
