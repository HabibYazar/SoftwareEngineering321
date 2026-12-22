import { physicianRoles, roles, type Role } from './types.ts'

const patientManagementRoles: readonly Role[] = ['Administrator', 'Receptionist']
// V12, hekime yalnızca PATIENT_VIEW iznini verir.
const patientViewingRoles: readonly Role[] = ['Receptionist', ...physicianRoles]

// Başlangıç matrisi: yalnızca sunucudan izin listesi gelmeyen oturumlarda (demo girişi) kullanılır.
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
  manageDepartments: ['Administrator'],
  manageRolePermissions: ['Administrator'],
  manageAppointments: patientManagementRoles,
  viewAppointments: patientManagementRoles,
  bookAppointments: patientManagementRoles,
  cancelAppointments: patientManagementRoles,
  rescheduleAppointments: patientManagementRoles,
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
  readWards: [...physicianRoles, 'Nurse', 'Receptionist'],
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

// Veritabanındaki izin kataloğunun kodları (permissions.code). Listelenen kodlardan biri yeterlidir;
// backend'in HttpSecurityConfiguration kurallarıyla aynıdır.
const permissionCodes: Record<Permission, readonly string[]> = {
  viewDoctors: ['DOCTOR_DIRECTORY_VIEW'],
  registerPatients: ['PATIENT_CREATE'],
  searchPatients: ['PATIENT_VIEW'],
  viewPatientProfiles: ['PATIENT_VIEW'],
  editPatients: ['PATIENT_UPDATE'],
  viewAuditLogs: ['AUDIT_LOG_VIEW'],
  manageDemoStaff: ['STAFF_ACCOUNT_MANAGE'],
  manageDepartments: ['DEPARTMENT_MANAGE'],
  manageRolePermissions: ['ROLE_PERMISSION_MANAGE'],
  manageAppointments: ['APPOINTMENT_VIEW', 'APPOINTMENT_CREATE', 'APPOINTMENT_CANCEL', 'APPOINTMENT_RESCHEDULE'],
  viewAppointments: ['APPOINTMENT_VIEW'],
  bookAppointments: ['APPOINTMENT_CREATE'],
  cancelAppointments: ['APPOINTMENT_CANCEL'],
  rescheduleAppointments: ['APPOINTMENT_RESCHEDULE'],
  checkInPatients: ['APPOINTMENT_CHECK_IN'],
  viewOwnSchedule: ['APPOINTMENT_VIEW_OWN'],
  viewClinicalHistory: ['CLINICAL_RECORD_VIEW'],
  editClinicalRecords: ['CLINICAL_RECORD_EDIT'],
  editClinicalNote: ['CLINICAL_NOTE_EDIT'],
  manageExaminations: ['ENCOUNTER_MANAGE'],
  manageWorkingHours: ['DEPARTMENT_MANAGE'],
  enterLabResults: ['LAB_WORKLIST_VIEW', 'LAB_RESULT_ENTER'],
  requestLabTests: ['LAB_REQUEST_CREATE'],
  viewLabResults: ['LAB_RESULT_VIEW'],
  viewWardDemo: ['WARD_OCCUPANCY_VIEW'],
  readWards: ['WARD_OCCUPANCY_VIEW', 'WARD_MANAGE'],
  viewBedCapacity: ['WARD_OCCUPANCY_VIEW'],
  // Gösterge paneli yalnızca oturum ister; bölümlerini sunucu izinlere göre seçer.
  viewDashboard: [],
  viewFloorMap: ['WARD_OCCUPANCY_VIEW', 'WARD_MANAGE', 'BED_CLEANING_COMPLETE'],
  viewAdmissions: ['ADMISSION_VIEW'],
  manageAdmissions: ['ADMISSION_MANAGE'],
  manageWardStatus: ['BED_STATUS_MANAGE'],
  completeBedCleaning: ['BED_CLEANING_COMPLETE'],
  manageWardInventory: ['WARD_MANAGE'],
  managePhysicianShifts: ['DEPARTMENT_MANAGE'],
}

/** Rolün o anki izin kodları; sunucu GET /auth/session ile verir. undefined: liste yok (demo girişi). */
export type GrantedCodes = readonly string[] | undefined

export const codesFor = (permission: Permission): readonly string[] => permissionCodes[permission]

export function hasPermission(role: Role | null, permission: Permission, granted?: GrantedCodes): boolean {
  if (role === null || !Object.hasOwn(allowedRoles, permission)) return false
  // Sunucunun listesi varsa yalnızca o geçerlidir. Yönetici orada kataloğun tamamını alır.
  if (granted) {
    const codes = permissionCodes[permission]
    return codes.length === 0 || codes.some(code => granted.includes(code))
  }
  if (role === 'Administrator') return true
  const permitted: readonly Role[] = allowedRoles[permission]
  return permitted.includes(role)
}
