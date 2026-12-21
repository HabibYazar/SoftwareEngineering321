import { hasPermission, type Permission } from './permissions.ts'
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
export const workflowRoutes = [
  {
    path: doctorsPath, permission: 'viewDoctors', icon: 'medical',
    label: 'Find a doctor', heading: 'Doctor directory', description: 'Browse doctors by department.',
  },
  {
    path: registrationPath, permission: 'registerPatients', icon: 'patient',
    label: 'Register a patient', heading: 'Patient registration',
    description: 'Enter a new patient’s details and relative contact.',
  },
  {
    path: patientSearchPath, permission: 'searchPatients', icon: 'search',
    label: 'Search patients', heading: 'Patient search', description: 'Find patients by national ID or name.',
  },
  {
    path: auditLogsPath, permission: 'viewAuditLogs', icon: 'archive',
    label: 'Audit logs', heading: 'Audit logs', description: 'Review recent audit events.',
  },
  {
    path: staffManagementPath, permission: 'manageDemoStaff', icon: 'staff',
    label: 'Staff management', heading: 'Staff management', description: 'Manage accounts, roles and departments.',
  },
  {
    path: appointmentsPath, permission: 'manageAppointments', icon: 'patient',
    label: 'Appointments', heading: 'Appointments', description: 'Book and manage patient appointments.',
  },
  {
    path: physicianSchedulePath, permission: 'viewOwnSchedule', icon: 'medical',
    label: 'Physician schedule', heading: 'Physician schedule', description: 'View appointments and open clinical records.',
  },
  {
    path: workingHoursPath, permission: 'manageWorkingHours', icon: 'staff',
    label: 'Doctor working hours', heading: 'Doctor working hours', description: 'Manage weekly schedules for doctors.',
  },
  {
    path: laboratoryPath, permission: 'enterLabResults', icon: 'medical',
    label: 'Laboratory worklist', heading: 'Laboratory worklist', description: 'Review requests and enter test results.',
  },
  {
    path: wardOccupancyPath, permission: 'viewWardDemo', icon: 'department',
    label: 'Ward occupancy', heading: 'Ward occupancy', description: 'Review bed availability by ward.',
  },
  {
    path: admissionsPath, permission: 'viewAdmissions', icon: 'patient',
    label: 'Admissions', heading: 'Admissions', description: 'Review inpatient admissions.',
  },
  {
    path: wardManagementPath, permission: 'manageWardStatus', icon: 'department',
    label: 'Ward and bed management', heading: 'Ward and bed management', description: 'Manage ward inventory and bed status.',
  },
  {
    path: bedCleaningPath, permission: 'completeBedCleaning', icon: 'department',
    label: 'Bed cleaning', heading: 'Bed cleaning', description: 'Review beds waiting for cleaning.',
  },
  {
    path: physicianShiftsPath, permission: 'managePhysicianShifts', icon: 'staff',
    label: 'Physician shifts', heading: 'Physician shifts', description: 'Plan day, night and on-call duty.',
  },
] as const satisfies readonly { path: string; permission: Permission; icon: 'medical' | 'patient' | 'search' | 'archive' | 'staff' | 'department';
  label: string; heading: string; description: string }[]

// Menü ve kartlara yalnızca geçerli oturumun açabileceği ekranlar gider.
export function listWorkflowRoutes(role: Role | null, directoryAccess?: boolean) {
  return workflowRoutes.filter(route => route.path === doctorsPath
    ? !!role && roles.includes(role) && (directoryAccess ?? canViewDoctors(role))
    : hasPermission(role,route.permission))
}

const administratorNavigation = [
  { label: 'Patients and care', paths: [registrationPath, patientSearchPath, appointmentsPath, physicianSchedulePath] },
  { label: 'Laboratory', paths: [laboratoryPath] },
  { label: 'Inpatient care', paths: [wardOccupancyPath, admissionsPath, wardManagementPath, bedCleaningPath] },
  { label: 'Staff and oversight', paths: [doctorsPath, staffManagementPath, workingHoursPath, physicianShiftsPath, auditLogsPath] },
]

export function listWorkflowGroups(role: Role | null, directoryAccess?: boolean) {
  const routes = listWorkflowRoutes(role, directoryAccess)
  if (role !== 'Administrator') return routes.length ? [{ label: 'Tools', routes }] : []
  return administratorNavigation.map(({ label, paths }) => ({
    label, routes: paths.flatMap(path => routes.filter(route => route.path === path)),
  }))
}

export function homePath(role: Role): string {
  return '/home/' + role
}

// Bilinmeyen adresler ve başka bir rolün çalışma alanı varsayılan olarak kapalıdır.
export function canAccessRoute(path: string, role: Role | null, directoryAccess?: boolean): boolean {
  if (role === null || !roles.includes(role)) return path === '/login'
  if (path === doctorsPath) return directoryAccess ?? canViewDoctors(role)
  if (path === homePath(role)) return true
  const profile = readPatientProfilePath(path)
  if (profile) return hasPermission(role, profile.mode === 'edit' ? 'editPatients' : 'viewPatientProfiles')
  const workflow = workflowRoutes.find(route => route.path === path)
  return workflow !== undefined && hasPermission(role, workflow.permission)
}

// Doğrudan adres, gezinme geçmişi ve ekran koruması aynı izin denetimine başvurur.
export function resolvePath(path: string, role: Role | null, directoryAccess?: boolean): string {
  if (canAccessRoute(path, role, directoryAccess)) return path
  return role !== null && roles.includes(role) ? homePath(role) : '/login'
}
