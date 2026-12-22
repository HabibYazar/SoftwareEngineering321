import { physicianRoles, roles, type Role } from './types.ts'

const patientManagementRoles: readonly Role[] = ['Administrator', 'Receptionist']
// V12, hekime yalnızca PATIENT_VIEW iznini verir.
const patientViewingRoles: readonly Role[] = ['Receptionist', ...physicianRoles]

// Yönetim demoları yalnızca Administrator içindir. Doktor dizini V4'teki DOCTOR_DIRECTORY_VIEW iznini izler:
// Receptionist'e verilmiştir, Administrator veritabanında her izne sahiptir.
const allowedRoles = {
  viewDoctors: ['Administrator', 'Receptionist'],
  registerPatients: patientManagementRoles,
  searchPatients: patientViewingRoles,
  viewPatientProfiles: patientViewingRoles,
  editPatients: patientManagementRoles,
  viewAuditLogs: ['Administrator'],
  manageDemoStaff: ['Administrator'],
  manageAppointments: patientManagementRoles,
  checkInPatients: ['Receptionist'],
  viewOwnSchedule: physicianRoles,
  viewClinicalHistory: physicianRoles,
  editClinicalRecords: physicianRoles,
  editClinicalNote: physicianRoles,
  manageExaminations: physicianRoles,
  manageWorkingHours: ['Administrator'],
  enterLabResults: ['LabTechnician'],
  requestLabTests: physicianRoles,
  viewLabResults: physicianRoles,
  viewWardDemo: [...physicianRoles, 'Nurse', 'Receptionist'],
  viewBedCapacity: [...physicianRoles, 'Nurse', 'Receptionist'],
  viewDashboard: roles,
  viewFloorMap: [...physicianRoles, 'Nurse', 'Receptionist', 'CleaningStaff'],
  viewAdmissions: [...physicianRoles, 'Nurse', 'Receptionist'],
  manageAdmissions: [...physicianRoles, 'Nurse'],
  manageWardStatus: ['Nurse'],
  completeBedCleaning: ['CleaningStaff'],
  manageWardInventory: [],
  managePhysicianShifts: [],
} satisfies Record<string, readonly Role[]>

export type Permission = keyof typeof allowedRoles

export function hasPermission(role: Role | null, permission: Permission): boolean {
  if (role === null || !Object.hasOwn(allowedRoles, permission)) return false
  if (role === 'Administrator') return true
  const permitted: readonly Role[] = allowedRoles[permission]
  return permitted.includes(role)
}
