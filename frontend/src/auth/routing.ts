import { hasPermission, type GrantedCodes, type Permission } from './permissions.ts'
import { roles, type Role } from './types.ts'
import { isPatientId } from '../patients/validation.ts'

export const roleLabels: Record<Role, string> = {
  Administrator: 'Administrator', Receptionist: 'Receptionist', Physician: 'Physician', Nurse: 'Nurse',
  PatientCareAssistant: 'Patient Care Assistant', LabTechnician: 'Lab Technician', CleaningStaff: 'Cleaning Staff', Doctor: 'Doctor',
}

export const doctorsPath = '/doctors'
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

// Yan menü, ana sayfa kartları ve rota denetimi aynı ekran tanımlarını kullanır.
// opens: bu izinlerden biri ekranı menüye getirir. needs: ekranın çalışması için hepsi gerekir;
// eksikse ekran yerine hangi iznin gerektiği gösterilir.
export const workflowRoutes = [
  {
    path: doctorsPath, opens: ['viewDoctors'], needs: [], icon: 'medical',
    label: 'Find a doctor', heading: 'Doctor directory', description: 'Browse doctors by department.',
  },
  {
    path: registrationPath, opens: ['registerPatients'], needs: [], icon: 'patient',
    label: 'Register a patient', heading: 'Patient registration',
    description: 'Enter a new patient’s details and relative contact.',
  },
  {
    path: patientSearchPath, opens: ['searchPatients', 'editPatients', 'viewClinicalHistory', 'editClinicalRecords'], needs: ['searchPatients'], icon: 'search',
    label: 'Search patients', heading: 'Patient search', description: 'Find patients by national ID or name.',
  },
  {
    path: auditLogsPath, opens: ['viewAuditLogs'], needs: [], icon: 'archive',
    label: 'Audit logs', heading: 'Audit logs', description: 'Review recent audit events.',
  },
  {
    path: staffManagementPath, opens: ['manageDemoStaff', 'manageDepartments', 'manageRolePermissions'], needs: [], icon: 'staff',
    label: 'Staff management', heading: 'Staff management', description: 'Manage accounts, roles and departments.',
  },
  {
    path: appointmentsPath, opens: ['manageAppointments', 'checkInPatients'], needs: ['viewDoctors'], icon: 'patient',
    label: 'Appointments', heading: 'Appointments', description: 'Book and manage patient appointments.',
  },
  {
    path: physicianSchedulePath, opens: ['viewOwnSchedule', 'manageExaminations', 'editClinicalNote'], needs: ['viewOwnSchedule'], icon: 'medical',
    label: 'Physician schedule', heading: 'Physician schedule', description: 'View appointments and open clinical records.',
  },
  {
    path: workingHoursPath, opens: ['manageWorkingHours'], needs: ['viewDoctors'], icon: 'staff',
    label: 'Doctor working hours', heading: 'Doctor working hours', description: 'Manage weekly schedules for doctors.',
  },
  {
    path: laboratoryPath, opens: ['enterLabResults'], needs: [], icon: 'medical',
    label: 'Laboratory worklist', heading: 'Laboratory worklist', description: 'Review requests and enter test results.',
  },
  {
    path: wardOccupancyPath, opens: ['viewWardDemo'], needs: [], icon: 'department',
    label: 'Ward occupancy', heading: 'Ward occupancy', description: 'Review bed availability by ward.',
  },
  {
    path: admissionsPath, opens: ['viewAdmissions', 'manageAdmissions'], needs: ['viewAdmissions'], icon: 'patient',
    label: 'Admissions', heading: 'Admissions', description: 'Review inpatient admissions.',
  },
  {
    path: wardManagementPath, opens: ['manageWardStatus', 'manageWardInventory'], needs: ['readWards'], icon: 'department',
    label: 'Ward and bed management', heading: 'Ward and bed management', description: 'Manage ward inventory and bed status.',
  },
  {
    path: bedCleaningPath, opens: ['completeBedCleaning'], needs: [], icon: 'department',
    label: 'Bed cleaning', heading: 'Bed cleaning', description: 'Review beds waiting for cleaning.',
  },
  {
    path: physicianShiftsPath, opens: ['managePhysicianShifts'], needs: ['viewDoctors'], icon: 'staff',
    label: 'Physician shifts', heading: 'Physician shifts', description: 'Plan day, night and on-call duty.',
  },
] as const satisfies readonly { path: string; opens: readonly Permission[]; needs: readonly Permission[]; icon: 'medical' | 'patient' | 'search' | 'archive' | 'staff' | 'department';
  label: string; heading: string; description: string }[]

// Menü ve kartlara yalnızca geçerli oturumun açabileceği ekranlar gider.
export function listWorkflowRoutes(role: Role | null, granted?: GrantedCodes) {
  return workflowRoutes.filter(route => route.opens.some(permission => hasPermission(role, permission, granted)))
}

export function missingForRoute(path: string, role: Role | null, granted?: GrantedCodes): Permission[] {
  const needs: readonly Permission[] = workflowRoutes.find(route => route.path === path)?.needs ?? []
  return needs.filter(permission => !hasPermission(role, permission, granted))
}

const administratorNavigation = [
  { label: 'Patients and care', paths: [registrationPath, patientSearchPath, appointmentsPath, physicianSchedulePath] },
  { label: 'Laboratory', paths: [laboratoryPath] },
  { label: 'Inpatient care', paths: [wardOccupancyPath, admissionsPath, wardManagementPath, bedCleaningPath] },
  { label: 'Staff and oversight', paths: [doctorsPath, staffManagementPath, workingHoursPath, physicianShiftsPath, auditLogsPath] },
]

export function listWorkflowGroups(role: Role | null, granted?: GrantedCodes) {
  const routes = listWorkflowRoutes(role, granted)
  if (role !== 'Administrator') return routes.length ? [{ label: 'Tools', routes }] : []
  return administratorNavigation.map(({ label, paths }) => ({
    label, routes: paths.flatMap(path => routes.filter(route => route.path === path)),
  }))
}

export function homePath(role: Role): string {
  return '/home/' + role
}

// Bilinmeyen adresler ve başka bir rolün çalışma alanı varsayılan olarak kapalıdır.
export function canAccessRoute(path: string, role: Role | null, granted?: GrantedCodes): boolean {
  if (role === null || !roles.includes(role)) return path === '/login'
  if (path === homePath(role)) return true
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
