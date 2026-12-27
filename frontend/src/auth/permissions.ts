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

/** İznin ekrandaki adı (permissions.description_en). t() ile gösterilir; kod yalnızca sunucuyla konuşurken kullanılır. */
export const permissionNames: Record<string, string> = {
  STAFF_ACCOUNT_MANAGE: 'Create, edit and deactivate staff accounts, change roles, reset passwords',
  ROLE_PERMISSION_MANAGE: 'Edit the role-permission matrix',
  DEPARTMENT_MANAGE: 'Add/edit departments and assign doctors',
  STAFF_DELETE: 'Permanently delete staff records and accounts, with a reason',
  AUDIT_LOG_VIEW: 'View and filter the audit log',
  PATIENT_CREATE: 'Register patients',
  PATIENT_VIEW: 'View patient information',
  PATIENT_UPDATE: 'Update patient information',
  PATIENT_DELETE: 'Delete a patient record completely, with a reason',
  DOCTOR_DIRECTORY_VIEW: 'List departments and doctors by department',
  APPOINTMENT_CREATE: 'View free slots and book appointments',
  APPOINTMENT_VIEW: 'View any physician\'s daily appointments',
  APPOINTMENT_CANCEL: 'Cancel appointments',
  APPOINTMENT_RESCHEDULE: 'Move appointments to another slot',
  APPOINTMENT_VIEW_OWN: 'Physician views own daily appointments',
  APPOINTMENT_CHECK_IN: 'Record whether the patient came (the appointment becomes Waiting or No-Show)',
  ENCOUNTER_MANAGE: 'Physician manages the examination of own appointments',
  CLINICAL_RECORD_VIEW: 'View a patient\'s medical record',
  CLINICAL_RECORD_EDIT: 'Record medical history, allergies, medications and reports',
  CLINICAL_NOTE_EDIT: 'Write notes and diagnoses for own examinations',
  WARD_OCCUPANCY_VIEW: 'View wards and bed occupancy',
  LAB_REQUEST_CREATE: 'Request catalog laboratory tests during an examination',
  LAB_WORKLIST_VIEW: 'View pending laboratory requests with patient and test name',
  LAB_RESULT_ENTER: 'Enter laboratory results',
  LAB_RESULT_VIEW: 'View laboratory requests and results of an examination',
  ADMISSION_VIEW: 'View admissions and discharges',
  ADMISSION_MANAGE: 'Admit patients to free beds and discharge them',
  WARD_MANAGE: 'Add and edit wards and beds, open or close wards and remove empty beds',
  BED_STATUS_MANAGE: 'Change the status of a bed without a patient (available, cleaning, out of service with a reason) and plan its maintenance',
  BED_CLEANING_COMPLETE: 'Mark cleaned beds as available and see beds waiting for cleaning',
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
