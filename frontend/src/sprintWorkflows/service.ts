import { createHttpWorkingHoursService } from '../admin/hours/httpWorkingHoursService'
import { createHttpAppointmentService } from '../appointments/httpAppointmentService'
import { createAuthorizedRequest } from '../auth/authorizedRequest'
import { hasSessionExpired, type AuthSession } from '../auth/session'
import type { Permission } from '../auth/permissions'
import { mockEnabled } from '../auth/service'
import { createHttpClinicalRecordsService } from '../clinicalRecords/httpClinicalRecordsService'
import { createHttpEncounterService } from '../examinations/httpEncounterService'
import { createLabOrderHttpClient } from '../laboratory/httpLabOrders'
import { createHttpPatientSearchService } from '../patients/search/httpSearchService'
import type { SprintServices } from './model'
import { sprintMode } from './mode'
import { createHttpWardService } from '../wards/httpWardService'

const unavailable: SprintServices = {
  mode: 'unavailable', appointments: null, clinical: null, examinations: null, encounters: null, hours: null, laboratory: null, wards: null,
  admissions: null,
}

export async function createSprintServiceFactory(session: AuthSession): Promise<() => SprintServices> {
  if (import.meta.env.DEV && import.meta.env.VITE_SPRINT_WORKFLOWS_MOCK === 'true' && mockEnabled) {
    const [{ createMockSprintServices }, { sharedMockPatientStore }] = await Promise.all([
      import('./mockSprintServices'), import('../patients/mockPatientStore'),
    ])
    const mock = createMockSprintServices(() => {
      const active = session.getSnapshot().session
      return active && !hasSessionExpired(active) ? active.role : null
    }, undefined, () => sharedMockPatientStore.list().map(patient => ({
      id: patient.id, name: patient.firstName + ' ' + patient.lastName, nationalId: patient.nationalId,
    })))
    return () => mock
  }
  if (sprintMode(import.meta.env.DEV, false, mockEnabled) === 'unavailable') return () => unavailable
  const [{ createHttpStaffService }, { createHttpDepartmentService }] = await Promise.all([
    import('../staff/httpStaffService'), import('../staff/httpDepartmentService'),
  ])

  return () => {
    const active = session.getSnapshot().session
    if (!active) return unavailable

    // İstemci oluşturulduğu oturuma bağlıdır. Dev dizin bayrakları gerçek randevuya demo kimliği taşımaz.
    const authorized = (permission: Permission): typeof fetch => {
      const request = createAuthorizedRequest(session, permission)
      return (input, init) => session.getSnapshot().session === active
        ? request(input, init) : Promise.resolve(new Response(null, { status: 401 }))
    }
    const directoryRequest = authorized('viewDoctors')
    const ownSchedule = authorized('viewOwnSchedule')
    const clinicalRead = authorized('viewClinicalHistory')
    return {
      ...unavailable,
      mode: 'http',
      appointments: createHttpAppointmentService(active.role === 'Physician' ? ownSchedule : authorized('manageAppointments'), {
        patientSearch: createHttpPatientSearchService(authorized('searchPatients')), accessToken: active.accessToken,
        staff: createHttpStaffService(directoryRequest), departments: createHttpDepartmentService(directoryRequest),
      }),
      clinical: createHttpClinicalRecordsService(ownSchedule, clinicalRead, authorized('editClinicalNote')),
      encounters: createHttpEncounterService(ownSchedule, clinicalRead),
      hours: createHttpWorkingHoursService(directoryRequest, authorized('manageWorkingHours')),
      labOrders: createLabOrderHttpClient(authorized('requestLabTests'), authorized('enterLabResults'), authorized('viewLabResults')),
      wards: createHttpWardService(authorized('viewWardDemo')),
    }
  }
}
