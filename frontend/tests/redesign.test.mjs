import test from 'node:test'
import assert from 'node:assert/strict'
import { auditCsv } from '../src/admin/audit/csv.ts'
import { matchesName } from '../src/staff/filtering.ts'
import { patientPrefixSearch, validatePatientQuery } from '../src/patients/search/model.ts'
import { canAccessRoute, resolvePath, listWorkflowRoutes } from '../src/auth/routing.ts'
import { hospitalLocalTime } from '../src/admin/shifts/model.ts'

test('directory and staff use word starts, Turkish characters and distinct tokens', () => {
  for (const term of ['a', 'as', 'y', ' Y  AS ', 'i', 'İP', 'ipek y']) assert.equal(matchesName('Asu İpek Yazar', term), true)
  for (const term of ['su', 'yar', 'as as', 'pek']) assert.equal(matchesName('Asu İpek Yazar', term), false)
})

test('patient pickers can anchor on the longest word and retain exact ID', () => {
  const search = patientPrefixSearch(' e  yıl ')
  assert.equal(search.anchor, 'yıl')
  assert.equal(search.matches({ firstName: 'Öykü Ece', lastName: 'Yıldız' }), true)
  assert.equal(search.matches({ firstName: 'Öykü Ece', lastName: 'Ayıldız' }), false)
  assert.deepEqual(validatePatientQuery('nationalId','01234567890').query, { mode:'nationalId',value:'01234567890' })
})

test('CSV protects formula prefixes and preserves quotes, line breaks and Turkish text', () => {
  assert.equal(auditCsv([['İşlem', 'A"B\nC'], [' =D', '@name']]), '\uFEFF"İşlem","A""B\nC"\r\n"\' =D","\'@name"')
  for (const s of ['+1','-2','\ttext','\rtext','\u200b=1']) assert.equal(auditCsv([[s]])[2], "'")
})

test('directory grant permits only a directory view, and revoke blocks history', () => {
  const role = 'PatientCareAssistant'
  assert.deepEqual(listWorkflowRoutes(role,true).map(r => r.path), ['/doctors'])
  assert.equal(canAccessRoute('/admin/staff',role,true),false)
  assert.equal(resolvePath('/doctors',role,false),'/home/PatientCareAssistant')
  assert.equal(canAccessRoute('/doctors',null,true),false)
})

test('hospital midnight starts at 21:00 UTC even outside browser time zone', () => {
  assert.equal(hospitalLocalTime('2026-12-20T20:59:59Z'),'2026-12-20T23:59')
  assert.equal(hospitalLocalTime('2026-12-20T21:00:00Z'),'2026-12-21T00:00')
})
