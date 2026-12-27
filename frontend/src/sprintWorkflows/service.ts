import { createHttpWorkingHoursService } from '../admin/hours/httpWorkingHoursService'
import { createHttpShiftService } from '../admin/shifts/httpShiftService'
import { createHttpAnalyticsService } from '../analytics/httpAnalyticsService'
import { createHttpFacilityService } from '../facility/httpFacilityService'
import { createHttpAdmissionsService } from '../admissions/httpAdmissionsService'
import { createHttpAppointmentService } from '../appointments/httpAppointmentService'
import { createAuthorizedRequest } from '../auth/authorizedRequest'
import { hasSessionExpired, type AuthSession } from '../auth/session'
import { hasPermission, type Permission } from '../auth/permissions'
import { mockEnabled } from '../auth/service'
import { createHttpClinicalRecordsService } from '../clinicalRecords/httpClinicalRecordsService'
import { createHttpEncounterService } from '../examinations/httpEncounterService'
import { createLabOrderHttpClient } from '../laboratory/httpLabOrders'
import { createHttpLaboratoryService } from '../laboratory/httpLaboratoryService'
import { createHttpPatientSearchService } from '../patients/search/httpSearchService'
import type { SprintServices } from './model'
import { sprintMode } from './mode'
import { createHttpWardInventory, createHttpWardService } from '../wards/httpWardService'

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
    // Servisler giriş boyunca aynı kalır; matris değişince hangi iznin kullanılacağı her istekte yeniden seçilir.
    const may = (permission: Permission) => hasPermission(active.role, permission, session.getSnapshot().permissions)
    const firstAllowed = (permission: Permission, preferred: typeof fetch, otherwise: typeof fetch): typeof fetch =>
      (input, init) => (may(permission) ? preferred : otherwise)(input, init)
    const directoryRequest = authorized('viewDoctors')
    const clinicalRead = authorized('viewClinicalHistory')
    const wardRead = authorized('viewWardDemo')
    const wardManage = authorized('manageWardInventory')
    const wards = createHttpWardService(wardRead)
    const hours = createHttpWorkingHoursService(directoryRequest, authorized('manageWorkingHours'))
    return {
      ...unavailable,
      mode: 'http',
      appointments: createHttpAppointmentService(firstAllowed('manageAppointments',
        authorized('manageAppointments'), authorized('viewOwnSchedule')), {
        patientSearch: createHttpPatientSearchService(authorized('searchPatients')), accessToken: active.accessToken,
        staff: createHttpStaffService(directoryRequest), departments: createHttpDepartmentService(directoryRequest),
      }),
      clinical: createHttpClinicalRecordsService(clinicalRead, clinicalRead,
        authorized('editClinicalNote'), authorized('editClinicalRecords')),
      encounters: createHttpEncounterService(authorized('manageExaminations'), clinicalRead),
      hours,
      labOrders: createLabOrderHttpClient(authorized('requestLabTests'), authorized('enterLabResults'), authorized('viewLabResults')),
      // #153: catalog for the requesting physician or the lab technician; the rest follow V16 permissions.
      laboratory: createHttpLaboratoryService({
        catalog: firstAllowed('requestLabTests', authorized('requestLabTests'), authorized('enterLabResults')),
        worklist: authorized('enterLabResults'), enter: authorized('enterLabResults'),
        view: authorized('viewLabResults'), order: authorized('requestLabTests'),
      }),
      wards,
      admissions: createHttpAdmissionsService(authorized('viewAdmissions'), authorized('manageAdmissions'), wards),
      wardInventory: createHttpWardInventory({ read: firstAllowed('manageWardInventory', wardManage, wardRead), manage: wardManage,
        status: authorized('manageWardStatus'), cleaning: authorized('completeBedCleaning'),
        includeClosed: () => may('manageWardInventory') }),
      analytics: createHttpAnalyticsService({ dashboard: authorized('viewDashboard'), staffActivity: directoryRequest, bedCapacity: authorized('viewBedCapacity') }),
      facility: createHttpFacilityService({ read: authorized('viewFloorMap'), bed: authorized('readWards'), manage: wardManage,
        departments: signal => createHttpDepartmentService(directoryRequest).list(signal) }),
      shifts: createHttpShiftService(authorized('managePhysicianShifts'), hours.doctors),
    }
  }
}
