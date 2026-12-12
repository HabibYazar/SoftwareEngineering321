import assert from 'node:assert/strict'
import test from 'node:test'
import { getCountries } from 'libphonenumber-js/max'
import { createHttpRegistrationService } from '../src/patients/httpRegistrationService.ts'
import { defaultPhoneCountry, editPhone, normalizePhone, phoneCountries, savedPhoneNotice, storedPhone, validatePhone } from '../src/patients/phoneNumbers.ts'
import { createHttpPatientProfileService } from '../src/patients/profile/httpProfileService.ts'
import { draftFromPatient, isProfileDirty, validateProfile } from '../src/patients/profile/model.ts'
import { emptyRegistration, validateRegistration } from '../src/patients/validation.ts'
import { syntheticTurkishNationalId } from './fixtures/turkishNationalId.mjs'

const patientId = '00000000-0000-4000-8000-000000000077'
const draft = {
  ...emptyRegistration,
  firstName: 'Synthetic', lastName: 'International', dateOfBirth: '2000-02-29', gender: 'Female',
  nationalId: syntheticTurkishNationalId('100000077'), address: 'Synthetic address', conditionLevel: 'ADVANCED',
  phone: '020 7946 0958', phoneCountry: 'GB',
  relativeFullName: 'Synthetic Relative', relativeRelationship: 'Sibling', relativePhone: '(416) 555-0123', relativePhoneCountry: 'CA',
}

test('the country selector source includes the full library list and Türkiye is the default', () => {
  assert.equal(defaultPhoneCountry, 'TR')
  assert.equal(emptyRegistration.phoneCountry, 'TR')
  assert.equal(emptyRegistration.relativePhoneCountry, 'TR')
  assert.deepEqual(phoneCountries.map(row => row.code).sort(), getCountries().sort())
  assert.deepEqual(phoneCountries.find(row => row.code === 'TR'), { code: 'TR', label: 'Türkiye', callingCode: '90' })
  assert.equal(phoneCountries.find(row => row.code === 'US').callingCode, '1')
  assert.equal(phoneCountries.find(row => row.code === 'CA').callingCode, '1')
})

test('country-specific rules accept international and national mobile and fixed-line formats', () => {
  for (const [value, country, expected] of [
    ['0500 000 00 00', 'TR', '+905000000000'],
    ['+90 (500) 000-00-00', 'TR', '+905000000000'],
    ['(0212) 555 00 00', 'TR', '+902125550000'],
    ['020 7946 0958', 'GB', '+442079460958'],
    ['0044 20 7946 0958', 'TR', '+442079460958'],
    ['(202) 555-0123', 'US', '+12025550123'],
    ['(416) 555-0123', 'CA', '+14165550123'],
    ['612345678', 'FR', '+33612345678'],
  ]) assert.equal(normalizePhone(value, country), expected, value)
  assert.equal(normalizePhone('020 7946 0958', 'US'), null)
  assert.equal(normalizePhone('(416) 555-0123', 'US'), null)
  assert.equal(normalizePhone('(202) 555-0123', 'CA'), null)
})

test('strict parsing rejects invalid codes, length, text, extensions and malformed punctuation without discarding input', () => {
  for (const raw of ['+999 202 555 0123', '+9050643426321', '905067000000', '+1 202 555',
    'Call +1 202 555 0123', '+1 202 555 0123 ext 9', '+1 (202 555-0123', '+1 202--555-0123',
    '+44 020 7946 0958', '+' + '9'.repeat(33), '+90', '0500' + '0'.repeat(9)]) {
    assert.equal(normalizePhone(raw), null, raw)
    assert.ok(validatePhone(raw).error, raw)
    assert.equal(editPhone('', raw, raw.length, 'TR', 'insertFromPaste').value, raw)
  }
})

test('international paste switches to the identified country, handles shared codes and preserves incomplete inputs', () => {
  const paste = (raw, country = 'TR') => editPhone('', raw, raw.length, country, 'insertFromPaste')
  assert.deepEqual(paste('+1 416 555 0123'), { value: '(416) 555-0123', country: 'CA', caret: 14 })
  assert.deepEqual(paste('+1 202 555 0123', 'CA'), { value: '(202) 555-0123', country: 'US', caret: 14 })
  assert.equal(paste('0044 20 7946 0958').country, 'GB')
  assert.equal(paste('+1 800 555 0123', 'CA').country, 'CA')
  assert.equal(paste('+1 800 555 0123').country, '')
  assert.equal(paste('+1 800 555 0123', 'CA').value, '+1 800 555 0123')
  assert.equal(normalizePhone('+1 800 555 0123', ''), '+18005550123')
  assert.deepEqual(paste('+44'), { value: '+44', country: 'TR', caret: 3 })
})

test('loaded records use individual countries and preserve original API-compatible phones on unrelated edits', () => {
  const { payload } = validateRegistration(draft, true)
  const record = { ...payload, id: patientId, phone: '+44 20 7946 0958',
    relativeInformation: { ...payload.relativeInformation, phone: '0532 123 45 67' } }
  const loaded = draftFromPatient(record)
  assert.deepEqual(storedPhone(record.phone), { value: '020 7946 0958', country: 'GB' })
  assert.equal(loaded.phoneCountry, 'GB')
  assert.equal(loaded.relativePhoneCountry, 'TR')
  assert.equal(loaded.relativePhone, '0532 123 45 67')
  assert.equal(isProfileDirty(record, loaded, true), false)
  const moved = validateProfile({ ...loaded, address: 'Updated synthetic address' }, true, record)
  assert.equal(moved.payload.phone, record.phone)
  assert.deepEqual(moved.payload.relativeInformation, record.relativeInformation)
  assert.equal(isProfileDirty(record, { ...loaded, phoneCountry: 'US' }, true), true)
  const edited = validateProfile({ ...loaded, phone: '202 555 0123', phoneCountry: 'US' }, true, record)
  assert.equal(edited.payload.phone, '+12025550123')
})

test('legacy values are preserved when API-compatible and require explicit correction otherwise', () => {
  const { payload } = validateRegistration(draft, true)
  const record = { ...payload, id: patientId, phone: '+44 7700 900000',
    relativeInformation: { ...payload.relativeInformation, phone: 'legacy-number' } }
  const loaded = draftFromPatient(record)
  assert.match(savedPhoneNotice(loaded.phone, loaded.phoneCountry, record.phone), /kept unless you edit/)
  assert.match(validateProfile(loaded, true, record).errors.relativePhone, /Correct this saved phone number/)
  assert.equal(validateProfile({ ...loaded, relativePhone: '+90 532 123 45 67', relativePhoneCountry: 'TR' }, true, record).payload.phone, record.phone)
})

test('registration POST and profile PUT keep their DTOs and serialize each edited phone in E.164', async () => {
  const attempts = []
  const request = async (path, init) => {
    const body = JSON.parse(init.body)
    attempts.push({ path, method: init.method, body })
    return Response.json({ ...body, id: patientId, nationalId: draft.nationalId }, { status: init.method === 'POST' ? 201 : 200 })
  }
  const payload = validateRegistration(draft, true).payload
  const record = await createHttpRegistrationService(request).register(payload, 'synthetic-test-token')
  const changed = { ...draftFromPatient(record), phone: '202 555 0123', phoneCountry: 'US',
    relativePhone: '020 7946 0958', relativePhoneCountry: 'GB' }
  const invalid = validateProfile({ ...changed, relativePhone: 'Call 020 7946 0958' }, true, record)
  assert.ok(invalid.errors.relativePhone)
  await createHttpPatientProfileService(request).update(patientId, validateProfile(changed, true, record).payload, 'synthetic-test-token')

  const [post, put] = attempts
  assert.deepEqual([post.method, post.path, put.method, put.path], ['POST', '/api/v1/patients', 'PUT', '/api/v1/patients/' + patientId])
  assert.equal(post.body.phone, '+442079460958')
  assert.equal(post.body.relativeInformation.phone, '+14165550123')
  assert.equal(put.body.phone, '+12025550123')
  assert.deepEqual(put.body.relativeInformation, { fullName: 'Synthetic Relative', relationship: 'Sibling', phone: '+442079460958' })
  assert.equal(put.body.dateOfBirth, post.body.dateOfBirth)
  assert.equal(put.body.address, post.body.address)
  assert.equal(put.body.conditionLevel, post.body.conditionLevel)
  assert.equal(post.body.nationalId, draft.nationalId)
  for (const { body } of attempts) {
    assert.equal(Object.hasOwn(body, 'phoneCountry'), false)
    assert.equal(Object.hasOwn(body, 'relativePhoneCountry'), false)
  }
  assert.equal(Object.hasOwn(put.body, 'nationalId'), false)
})
