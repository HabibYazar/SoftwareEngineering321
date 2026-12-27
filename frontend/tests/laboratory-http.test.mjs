import assert from 'node:assert/strict'
import test from 'node:test'
import { setLanguage } from '../src/i18n/language.ts'
import { createHttpLaboratoryService } from '../src/laboratory/httpLaboratoryService.ts'

// #153: the laboratory service maps the real backend contract onto the existing laboratory screens.
const signal = new AbortController().signal
const uuid = number => '00000000-0000-4000-8000-' + String(number).padStart(12, '0')
const [orderId, encounterId, patientId, doneId] = [uuid(1), uuid(2), uuid(3), uuid(4)]
const hgb = { code: 'HGB', name: 'Hemoglobin', nameTr: 'Hemoglobin TR', unit: 'g/dL', referenceLow: 12.0, referenceHigh: 17.5 }
const pending = { id: orderId, encounterId, testCode: 'HGB', status: 'REQUESTED', patientId, patientName: 'Synthetic Patient',
  test: hgb, requestedAt: '2026-12-20T08:00:00Z', requestedBy: 'Dr. Synthetic' }
const result = { id: doneId, resultValue: '11.2', unit: 'g/dL', note: 'Synthetic', recordedAt: '2026-12-20T09:00:00Z', flag: 'LOW',
  referenceLow: 12.0, referenceHigh: 17.5, referenceRange: '12.0–17.5 g/dL', outOfRange: true }
const completed = { ...pending, id: doneId, status: 'COMPLETED', result }

function transport(calls, respond) {
  return async (path, init = {}) => {
    calls.push([path, init.method ?? 'GET', init.body ? JSON.parse(init.body) : undefined])
    return respond(path, init)
  }
}

test('worklist, catalog and examination orders map the server contract', async () => {
  const calls = []
  const request = transport(calls, path => Response.json(path.endsWith('/lab-tests') ? [hgb]
    : path.endsWith('/pending') ? [pending] : [pending, completed]))
  const service = createHttpLaboratoryService({ catalog: request, worklist: request, enter: request, view: request, order: request })
  setLanguage('en')
  assert.deepEqual(await service.catalog(signal), [{ code: 'HGB', name: 'Hemoglobin', unit: 'g/dL', min: 12, max: 17.5 }])
  setLanguage('tr')
  assert.equal((await service.catalog(signal))[0].name, 'Hemoglobin TR')
  setLanguage('en')
  const [row] = await service.worklist(signal)
  assert.equal(row.status, 'REQUESTED')
  assert.equal(row.patientName, 'Synthetic Patient')
  assert.equal(row.test.code, 'HGB')
  const orders = await service.byEncounter(encounterId, patientId, signal)
  assert.deepEqual(orders[1], { id: doneId, encounterId, patientId, patientName: 'Synthetic Patient', requestedAt: pending.requestedAt,
    test: { code: 'HGB', name: 'Hemoglobin', unit: 'g/dL', min: 12, max: 17.5 }, status: 'COMPLETED', value: 11.2, note: 'Synthetic',
    flag: 'LOW', resultAt: result.recordedAt })
  assert.deepEqual(calls.map(call => call[0]), ['/api/v1/lab-tests', '/api/v1/lab-tests', '/api/v1/lab-orders/pending',
    '/api/v1/lab-orders?encounterId=' + encounterId])
})

test('entering a result sends only value and note and the server decides the flag', async () => {
  const calls = []
  const request = transport(calls, path => path.endsWith('/results') ? Response.json({ ...result, id: orderId }, { status: 201 })
    : Response.json(pending, { status: 201 }))
  const service = createHttpLaboratoryService({ catalog: request, worklist: request, enter: request, view: request, order: request })
  await service.request(encounterId, patientId, 'HGB')
  await service.result(orderId, 11.2, '  Synthetic  ')
  await service.result(orderId, 0, '')
  assert.deepEqual(calls, [
    ['/api/v1/lab-orders', 'POST', { encounterId, testCode: 'HGB' }],
    ['/api/v1/lab-orders/' + orderId + '/results', 'POST', { resultValue: '11.2', note: 'Synthetic' }],
    ['/api/v1/lab-orders/' + orderId + '/results', 'POST', { resultValue: '0' }],
  ])
  for (const bad of [-1, 1.00001, Number.NaN]) await assert.rejects(service.result(orderId, bad, ''), /nonnegative/)
  await assert.rejects(service.result('demo-order', 1, ''), /server record/)
  await assert.rejects(service.request('demo-encounter', patientId, 'HGB'), /server record/)
  assert.equal(calls.length, 3)
})

test('conflicts, denials and malformed responses are surfaced', async () => {
  const problem = (status, code) => async () => Response.json({ status, code, detail: 'private' }, { status })
  const conflict = createHttpLaboratoryService({ catalog: problem(403, 'ACCESS_DENIED'), worklist: problem(403, 'ACCESS_DENIED'),
    enter: problem(409, 'LAB_REQUEST_STATE_CONFLICT'), view: problem(404, 'ENCOUNTER_NOT_FOUND'), order: problem(409, 'CONFLICT') })
  await assert.rejects(conflict.result(orderId, 12, ''), { code: 'LAB_REQUEST_STATE_CONFLICT' })
  await assert.rejects(conflict.worklist(signal), { code: 'ACCESS_DENIED' })
  await assert.rejects(conflict.request(encounterId, patientId, 'HGB'), { code: 'CONFLICT' })

  const malformed = async () => Response.json([{ ...completed, result: { ...result, flag: 'CRITICAL' } }])
  const other = async () => Response.json([{ ...pending, patientId: uuid(9) }])
  const broken = createHttpLaboratoryService({ catalog: malformed, worklist: malformed, enter: malformed, view: other, order: malformed })
  await assert.rejects(broken.worklist(signal), { code: 'response' })
  await assert.rejects(broken.byEncounter(encounterId, patientId, signal), { code: 'response' })
})
