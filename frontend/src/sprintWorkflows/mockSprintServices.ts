import { chronological, hospitalDate, isFutureAppointmentDay, type DaySlot, type ScheduleItem, type Slot } from '../appointments/model.ts'
import { createDemoShifts } from '../admin/shifts/demoShifts.ts'
import { createDemoAdmissions } from '../admissions/demoAdmissions.ts'
import { hasPermission, type Permission } from '../auth/permissions.ts'
import { isPhysicianRole, type Role } from '../auth/types.ts'
import { compareMedications, compareReports, emptyHistory, hasSavedDiagnosis, type ClinicalNote, type History, type Medication, type Report } from '../clinicalRecords/model.ts'
import { validateHistory, validateMedication, validateNote, validateReport } from '../clinicalRecords/validation.ts'
import { WorkflowError } from './http.ts'
import { classifyLabValue, sortedHistory, validLabResultValue, workingDays, workingHoursError,
  type LabOrder, type SprintServices, type WorkingHours } from './model.ts'
import { demoLabCatalog } from '../laboratory/demoLabCatalog.ts'
import { syntheticReportFile } from './syntheticReport.ts'

const patients = [{ id: 'demo-patient-1', name: 'Demo Avery Stone', nationalId: '90000000001' },
  { id: 'demo-patient-2', name: 'Demo Riley Lane', nationalId: '90000000002' }]
const departments = [{ id: 'demo-department-1', name: 'Cardiology' }, { id: 'demo-department-2', name: 'Pediatrics' }]
const doctors = [{ id: 'demo-physician-1', displayName: 'Dr. Demo Rowan', department: 'Cardiology' },
  { id: 'demo-physician-2', displayName: 'Dr. Demo Devon', department: 'Pediatrics' }]
const own = doctors[0]
const diagnoses = [{ code: 'R69', title: 'Unknown and unspecified causes of morbidity' }, { code: 'R51', title: 'Headache' }]

function requireRecord<T>(record: T | undefined, message: string): T {
  if (record === undefined) throw new WorkflowError(message, 'not-found')
  return record
}

function validate(fields: Record<string, string>) {
  const errors = Object.entries(fields).filter(([, message]) => message)
  if (errors.length) throw new WorkflowError(errors[0][1], 'invalid', errors.map(([field]) => field))
}

function minutes(time: string) {
  const [hours, remainder] = time.split(':').map(Number)
  return hours * 60 + remainder
}
function at(date: string, minute: number) {
  return date + 'T' + String(Math.floor(minute / 60)).padStart(2, '0') + ':' + String(minute % 60).padStart(2, '0') + ':00+03:00'
}

export function createMockSprintServices(currentRole: () => Role | null, now = () => new Date(),
  registeredPatients: () => { id: string; name: string; nationalId: string }[] = () => []): SprintServices {
  const appointments = new Map<string, ScheduleItem>()
  const notes = new Map<string, ClinicalNote>()
  const histories = new Map<string, History>()
  const medications = new Map<string, Medication[]>()
  const reports = new Map<string, Report[]>()
  const files = new Map<string, File>()
  const orders = new Map<string, LabOrder>()
  const hours = new Map<string, WorkingHours[]>(doctors.map(doctor => [doctor.id, workingDays.map(day => ({ day, start: '09:00', end: '17:00' }))]))
  const today = () => hospitalDate(now())
  const yesterday = hospitalDate(new Date(now().getTime() - 86400000))
  const seed = (id: string, doctor: typeof own, date: string, minute: number, status: ScheduleItem['status'],
    encounterId?: string, patient = patients[0]) => {
    appointments.set(id, { id, clinicianId: doctor.id, clinicianName: doctor.displayName, patientId: patient.id,
      patientName: patient.name, startsAt: at(date, minute), endsAt: at(date, minute + 15), status, encounterId })
  }
  seed('demo-appointment-1', own, today(), 9 * 60, 'SCHEDULED')
  seed('demo-appointment-2', doctors[1], today(), 10 * 60, 'SCHEDULED')
  seed('demo-appointment-3', own, yesterday, 11 * 60, 'COMPLETED', 'demo-encounter-1')
  seed('demo-appointment-4', own, yesterday, 10 * 60, 'COMPLETED', 'demo-encounter-2')
  seed('demo-appointment-5', own, yesterday, 15 * 60, 'IN_EXAMINATION', 'demo-encounter-3', patients[1])
  notes.set('demo-encounter-1', { encounterId: 'demo-encounter-1', patientId: patients[0].id, complaint: 'Synthetic complaint',
    findings: 'Synthetic findings', diagnosis: 'Synthetic diagnosis', editable: false, updatedAt: at(yesterday, 11 * 60 + 15) })
  histories.set(patients[0].id, { ...emptyHistory(patients[0].id),
    allergies: [{ type: 'DRUG', substance: 'Synthetic allergen', notes: 'Demonstration only' }],
    hasAllergies: true, hasDrugAllergies: true, version: 1, lastUpdatedAt: at(yesterday, 11 * 60 + 15) })

  function requirePermission(permission: Permission, signal?: AbortSignal) {
    signal?.throwIfAborted()
    if (!hasPermission(currentRole(), permission)) throw new WorkflowError('You do not have permission for this demo operation.', '403')
  }
  const signedInDoctor = () => currentRole() === 'Doctor' ? doctors[1] : own
  const canManageEncounter = (row: ScheduleItem) => currentRole() === 'Administrator' || row.clinicianId === signedInDoctor().id
  const shifts = createDemoShifts(doctors.map(({ id, displayName: name }) => ({ id, name })),
    signal => requirePermission('managePhysicianShifts', signal))
  const get = (id: string) => requireRecord(appointments.get(id), 'Appointment not found.')
  const patientList = () => [...patients, ...registeredPatients()]
  const admissions = createDemoAdmissions(currentRole, now, patientList, patients[0].id)
  const patient = (id: string) => requireRecord(patientList().find(item => item.id === id), 'Patient not found.')
  const doctor = (id: string) => requireRecord(doctors.find(item => item.id === id), 'Doctor not found.')
  const overlap = (slot: Slot, row: Slot) => Date.parse(slot.startsAt) < Date.parse(row.endsAt) && Date.parse(row.startsAt) < Date.parse(slot.endsAt)

  function daySlots(clinicianId: string, date: string) {
    doctor(clinicianId)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date))) throw new WorkflowError('Choose a valid date.')
    const day = new Intl.DateTimeFormat('en', { weekday: 'long', timeZone: 'Europe/Istanbul' }).format(new Date(date + 'T12:00:00+03:00'))
    const taken = [...appointments.values()].filter(row => row.clinicianId === clinicianId && row.status !== 'CANCELLED')
    const slots: DaySlot[] = []
    const weekly = hours.get(clinicianId)!.filter(range => range.day === day)
    for (let minute = 0; minute < 24 * 60; minute += 15) {
      const slot = { startsAt: at(date, minute), endsAt: at(date, minute + 15) }
      const offered = weekly.some(range => minute >= minutes(range.start) && minute + 15 <= minutes(range.end))
        || shifts.includes(clinicianId, slot.startsAt, slot.endsAt)
      if (offered) slots.push({ ...slot, status: taken.some(row => overlap(slot, row)) ? 'BOOKED'
        : Date.parse(slot.startsAt) > now().getTime() ? 'AVAILABLE' : 'UNAVAILABLE' })
    }
    return slots
  }

  function verifySlot(clinicianId: string, slot: Slot) {
    if (!daySlots(clinicianId, slot.startsAt.slice(0, 10)).some(option => option.status === 'AVAILABLE' && option.startsAt === slot.startsAt && option.endsAt === slot.endsAt)) {
      throw new WorkflowError('That slot is no longer available. Choose another time.', 'SLOT_UNAVAILABLE')
    }
  }

  function verifyPatientSlot(patientId: string, slot: Slot, currentId?: string) {
    if ([...appointments.values()].some(row => row.id !== currentId && row.patientId === patientId
      && row.status !== 'CANCELLED' && Date.parse(row.startsAt) === Date.parse(slot.startsAt))) {
      throw new WorkflowError('The patient already has an appointment at this time.', 'PATIENT_ALREADY_BOOKED')
    }
  }

  function transition(row: ScheduleItem, to: ScheduleItem['status'], allowed: ScheduleItem['status'][]) {
    if (!allowed.includes(row.status)) throw new WorkflowError('This appointment is no longer eligible.', 'APPOINTMENT_STATE_CONFLICT')
    const next = { ...row, status: to }
    if (to === 'IN_EXAMINATION') next.encounterId = 'demo-' + crypto.randomUUID()
    appointments.set(row.id, next)
    return structuredClone(next)
  }

  function encounter(id: string, patientId: string) {
    return requireRecord([...appointments.values()].find(row =>
      row.encounterId === id && row.patientId === patientId && canManageEncounter(row)), 'Examination not found.')
  }

  // Veriler tarayıcı belleğinde ortak tutulur. Rol değişimi iş akışını sürdürür, sayfa yenilemesi verileri sıfırlar.
  return {
    mode: 'demo',
    encounters: null,
    demoPdf: syntheticReportFile,
    appointments: {
      async patients(query, signal) {
        requirePermission('manageAppointments', signal)
        return patientList().filter(item => query.mode === 'name' ? item.name.toLowerCase().includes(query.value.toLowerCase())
          : item.nationalId === query.value).map(({ id, name }) => ({ id, name }))
      },
      async departments(signal) { requirePermission('manageAppointments', signal); return structuredClone(departments) },
      async clinicians(department, signal) {
        requirePermission('manageAppointments', signal); return structuredClone(doctors.filter(item => item.department === department))
      },
      async slots(id, date, signal) { requirePermission('manageAppointments', signal); return daySlots(id, date) },
      async available(id, date, signal) {
        requirePermission('manageAppointments', signal)
        return daySlots(id, date)
          .filter(slot => slot.status === 'AVAILABLE')
          .map(({ startsAt, endsAt }) => ({ startsAt, endsAt }))
      },
      async schedule({ clinicianId, date }, signal) {
        if (isPhysicianRole(currentRole())) {
          requirePermission('viewOwnSchedule', signal)
          if (clinicianId) throw new WorkflowError('You can only see your own schedule.', '403')
          clinicianId = signedInDoctor().id
        } else {
          requirePermission('manageAppointments', signal)
          doctor(clinicianId ?? '')
        }
        return [...appointments.values()].filter(row => row.clinicianId === clinicianId
          && row.startsAt.slice(0, 10) === (date ?? today())).sort(chronological)
          .map(row => ({ ...row, patientName: patient(row.patientId).name }))
      },
      async book(patientId, clinicianId, slot, signal) {
        requirePermission('manageAppointments', signal)
        const selected = patient(patientId)
        const clinician = doctor(clinicianId)
        verifySlot(clinicianId, slot)
        verifyPatientSlot(patientId, slot)
        const row: ScheduleItem = { startsAt: slot.startsAt, endsAt: slot.endsAt, id: 'demo-' + crypto.randomUUID(), patientId, clinicianId,
          patientName: selected.name, clinicianName: clinician.displayName, status: 'SCHEDULED' }
        appointments.set(row.id, row)
        return structuredClone(row)
      },
      async cancel(id, signal) { requirePermission('manageAppointments', signal); return transition(get(id), 'CANCELLED', ['SCHEDULED', 'WAITING']) },
      async move(id, slot, signal) {
        requirePermission('manageAppointments', signal)
        const row = get(id)
        if (row.status !== 'SCHEDULED') throw new WorkflowError('Only scheduled appointments can be rescheduled.')
        verifySlot(row.clinicianId, slot)
        verifyPatientSlot(row.patientId, slot, id)
        const next = { ...row, startsAt: slot.startsAt, endsAt: slot.endsAt }
        appointments.set(id, next)
        return structuredClone(next)
      },
    },
    examinations: {
      async checkIn(id) {
        requirePermission('checkInPatients')
        const row = get(id)
        if (row.startsAt.slice(0, 10) !== today()) throw new WorkflowError('Only today’s appointments can be checked in.')
        transition(row, 'WAITING', ['SCHEDULED'])
      },
      async start(id) {
        requirePermission('manageExaminations')
        const row = get(id)
        if (!canManageEncounter(row)) throw new WorkflowError('Choose your own appointment.')
        if (isFutureAppointmentDay(row.startsAt, today())) throw new WorkflowError('This appointment can be started on its scheduled day or later.')
        return transition(row, 'IN_EXAMINATION', ['SCHEDULED', 'WAITING'])
      },
      async complete(id) {
        requirePermission('manageExaminations')
        const row = get(id)
        if (!canManageEncounter(row)) throw new WorkflowError('Choose your own appointment.')
        if (row.status !== 'IN_EXAMINATION') throw new WorkflowError('This appointment is no longer eligible.', 'APPOINTMENT_STATE_CONFLICT')
        const note = row.encounterId && notes.get(row.encounterId)
        if (!note || !hasSavedDiagnosis(note)) throw new WorkflowError('Save a note with a diagnosis before completing the examination.', 'DIAGNOSIS_REQUIRED')
        const result = transition(row, 'COMPLETED', ['IN_EXAMINATION'])
        notes.set(note.encounterId, { ...note, editable: false })
        return result
      },
      async previous(patientId, signal) {
        requirePermission('viewClinicalHistory', signal); patient(patientId)
        return structuredClone(sortedHistory([...appointments.values()].filter(row => row.patientId === patientId
          && row.status === 'COMPLETED' && row.encounterId).map(row => {
          const note = notes.get(row.encounterId!) ?? null
          return { id: row.encounterId!, date: row.startsAt, visitDate: row.startsAt, clinicianName: row.clinicianName,
            status: 'COMPLETED' as const, diagnosis: note?.diagnosis, icd10Code: note?.icd10Code, hasClinicalNote: !!note, note }
        })))
      },
    },
    clinical: {
      async codes(signal) { requirePermission('viewClinicalHistory', signal); return structuredClone(diagnoses) },
      async note(id, patientId, signal) {
        requirePermission('viewClinicalHistory', signal); encounter(id, patientId)
        return structuredClone(notes.get(id) ?? null)
      },
      async saveNote(id, patientId, input, signal) {
        requirePermission('editClinicalNote', signal)
        if (encounter(id, patientId).status !== 'IN_EXAMINATION') throw new WorkflowError('This examination has been completed. Its note is read-only.', 'RECORD_LOCKED')
        validate(validateNote(input, diagnoses.map(item => item.code)))
        const diagnosis = input.diagnosis?.trim() || diagnoses.find(item => item.code === input.icd10Code)!.title
        const result = { ...input, encounterId: id, patientId, diagnosis, editable: true, updatedAt: now().toISOString() }
        notes.set(id, result)
        return structuredClone(result)
      },
      async history(id, signal) { requirePermission('viewClinicalHistory', signal); patient(id); return structuredClone(histories.get(id) ?? emptyHistory(id)) },
      async saveHistory(id, input, signal) {
        requirePermission('editClinicalRecords', signal); patient(id); validate(validateHistory(input))
        const previous = histories.get(id) ?? emptyHistory(id)
        if (input.version !== previous.version) throw new WorkflowError('This record has changed. Reload before saving again.', 'CONCURRENT_UPDATE')
        const result = { ...structuredClone(input), patientId: id, version: input.version + 1, lastUpdatedAt: now().toISOString(),
          hasAllergies: !!input.allergies.length, hasDrugAllergies: input.allergies.some(item => item.type === 'DRUG') }
        result.allergies.sort((a, b) => Number(b.type === 'DRUG') - Number(a.type === 'DRUG'))
        histories.set(id, result)
        return structuredClone(result)
      },
      async medications(id, signal) {
        requirePermission('viewClinicalHistory', signal); patient(id)
        return structuredClone((medications.get(id) ?? []).map(item => ({
          ...item, status: item.endDate && item.endDate < today() ? 'PAST' as const : 'CURRENT' as const,
        })).sort(compareMedications))
      },
      async saveMedication(id, input, previous, signal) {
        requirePermission('editClinicalRecords', signal); patient(id); validate(validateMedication(input, today()))
        const list = medications.get(id) ?? []
        if (previous && !list.some(item => item.id === previous.id && item.version === previous.version)) {
          throw new WorkflowError('This medication has changed. Reload before saving again.', 'CONCURRENT_UPDATE')
        }
        const result: Medication = { ...input, id: previous?.id ?? 'demo-' + crypto.randomUUID(),
          version: previous ? previous.version + 1 : 0, status: input.endDate && input.endDate < today() ? 'PAST' : 'CURRENT' }
        medications.set(id, [...list.filter(item => item.id !== result.id), result])
        return structuredClone(result)
      },
      async reports(id, signal) {
        requirePermission('viewClinicalHistory', signal); patient(id)
        return structuredClone((reports.get(id) ?? []).sort(compareReports).map(({ content: _content, ...item }) => item))
      },
      async report(id, reportId, signal) {
        requirePermission('viewClinicalHistory', signal)
        return structuredClone(requireRecord(reports.get(id)?.find(item => item.id === reportId), 'Report not found.'))
      },
      async saveReport(id, input, file, signal) {
        requirePermission('editClinicalRecords', signal); patient(id); validate(validateReport(input, file, today()))
        const reportId = 'demo-' + crypto.randomUUID()
        let attachment: Report['attachment']
        if (file) {
          const expected = syntheticReportFile()
          if (file.name !== expected.name || await file.text() !== await expected.text()) throw new WorkflowError('Use the built-in synthetic demo PDF.')
          const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
          requirePermission('editClinicalRecords', signal)
          attachment = { fileName: file.name, size: file.size, sha256: Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('') }
          files.set(reportId, expected)
        }
        const author = currentRole() === 'Administrator'
          ? { id: 'demo-administrator', displayName: 'Demo Administrator' } : signedInDoctor()
        const result = { ...input, id: reportId, authorId: author.id, authorName: author.displayName, createdAt: now().toISOString(), attachment }
        reports.set(id, [...(reports.get(id) ?? []), result])
        return structuredClone(result)
      },
      async download(id, reportId, signal) {
        requirePermission('viewClinicalHistory', signal)
        requireRecord(reports.get(id)?.find(item => item.id === reportId), 'Report not found.')
        return requireRecord(files.get(reportId), 'No PDF was attached to this report.')
      },
    },
    hours: {
      async doctors(signal) { requirePermission('manageWorkingHours', signal); return doctors.map(({ id, displayName: name }) => ({ id, name })) },
      async list(id, signal) { requirePermission('manageWorkingHours', signal); doctor(id); return structuredClone(hours.get(id)!) },
      async save(id, ranges, signal) {
        requirePermission('manageWorkingHours', signal); doctor(id)
        const error = workingHoursError(ranges)
        if (error) throw new WorkflowError(error)
        hours.set(id, structuredClone(ranges))
      },
    },
    laboratory: {
      async catalog(signal) { requirePermission('requestLabTests', signal); return structuredClone(demoLabCatalog) },
      async byEncounter(id, patientId, signal) {
        requirePermission('viewLabResults', signal); encounter(id, patientId)
        return structuredClone([...orders.values()].filter(item => item.encounterId === id && item.patientId === patientId))
      },
      async request(id, patientId, code) {
        requirePermission('requestLabTests')
        const row = encounter(id, patientId)
        if (row.status !== 'IN_EXAMINATION') throw new WorkflowError('Start the examination before requesting tests.')
        const test = requireRecord(demoLabCatalog.find(item => item.code === code), 'Choose a test from the catalog.')
        if ([...orders.values()].some(order => order.encounterId === id && order.test.code === code && order.status === 'REQUESTED')) {
          throw new WorkflowError('This test is already pending for this examination.', 'LAB_REQUEST_STATE_CONFLICT')
        }
        const orderId = 'demo-' + crypto.randomUUID()
        orders.set(orderId, { id: orderId, encounterId: id, patientId, patientName: patient(row.patientId).name, test,
          status: 'REQUESTED', requestedAt: now().toISOString() })
      },
      async worklist(signal) {
        requirePermission('enterLabResults', signal)
        return structuredClone([...orders.values()].sort((a, b) => a.requestedAt.localeCompare(b.requestedAt)))
      },
      async result(id, value, note) {
        requirePermission('enterLabResults')
        const order = requireRecord(orders.get(id), 'Laboratory request not found.')
        if (!validLabResultValue(value) || note.length > 500) {
          throw new WorkflowError('Enter a nonnegative result with up to four decimal places and a note of up to 500 characters.')
        }
        if (order.status !== 'REQUESTED') throw new WorkflowError('This request already has a result.', 'LAB_REQUEST_STATE_CONFLICT')
        orders.set(id, { ...order, value, note: note.trim(), status: 'COMPLETED',
          flag: classifyLabValue(order.test, value), resultAt: now().toISOString() })
      },
    },
    wards: { async list(signal) { requirePermission('viewWardDemo', signal); return admissions.occupancy() } },
    wardInventory: admissions.inventory,
    shifts: shifts.service,
    admissions: admissions.service,
  }
}
