import assert from 'node:assert/strict'
import test from 'node:test'
import { bookingRows, canSeeBookings, comparedDoctors, departmentNames, nextSevenDays } from '../src/analytics/bookings.ts'
import { defaultRoleGrants } from './fixtures/defaultRoleGrants.mjs'

const doctor = (id, displayName, department, dailyAppointments) => ({ id, displayName, department, dailyAppointments })
const doctors = [doctor('1', 'Çınar', 'Cardiology', [1, 0, 2]), doctor('2', 'Ada', null, [0, 0, 0]), doctor('3', 'Zeki', 'Cardiology', [4, 1, 0])]

test('the booking range is today and the next six days, also over a year change', () => {
  assert.deepEqual(nextSevenDays('2026-12-28'), { from: '2026-12-28', to: '2027-01-03' })
})

test('booking rows add up the reported days and follow both filters', () => {
  assert.deepEqual(bookingRows(doctors, { department: '', doctor: '' }).map(row => [row.doctor.id, row.total]), [['3', 5], ['1', 3], ['2', 0]])
  assert.deepEqual(bookingRows(doctors, { department: 'Cardiology', doctor: '1' }).map(row => row.doctor.id), ['1'])
  assert.deepEqual(bookingRows(doctors, { department: 'No department', doctor: '' }).map(row => row.doctor.id), ['2'])
  assert.deepEqual(departmentNames(doctors), ['Cardiology', 'No department'])
})

test('a comparison holds at most five doctors and never invents a missing one', () => {
  const many = Array.from({ length: 7 }, (_, index) => doctor(String(index), 'D' + index, null, []))
  assert.deepEqual(comparedDoctors(many, ['6', '0', '1', '2', '3', '4']).map(item => item.id), ['6', '0', '1', '2', '3'])
  assert.deepEqual(comparedDoctors(doctors, ['3', 'gone']).map(item => item.id), ['3'])
})

test('the booking views appear only for roles that may read the doctor activity', () => {
  const shown = Object.entries(defaultRoleGrants).filter(([role, granted]) => canSeeBookings(role, granted)).map(([role]) => role)
  assert.deepEqual(shown, ['Administrator', 'Receptionist'])
})
