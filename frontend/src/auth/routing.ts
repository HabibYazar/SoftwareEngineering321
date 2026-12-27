import { hasPermission, type GrantedCodes, type Permission } from './permissions.ts'
import { roles, type Role } from './types.ts'
import { isPatientId } from '../patients/validation.ts'
import type { IconName } from '../components/ui'

export const roleLabels: Record<Role, string> = {
  Administrator: 'Administrator', Receptionist: 'Receptionist', Physician: 'Physician', Nurse: 'Nurse',
  PatientCareAssistant: 'Patient Care Assistant', LabTechnician: 'Lab Technician', CleaningStaff: 'Cleaning Staff', Doctor: 'Doctor',
}

export const doctorsPath = '/doctors'
export const bedCapacityPath = '/beds/capacity'
export const auditLogsPath = '/admin/audit-logs'
export const staffManagementPath = '/admin/staff'
export const registrationPath = '/patients/register'
export const patientSearchPath = '/patients/search'
export const appointmentsPath = '/appointments'
export const physicianSchedulePath = '/schedule/today'
export const workingHoursPath = '/admin/working-hours'
export const laboratoryPath = '/laboratory/worklist'
export const wardOccupancyPath = '/wards/occupancy'
export const admissionsPath = '/wards/admissions'
export const wardManagementPath = '/wards/management'
export const bedCleaningPath = '/wards/cleaning'
export const physicianShiftsPath = '/admin/physician-shifts'
/** US-01 (#341): every signed-in role may change its own password. */
export const accountPasswordPath = '/account/password'
const patientEditBase = '/patients/edit'
const patientViewBase = '/patients/view'

export function patientEditPath(id: string): string {
  return patientEditBase + '/' + encodeURIComponent(id)
}

export function patientViewPath(id: string): string {
  return patientViewBase + '/' + encodeURIComponent(id)
}

// undefined başka bir rotayı, null ise eksik veya hatalı profil adresini ifade eder.
function readPatientId(path: string, base: string): string | null | undefined {
  if (path === base) return null
  if (!path.startsWith(base + '/')) return undefined
  const id = path.slice(base.length + 1)
  return isPatientId(id) ? id : null
}

export function readPatientEditPath(path: string) {
  return readPatientId(path, patientEditBase)
}

export function readPatientProfilePath(path: string) {
  const editId = readPatientEditPath(path)
  if (editId !== undefined) return { id: editId, mode: 'edit' } as const
  const viewId = readPatientId(path, patientViewBase)
  if (viewId !== undefined) return { id: viewId, mode: 'view' } as const
}

export const canViewDoctors = (role: Role | null) => hasPermission(role, 'viewDoctors')
export const canRegisterPatients = (role: Role | null) => hasPermission(role, 'registerPatients')
export const canSearchPatients = (role: Role | null) => hasPermission(role, 'searchPatients')

// Yan menü, sayfa başlığı ve rota denetimi aynı ekran tanımlarını kullanır. Her ekranın kendi simgesi vardır.
// opens: bu izinlerden biri ekranı menüye getirir. needs: ekranın çalışması için hepsi gerekir;
// eksikse ekran yerine hangi iznin gerektiği gösterilir.
export const workflowRoutes = [
  { path: bedCapacityPath, opens: ['viewBedCapacity'], needs: [],
    icon: 'bed', label: 'Bed Capacity', category: null,
    description: 'Hospital-wide capacity, utilization trends and shortages.' },
  { path: registrationPath, opens: ['registerPatients'], needs: [],
    icon: 'userPlus', label: 'Register Patient', category: 'care',
    description: 'Create a patient record with identity, contact and next-of-kin details.' },
  { path: patientSearchPath, opens: ['searchPatients', 'editPatients', 'viewClinicalHistory', 'editClinicalRecords'], needs: ['searchPatients'],
    icon: 'userSearch', label: 'Search Patients', category: 'care',
    description: 'Find a patient record by national ID or name.' },
  { path: appointmentsPath, opens: ['manageAppointments', 'checkInPatients'], needs: ['viewDoctors'],
    icon: 'calendarClock', label: 'Appointments', category: 'care',
    description: 'Book, reschedule and cancel outpatient appointments.' },
  { path: physicianSchedulePath, opens: ['viewOwnSchedule', 'manageExaminations', 'editClinicalNote'], needs: ['viewOwnSchedule'],
    icon: 'calendarCheck', label: 'Physician Schedule', category: 'care',
    description: 'Review the day’s appointments and open clinical records.' },
  { path: laboratoryPath, opens: ['enterLabResults'], needs: [],
    icon: 'testTube', label: 'Laboratory Worklist', category: 'laboratory',
    description: 'Process test requests and record results.' },
  { path: wardOccupancyPath, opens: ['viewWardDemo'], needs: [],
    icon: 'bedGrid', label: 'Ward Occupancy', category: 'inpatient',
    description: 'Live status of every bed and room, by ward and floor.' },
  { path: admissionsPath, opens: ['viewAdmissions', 'manageAdmissions'], needs: ['viewAdmissions'],
    icon: 'clipboardCheck', label: 'Admissions', category: 'inpatient',
    description: 'Admit patients to available beds and manage discharges.' },
  { path: wardManagementPath, opens: ['manageWardStatus', 'manageWardInventory'], needs: ['readWards'],
    icon: 'bedSettings', label: 'Ward and Bed Management', category: 'inpatient',
    description: 'Maintain wards, beds, bed status and the hospital floor plan.' },
  { path: bedCleaningPath, opens: ['completeBedCleaning'], needs: [],
    icon: 'broom', label: 'Bed Cleaning', category: 'inpatient',
    description: 'Beds waiting for cleaning after discharge.' },
  { path: doctorsPath, opens: ['viewDoctors'], needs: [],
    icon: 'stethoscope', label: 'Find Doctor', category: 'staff',
    description: 'Search doctors and compare availability, workload and coverage.' },
  { path: staffManagementPath, opens: ['manageDemoStaff', 'manageDepartments', 'manageRolePermissions'], needs: [],
    icon: 'users', label: 'Staff Management', category: 'staff',
    description: 'Manage staff accounts, roles, departments and permissions.' },
  { path: workingHoursPath, opens: ['manageWorkingHours'], needs: ['viewDoctors'],
    icon: 'clock', label: 'Doctor Working Hours', category: 'staff',
    description: 'Compare planned duty hours and maintain weekly schedules.' },
  { path: physicianShiftsPath, opens: ['managePhysicianShifts'], needs: ['viewDoctors'],
    icon: 'calendarShift', label: 'Physician Shifts', category: 'staff',
    description: 'Plan day, night and on-call duty.' },
  { path: auditLogsPath, opens: ['viewAuditLogs'], needs: [],
    icon: 'shield', label: 'Audit Logs', category: 'staff',
    description: 'Search, inspect and export security and data-change events.' },
] as const satisfies readonly { path: string; opens: readonly Permission[]; needs: readonly Permission[]; icon: IconName; label: string; description: string
  category: 'care' | 'laboratory' | 'inpatient' | 'staff' | null }[]

export type WorkflowRoute = typeof workflowRoutes[number]

// Sayfa başlığı ve açıklaması menüdeki tanımla aynıdır.
export function workflowRoute(path: string): WorkflowRoute {
  return workflowRoutes.find(route => route.path === path)!
}

// Menüye yalnızca geçerli oturumun açabileceği ekranlar gider.
export function listWorkflowRoutes(role: Role | null, granted?: GrantedCodes) {
  return workflowRoutes.filter(route => route.opens.some(permission => hasPermission(role, permission, granted)))
}

export function missingForRoute(path: string, role: Role | null, granted?: GrantedCodes): Permission[] {
  const needs: readonly Permission[] = workflowRoutes.find(route => route.path === path)?.needs ?? []
  return needs.filter(permission => !hasPermission(role, permission, granted))
}

const navigationCategories = [
  { id: 'care', label: 'Patients and Care', icon: 'care' },
  { id: 'laboratory', label: 'Laboratory', icon: 'flask' },
  { id: 'inpatient', label: 'Inpatient Care', icon: 'hospital' },
  { id: 'staff', label: 'Staff and Oversight', icon: 'badge' },
] as const satisfies readonly { id: string; label: string; icon: IconName }[]

// Yetkisi olmayan rolde boş kalan kategori menüde yer almaz.
export function listWorkflowGroups(role: Role | null, granted?: GrantedCodes) {
  const routes = listWorkflowRoutes(role, granted)
  return navigationCategories
    .map(category => ({ ...category, routes: routes.filter(route => route.category === category.id) }))
    .filter(group => group.routes.length > 0)
}

// Ana sayfayla aynı düzeyde duran ekranlar.
export function listPrimaryRoutes(role: Role | null, granted?: GrantedCodes) {
  return listWorkflowRoutes(role, granted).filter(route => route.category === null)
}

// Hasta profili menüde yer almaz; hasta aramasının kategorisinde gösterilir.
export function categoryOfPath(path: string) {
  const id = readPatientProfilePath(path) ? 'care' : workflowRoutes.find(route => route.path === path)?.category
  return navigationCategories.find(category => category.id === id)
}

export function homePath(role: Role): string {
  return '/home/' + role
}

// Bilinmeyen adresler ve başka bir rolün çalışma alanı varsayılan olarak kapalıdır.
export function canAccessRoute(path: string, role: Role | null, granted?: GrantedCodes): boolean {
  if (role === null || !roles.includes(role)) return path === '/login'
  if (path === homePath(role) || path === accountPasswordPath) return true
  const profile = readPatientProfilePath(path)
  if (profile) return hasPermission(role, 'viewPatientProfiles', granted)
    && (profile.mode === 'view' || hasPermission(role, 'editPatients', granted))
  return listWorkflowRoutes(role, granted).some(route => route.path === path)
}

// Doğrudan adres, gezinme geçmişi ve ekran koruması aynı izin denetimine başvurur.
export function resolvePath(path: string, role: Role | null, granted?: GrantedCodes): string {
  if (canAccessRoute(path, role, granted)) return path
  return role !== null && roles.includes(role) ? homePath(role) : '/login'
}
