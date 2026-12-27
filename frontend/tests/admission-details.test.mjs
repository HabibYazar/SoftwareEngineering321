import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import react from '@vitejs/plugin-react'
import { createServer } from 'vite'
import { createDemoAdmissions } from '../src/admissions/demoAdmissions.ts'
import { createHttpAdmissionsService } from '../src/admissions/httpAdmissionsService.ts'
import { tr } from '../src/i18n/tr.ts'

// US-23 (#361): admission reason, responsible physician and discharge summary.
const vite = await createServer({
  configFile: false, envFile: false, envPrefix: [], plugins: [react()],
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
})
after(() => vite.close())

const signal = new AbortController().signal
const id = n => '6f1c2b9e-3d4a-4f5b-8c6d-' + String(n).padStart(12, '0')
const clock = '2026-12-24T08:00:00Z'
const physicianId = id(20)
const admission = { id: id(10), patientId: id(11), patientName: 'Sentetik Hasta', wardId: id(12), wardName: 'Sentetik Servis',
  bedId: id(13), bedLabel: 'A1', admittedAt: clock, admittedBy: 'Sentetik Hemşire', reason: 'Sentetik neden',
  responsiblePhysicianId: physicianId, responsiblePhysicianName: 'Dr. Sentetik' }

function http(handler) {
  const calls = []
  const request = async (path, init = {}) => {
    calls.push([path, init.method ?? 'GET', init.body ? JSON.parse(init.body) : undefined])
    return handler(path, init)
  }
  return { calls, service: createHttpAdmissionsService(request, request, { list: async () => [] }) }
}

test('admission details travel with the admission, the change and the discharge', async () => {
  const { calls, service } = http((path, init) => {
    if (path.endsWith('/physicians')) return Response.json([{ id: physicianId, displayName: 'Dr. Sentetik', role: 'PHYSICIAN' }])
    if (path.endsWith('/discharge')) return Response.json({ ...admission, dischargedAt: clock, dischargeSummary: 'Sentetik özet' })
    if (init.method === 'PUT') return Response.json({ ...admission, reason: 'Düzeltilmiş' })
    return Response.json(admission, { status: 201 })
  })
  assert.deepEqual(await service.physicians(signal), [{ id: physicianId, name: 'Dr. Sentetik', role: 'PHYSICIAN' }])
  const admitted = await service.admit(admission.patientId, admission.bedId, signal, { reason: 'Sentetik neden', responsiblePhysicianId: physicianId })
  assert.equal(admitted.responsiblePhysicianName, 'Dr. Sentetik')
  assert.equal((await service.updateDetails(admission.id, { reason: 'Düzeltilmiş', responsiblePhysicianId: physicianId }, signal)).reason, 'Düzeltilmiş')
  assert.equal((await service.discharge(admission.id, signal, 'Sentetik özet')).dischargeSummary, 'Sentetik özet')
  assert.deepEqual(calls, [
    ['/api/v1/admissions/physicians', 'GET', undefined],
    ['/api/v1/admissions', 'POST', { patientId: admission.patientId, bedId: admission.bedId, reason: 'Sentetik neden', responsiblePhysicianId: physicianId }],
    ['/api/v1/admissions/' + admission.id, 'PUT', { reason: 'Düzeltilmiş', responsiblePhysicianId: physicianId }],
    ['/api/v1/admissions/' + admission.id + '/discharge', 'POST', { dischargeSummary: 'Sentetik özet' }],
  ])
})

test('malformed admission details are rejected', async () => {
  const noName = http(() => Response.json([{ ...admission, responsiblePhysicianName: undefined }]))
  await assert.rejects(noName.service.list(signal))
  const openSummary = http(() => Response.json([{ ...admission, dischargeSummary: 'erken' }]))
  await assert.rejects(openSummary.service.list(signal))
  const otherPhysician = http(() => Response.json({ ...admission, responsiblePhysicianId: id(21) }))
  await assert.rejects(otherPhysician.service.updateDetails(admission.id, { reason: 'x', responsiblePhysicianId: physicianId }, signal))
})

test('the demo keeps reason and summary from the Receptionist and checks the details', async () => {
  let role = 'Nurse'
  const patients = [{ id: 'demo-patient-1', name: 'Demo Hasta', nationalId: '10000000146' }, { id: 'demo-patient-2', name: 'Demo İkinci', nationalId: '10000000078' }]
  const { service } = createDemoAdmissions(() => role, () => new Date(clock), () => patients, 'demo-patient-1')
  const [doctor] = await service.physicians(signal)
  await assert.rejects(service.admit('demo-patient-2', 'n2', signal, { reason: ' ', responsiblePhysicianId: doctor.id }), /reason/)
  const row = await service.admit('demo-patient-2', 'n2', signal, { reason: 'Gözlem', responsiblePhysicianId: doctor.id })
  assert.equal(row.reason, 'Gözlem')
  assert.equal(row.responsiblePhysicianName, doctor.name)
  await assert.rejects(service.discharge(row.id, signal, ' '), /summary/)
  role = 'Receptionist'
  const listed = (await service.list(signal)).find(item => item.id === row.id)
  assert.equal(listed.reason, undefined)
  assert.equal(listed.responsiblePhysicianName, doctor.name)
  await assert.rejects(service.physicians(signal), { code: '403' })
})

test('the forms ask for the details only when the service supports them', async () => {
  const { AdmissionsPage } = await vite.ssrLoadModule('/src/admissions/AdmissionsPage.tsx')
  const base = { list: async () => [], patients: async () => [], availableBeds: async () => [], admit: async () => admission, discharge: async () => admission }
  const render = service => renderToStaticMarkup(createElement(AdmissionsPage, { service, demo: false, canManage: true }))
  const detailed = render({ ...base, physicians: async () => [], updateDetails: async () => admission })
  assert.match(detailed, /3\. Admission details/)
  assert.match(detailed, /Responsible physician/)
  assert.match(detailed, /Reason for admission/)
  assert.doesNotMatch(render(base), /Reason for admission/)
  for (const text of ['3. Admission details', 'Responsible physician', 'Reason for admission', 'Discharge summary',
    'Enter the discharge summary.', 'Edit details', 'Select the responsible physician.']) assert.ok(tr[text], text)
})
