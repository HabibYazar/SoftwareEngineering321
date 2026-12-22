import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHttpAdmissionsService } from '../src/admissions/httpAdmissionsService.ts'
import { createHttpAdminServices } from '../src/admin/httpAdminService.ts'
import { createMockStaffManagementService } from '../src/admin/staff/mockStaffManagementService.ts'
import { createHttpShiftService } from '../src/admin/shifts/httpShiftService.ts'
import { validateShift } from '../src/admin/shifts/model.ts'
import { createAuthorizedRequest } from '../src/auth/authorizedRequest.ts'
import { createHttpAuthService, verifyRestoredHttpSession } from '../src/auth/httpAuthService.ts'
import { createMockAuthService, demoOriginalUsername, isStoredDemoSession } from '../src/auth/mockAuthService.ts'
import { canAccessRoute } from '../src/auth/routing.ts'
import { createAuthSession } from '../src/auth/session.ts'
import { normalizeUsername, validUsername } from '../src/auth/username.ts'
import { createHttpEncounterService } from '../src/examinations/httpEncounterService.ts'
import { workflowFieldMessage } from '../src/sprintWorkflows/http.ts'
import { createHttpWardInventory, createHttpWardService } from '../src/wards/httpWardService.ts'

const signal = new AbortController().signal
const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
const clock = '2026-12-19T09:00:00Z'
const expiry = () => new Date(Date.now() + 60_000).toISOString()
const problem = (status, code, errors) => Response.json({ status, code, errors }, { status })

function signedIn(role) {
  const session = createAuthSession()
  session.update({ role, tokenType: 'Bearer', accessToken: 'synthetic-contract-token', expiresAt: expiry(), username: 'admin.test' })
  return session
}

function storage() {
  const values = new Map()
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key) }
}

const staff = { id: id(1), staffMemberId: id(2), username: 'clinic.test', firstName: 'Synthetic', lastName: 'Staff',
  title: null, displayName: 'Synthetic Staff', role: 'Doctor', status: 'ACTIVE', departmentId: null, version: 3 }

test('HTTP authentication restores a Doctor session and the real matrix separates Doctor and Physician grants', async t => {
  const doctorGrants = ['PATIENT_VIEW', 'APPOINTMENT_VIEW_OWN', 'ENCOUNTER_MANAGE', 'CLINICAL_RECORD_VIEW']
  const current = () => Response.json({ username: 'clinic.test', role: 'Doctor', expiresAt: expiry(), permissions: doctorGrants })
  const { permissions, ...login } = await createHttpAuthService(async path => {
    if (path === '/api/v1/auth/session') return current()
    assert.equal(path, '/api/v1/auth/login')
    return Response.json({ role: 'Doctor', tokenType: 'Bearer', accessToken: 'doctor-contract-token', expiresAt: expiry() })
  }).login({ username: 'clinic.test', password: 'synthetic only' })
  assert.deepEqual(permissions, doctorGrants)
  const store = storage()
  createAuthSession(store).update({ ...login, username: 'clinic.test' })
  const restored = createAuthSession(store)
  await verifyRestoredHttpSession(restored, async (path, options) => {
    assert.equal(path, '/api/v1/auth/session')
    assert.equal(options.headers.Authorization, 'Bearer doctor-contract-token')
    return current()
  })
  assert.equal(restored.getSnapshot().session.role, 'Doctor')
  assert.deepEqual(restored.getSnapshot().permissions, doctorGrants)
  assert.equal(canAccessRoute('/schedule/today', 'Doctor'), true)
  assert.equal(canAccessRoute('/admin/staff', 'Doctor'), false)
  const calls = []
  t.mock.method(globalThis, 'fetch', async (path, init) => {
    calls.push([path, init.method ?? 'GET', init.body && JSON.parse(init.body)])
    if (path === '/api/v1/role-permissions') return Response.json({ permissions: [], roles: [
      { role: 'Physician', permissions: ['PATIENT_VIEW'] }, { role: 'Doctor', permissions: ['WARD_OCCUPANCY_VIEW'] },
    ] })
    if (path.endsWith('/department')) return Response.json({ ...staff, departmentId: id(6) })
    if (path.startsWith('/api/v1/role-permissions/')) return new Response(null, { status: 204 })
    return Response.json(staff)
  })
  const { apiStaff } = createHttpAdminServices(signedIn('Administrator'))
  assert.deepEqual((await apiStaff.matrix(signal)).roles.map(row => row.role), ['Physician', 'Doctor'])
  await apiStaff.setRolePermission('Doctor', 'PATIENT_VIEW', true, signal)
  await apiStaff.setRolePermission('Physician', 'PATIENT_VIEW', false, signal)
  assert.equal((await apiStaff.create({ username: 'clinic.test', firstName: 'Synthetic', lastName: 'Staff',
    title: '', role: 'Doctor', password: 'synthetic only' }, signal)).role, 'Doctor')
  assert.equal((await apiStaff.assignDepartment(staff.id, id(6), signal)).departmentId, id(6))
  assert.deepEqual(calls.slice(1, 3).map(row => row.slice(0, 2)), [
    ['/api/v1/role-permissions/Doctor/PATIENT_VIEW', 'PUT'], ['/api/v1/role-permissions/Physician/PATIENT_VIEW', 'DELETE'],
  ])
})

test('staff rename sends the verified username field and maps a concurrent duplicate without exposing server detail', async t => {
  let duplicate = false
  t.mock.method(globalThis, 'fetch', async (path, init) => {
    assert.equal(path, '/api/v1/staff-accounts/' + staff.id)
    const input = JSON.parse(init.body)
    assert.equal(input.username, 'it.yeni')
    assert.equal(input.role, 'Administrator')
    assert.equal(input.version, 3)
    return duplicate ? problem(400, 'VALIDATION_FAILED', [{ field: 'username', code: 'Unique', message: 'Do not expose' }])
      : Response.json({ ...staff, username: 'it.yeni', role: 'Administrator' })
  })
  const { apiStaff } = createHttpAdminServices(signedIn('Administrator'))
  const input = { firstName: 'Synthetic', lastName: 'Admin', title: '', username: normalizeUsername(' IT.YENİ '),
    version: 3, role: 'Administrator' }
  assert.equal((await apiStaff.update(staff.id, input, signal)).username, 'it.yeni')
  assert.equal(validUsername.test(normalizeUsername('a.ı-0_')), true)
  assert.equal(validUsername.test(normalizeUsername('bad space')), false)
  duplicate = true
  await assert.rejects(apiStaff.update(staff.id, input, signal), error =>
    workflowFieldMessage(error, 'username') === 'That username is already in use.')
})

test('self rename preserves the same active HTTP session and blocks stale session metadata updates', () => {
  const store = storage()
  const session = createAuthSession(store)
  const login = { role: 'Administrator', tokenType: 'Bearer', accessToken: 'admin-contract-token', expiresAt: expiry(), username: 'admin.test' }
  session.update(login)
  const active = session.getSnapshot().session
  assert.equal(session.renameUsername(active, 'admin.test', 'admin.changed'), true)
  assert.equal(session.getSnapshot().session, active)
  const restored = createAuthSession(store).getSnapshot().session
  assert.equal(restored.username, 'admin.changed')
  assert.equal(restored.accessToken, 'admin-contract-token')
  assert.equal(restored.role, 'Administrator')
  session.update({ ...restored, accessToken: 'new-session' })
  assert.equal(session.renameUsername(active, 'admin.changed', 'bad.stale'), false)
})

test('explicit demo rename changes subsequent login and keeps administrator protections', async () => {
  const auth = createMockAuthService(0)
  const session = createAuthSession(storage(), true, isStoredDemoSession, demoOriginalUsername)
  const credential = { username: 'admin.demo', password: 'DemoOnly!321' }
  session.update({ ...await auth.login(credential), username: credential.username })
  const staffService = createMockStaffManagementService(() => session.getSnapshot().session?.username ?? null)
  const account = (await staffService.list(signal)).staff.find(row => row.username === credential.username)
  await staffService.save({ ...account, username: ' Admin.Renamed ' }, account.id)
  assert.equal(session.renameUsername(session.getSnapshot().session, credential.username, 'admin.renamed'), true)
  await assert.rejects(auth.login(credential), { code: 'invalid' })
  assert.equal((await auth.login({ ...credential, username: 'admin.renamed' })).role, 'Administrator')
  await assert.rejects(staffService.setActive(account.id, false), /signed-in/)
  await assert.rejects(staffService.save({ ...account, username: 'admin.renamed', role: 'Nurse' }, account.id), /signed-in/)
  await staffService.save(account, account.id)
})

const admission = { id: id(10), patientId: id(11), patientName: 'Synthetic Patient', wardId: id(12),
  wardName: 'Synthetic Ward', bedId: id(13), bedLabel: 'A1', admittedAt: clock, admittedBy: 'Synthetic Nurse' }
const bed = (n, status) => ({ id: id(n), label: 'A' + n, occupied: status === 'OCCUPIED', status, version: 2, statusChangedAt: clock,
  ...(status === 'OUT_OF_SERVICE' ? { statusReason: 'Synthetic maintenance' } : {}) })
const ward = { id: id(12), name: 'Synthetic Ward', active: true, total: 4,
  statusCounts: { AVAILABLE: 1, OCCUPIED: 1, CLEANING: 1, OUT_OF_SERVICE: 1 },
  beds: [bed(13, 'AVAILABLE'), bed(14, 'CLEANING'), bed(15, 'OCCUPIED'), bed(16, 'OUT_OF_SERVICE')] }

test('Nurse uses scoped admission lookup, only real AVAILABLE beds and the admit/discharge contracts', async () => {
  const calls = []
  const request = async (path, init) => {
    calls.push([path, init.method ?? 'GET', init.body && JSON.parse(init.body)])
    if (path.endsWith('/wards')) return Response.json([ward])
    if (path.includes('/patient-lookup?')) return Response.json([{ id: admission.patientId, fullName: admission.patientName, dateOfBirth: '2001-01-01' }])
    if (path.endsWith('/discharge')) return Response.json({ ...admission, dischargedAt: clock })
    return init.method ? Response.json(admission, { status: 201 }) : Response.json([admission])
  }
  const nurse = signedIn('Nurse')
  const create = session => createHttpAdmissionsService(createAuthorizedRequest(session, 'viewAdmissions', request),
    createAuthorizedRequest(session, 'manageAdmissions', request), createHttpWardService(createAuthorizedRequest(session, 'viewWardDemo', request)))
  const service = create(nurse)
  assert.equal((await service.list(signal))[0].id, admission.id)
  assert.deepEqual(await service.patients({ mode: 'name', value: 'Synthetic Patient' }, signal),
    [{ id: admission.patientId, name: 'Synthetic Patient', details: '2001-01-01' }])
  assert.deepEqual((await service.availableBeds(signal)).map(bed => bed.id), [id(13)])
  assert.equal((await service.admit(admission.patientId, id(13), signal)).id, admission.id)
  assert.equal((await service.discharge(admission.id, signal)).dischargedAt, clock)
  assert.deepEqual(calls.slice(1), [
    ['/api/v1/admissions/patient-lookup?query=Synthetic+Patient', 'GET', undefined],
    ['/api/v1/wards', 'GET', undefined],
    ['/api/v1/admissions', 'POST', { patientId: admission.patientId, bedId: id(13) }],
    ['/api/v1/admissions/' + admission.id + '/discharge', 'POST', undefined],
  ])
  const receptionist = create(signedIn('Receptionist'))
  await receptionist.list(signal)
  const authorizedCalls = calls.length
  await assert.rejects(receptionist.admit(admission.patientId, id(13), signal), { code: '403' })
  assert.equal(calls.length, authorizedCalls)
})

test('ward inventory preserves row versions, requires a real case-specific cleaning role, and maps BED_HAS_HISTORY', async () => {
  const calls = []
  const request = async (path, init) => {
    const input = init.body && JSON.parse(init.body)
    calls.push([path, init.method ?? 'GET', input])
    if (path.endsWith('includeClosed=true')) return Response.json([ward])
    if (path.endsWith('/cleaning')) return Response.json([{ bedId: id(14), label: 'A14', wardId: ward.id,
      wardName: ward.name, waitingSince: clock }])
    if (init.method === 'DELETE') return problem(409, 'BED_HAS_HISTORY')
    if (path.includes('/wards/')) return Response.json({ id: ward.id, name: input.name, active: input.active })
    return Response.json({ ...bed(path.endsWith('/status') ? 14 : 13, input.status ?? 'AVAILABLE'), wardId: ward.id })
  }
  const create = (role, includeClosed) => {
    const session = signedIn(role)
    const auth = name => createAuthorizedRequest(session, name, request)
    return createHttpWardInventory({ read: auth(includeClosed ? 'manageWardInventory' : 'viewWardDemo'),
      manage: auth('manageWardInventory'), status: auth('manageWardStatus'), cleaning: auth('completeBedCleaning'), includeClosed: () => includeClosed })
  }
  const admin = create('Administrator', true)
  assert.equal((await admin.list(signal))[0].beds[0].version, 2)
  await admin.saveWard({ id: ward.id, name: 'Renamed synthetic ward', active: true }, signal)
  await admin.setWardActive(ward.id, false, signal, 'Renamed synthetic ward')
  await admin.saveBed({ id: id(13), version: 2, wardId: ward.id, label: 'A1' }, signal)
  await assert.rejects(admin.removeBed(id(13), signal), { code: 'BED_HAS_HISTORY',
    message: 'This bed has admission history and cannot be removed.' })
  const cleaner = create('CleaningStaff', false)
  assert.deepEqual(await cleaner.cleaning(signal), [{ id: id(14), label: 'A14', wardName: ward.name, waitingSince: clock }])
  await cleaner.finishCleaning(id(14), signal)
  const authorizedCalls = calls.length
  await assert.rejects(cleaner.setStatus(id(14), 'OUT_OF_SERVICE', 'Synthetic', signal), { code: '403' })
  assert.equal(calls.length, authorizedCalls)
  assert.ok(calls.some(([path, method, input]) => path.endsWith(id(13)) && method === 'PUT' && input.version === 2))
  assert.deepEqual(calls.at(-1), ['/api/v1/beds/' + id(14) + '/status', 'PUT', { status: 'AVAILABLE', statusReason: null }])
})

test('shift adapter uses exactly one ending, forwards versions and exposes authoritative duration', async () => {
  const selected = validateShift({ clinicianId: id(20), type: 'ON_CALL', start: '2026-12-19T22:00',
    end: '', duration: '48', endMode: 'duration', note: 'Synthetic shift' }, []).input
  const response = { id: id(21), physicianId: id(20), physicianName: 'Synthetic Doctor', shiftType: 'ON_CALL',
    startsAt: selected.startsAt, endsAt: selected.endsAt, durationHours: 48, version: 2, note: selected.note }
  const calls = []
  const service = createHttpShiftService(async (path, init) => {
    calls.push([path, init.method ?? 'GET', init.body && JSON.parse(init.body)])
    return init.method === 'DELETE' ? new Response(null, { status: 204 }) : Response.json(init.method ? response : [response])
  }, async () => [{ id: id(20), name: 'Synthetic Doctor' }])
  const [record] = await service.list(signal, { from: '2026-12-19', to: '2026-12-22' })
  assert.equal(record.durationHours, 48)
  await service.save(selected, signal)
  await service.save({ ...selected, durationHours: undefined, version: record.version }, signal, record.id)
  await service.remove(record.id, signal)
  assert.equal(calls[0][0], '/api/v1/shifts?from=2026-12-19&to=2026-12-22')
  assert.equal(calls[1][2].durationHours, 48)
  assert.equal(Object.hasOwn(calls[1][2], 'endsAt'), false)
  assert.equal(calls[2][2].endsAt, selected.endsAt)
  assert.equal(calls[2][2].version, 2)
  assert.equal(Object.hasOwn(calls[2][2], 'durationHours'), false)
  assert.equal(calls[3][1], 'DELETE')
})

test('authoritative visit date crosses a hospital day independently of entered-at time and diagnosis guards remain specific', async () => {
  const row = { id: id(31), patientId: id(32), clinicianId: id(33), status: 'SCHEDULED' }
  const visitDate = '2026-12-19T21:00:00Z'
  const encounterId = id(34)
  const history = { appointmentId: row.id, patientId: row.patientId, physicianId: row.clinicianId, encounterId,
    physicianName: 'Synthetic Doctor', startedAt: '2026-12-21T10:00:00Z', completedAt: '2026-12-21T10:30:00Z',
    status: 'COMPLETED', visitDate, diagnosis: 'Synthetic', hasClinicalNote: true }
  const service = createHttpEncounterService(async (_path, init) => init.method === 'POST'
    ? problem(409, 'FUTURE_APPOINTMENT') : problem(409, 'DIAGNOSIS_REQUIRED'), async () => Response.json([history]))
  const [result] = await service.previous(row.patientId, signal)
  assert.equal(result.date, history.startedAt)
  assert.equal(result.visitDate, visitDate)
  await assert.rejects(service.start(row, signal), { code: 'FUTURE_APPOINTMENT', message: /scheduled day/ })
  await assert.rejects(service.complete({ ...row, encounterId, status: 'IN_EXAMINATION' }, signal),
    { code: 'DIAGNOSIS_REQUIRED', message: /with a diagnosis/ })
})

test('audit viewer transport accepts denied authenticated events and nullable actors while filtering by the hospital dates', async t => {
  const base = { id: 41, occurredAt: clock, actor: null, actorRole: null, category: 'SECURITY', result: 'DENIED',
    entityType: null, entityId: null, action: 'PERMISSION_DENIED', source: 'HTTP' }
  t.mock.method(globalThis, 'fetch', async path => {
    assert.equal(path, '/api/v1/audit-events?action=PERMISSION_DENIED&from=2026-12-19&to=2026-12-19')
    return Response.json({ items: [base, { ...base, id: 42, actor: 'synthetic.nurse', actorRole: 'Nurse' }], total: 2, limit: 100, offset: 0 })
  })
  const { apiAudit } = createHttpAdminServices(signedIn('Administrator'))
  const result = await apiAudit.search({ action: 'PERMISSION_DENIED', from: '2026-12-19', to: '2026-12-19' }, signal)
  assert.deepEqual(result.items.map(row => [row.actor, row.actorRole, row.result]),
    [[null, null, 'DENIED'], ['synthetic.nurse', 'Nurse', 'DENIED']])
})
