import { isPhysicianRole, roles, type Role } from '../../auth/types.ts'
import { renameDemoLogin } from '../../auth/mockAuthService.ts'
import { normalizeUsername, usernameHint, validUsername } from '../../auth/username.ts'
import { DemoStaffError, demoPermissions, isOwnStaffAccount, type DemoPermission, type DemoStaff, type StaffManagementService } from './model.ts'

const departmentSeed = [
  { id: 'demo-dept-cardiology', name: 'Cardiology' },
  { id: 'demo-dept-emergency', name: 'Emergency' },
  { id: 'demo-dept-pediatrics', name: 'Pediatrics' },
]
const seed: DemoStaff[] = [
  { id: 'demo-admin', username: 'admin.demo', displayName: 'Demo Administrator', role: 'Administrator', active: true, departmentIds: [] },
  { id: 'demo-backup-admin', username: 'backup-admin.demo', displayName: 'Backup Demo Administrator', role: 'Administrator', active: true, departmentIds: [] },
  { id: 'demo-reception', username: 'reception.demo', displayName: 'Demo Receptionist', role: 'Receptionist', active: true, departmentIds: [] },
  { id: 'demo-physician', username: 'doctor.demo', displayName: 'Dr. Demo Rowan', role: 'Physician', active: true, departmentIds: ['demo-dept-cardiology'] },
]

// Only a rename of a seeded login changes its in-memory sign-in name. Roles, passwords and expiry stay separate.
export function createMockStaffManagementService(currentUsername: () => string | null = () => 'admin.demo'): StaffManagementService {
  const staff = new Map(seed.map(person => [person.id, structuredClone(person)]))
  const departments = structuredClone(departmentSeed)
  const rolePermissions = Object.fromEntries(roles.map(role => [role, [] as DemoPermission[]])) as Record<Role, DemoPermission[]>
  rolePermissions.Administrator = Object.keys(demoPermissions) as DemoPermission[]
  rolePermissions.Receptionist = ['registerPatients', 'searchPatients']
  rolePermissions.Physician = ['searchPatients']
  rolePermissions.Doctor = [...rolePermissions.Physician]
  let ownId: string | undefined

  function get(id: string) {
    const person = staff.get(id)
    if (!person) throw new DemoStaffError('Demo staff account not found.')
    return person
  }

  // Son etkin yönetici kontrolü servis katmanında da çalışır, böylece arayüz denetimi atlanamaz.
  function protectAdministrator(person: DemoStaff) {
    if (person.role === 'Administrator' && person.active
      && !Array.from(staff.values()).some(other => other.id !== person.id && other.role === 'Administrator' && other.active)) {
      throw new DemoStaffError('At least one active demo Administrator is required.')
    }
    if (person.id === ownId || isOwnStaffAccount(currentUsername(), person.username)) {
      throw new DemoStaffError('The signed-in demo Administrator must stay active and retain their role.')
    }
  }

  function requireAdministrator() {
    const username = currentUsername()
    if (!username) throw new DemoStaffError('Sign in as a demo Administrator to manage staff.')
    ownId = [...staff.values()].find(person => isOwnStaffAccount(username, person.username))?.id ?? ownId
  }

  return {
    async list(signal) {
      signal?.throwIfAborted()
      return structuredClone({ staff: [...staff.values()], departments, rolePermissions })
    },
    async save(input, id) {
      requireAdministrator()
      const current = id ? get(id) : undefined
      const username = normalizeUsername(input.username)
      const displayName = input.displayName.trim()
      if (!validUsername.test(username)) throw new DemoStaffError(usernameHint)
      if (!displayName || displayName.length > 100 || !roles.includes(input.role)) throw new DemoStaffError('Enter a name and a valid staff role.')
      if ([...staff.values()].some(person => person.id !== id && person.username === username)) {
        throw new DemoStaffError('That demo username already exists.')
      }
      if (current?.role === 'Administrator' && input.role !== 'Administrator') protectAdministrator(current)
      if (!renameDemoLogin(current?.username, username)) throw new DemoStaffError('That demo username already exists.')
      const person: DemoStaff = {
        id: current?.id ?? crypto.randomUUID(), username, displayName, role: input.role,
        active: current?.active ?? true,
        departmentIds: isPhysicianRole(input.role) ? current?.departmentIds ?? [] : [],
      }
      staff.set(person.id, person)
    },
    async setActive(id, active) {
      requireAdministrator()
      const person = get(id)
      if (!active) protectAdministrator(person)
      staff.set(id, { ...person, active })
    },
    async requestPasswordReset(id) {
      requireAdministrator()
      if (!get(id).active) throw new DemoStaffError('Activate this demo account before requesting a reset.')
      // Gösterim isteği parola oluşturmaz ve gerçek bir bildirim göndermez.
    },
    async setPermission(role, permission, enabled) {
      requireAdministrator()
      if (!roles.includes(role) || !Object.hasOwn(demoPermissions, permission)) throw new DemoStaffError('Invalid demo permission.')
      if (role === 'Administrator') {
        if (!enabled) throw new DemoStaffError('Administrator permissions are locked in the demo.')
        return
      }
      const current = rolePermissions[role].filter(item => item !== permission)
      rolePermissions[role] = enabled ? [...current, permission] : current
    },
    async setAssignment(id, departmentId, assigned) {
      requireAdministrator()
      const person = get(id)
      if (!isPhysicianRole(person.role) || !departments.some(department => department.id === departmentId)) {
        throw new DemoStaffError('Choose a demo physician and a listed department.')
      }
      const current = person.departmentIds.filter(item => item !== departmentId)
      staff.set(id, { ...person, departmentIds: assigned ? [...current, departmentId] : current })
    },
    async addDepartment(value) {
      requireAdministrator()
      const name = value.trim()
      if (!name || name.length > 100) throw new DemoStaffError('Enter a department name of 1–100 characters.')
      if (departments.some(department => department.name.toLowerCase() === name.toLowerCase())) {
        throw new DemoStaffError('That demo department already exists.')
      }
      // Yeni bölüm ve atamalar yalnızca bu yönetim demosuna aittir.
      departments.push({ id: 'demo-' + crypto.randomUUID(), name })
    },
  }
}
