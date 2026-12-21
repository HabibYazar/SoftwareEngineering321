import { createAuthorizedRequest } from '../auth/authorizedRequest.ts'
import type { AuthSession } from '../auth/session'
import { roles, type Role } from '../auth/types.ts'
import { assertResponse, httpJson, httpResponse, jsonBody, listOf, object, pathId } from '../sprintWorkflows/http.ts'

export interface ApiAuditEntry {
  id: number; occurredAt: string; actor: string | null; actorRole: string | null; action: string
  category: string; result: string; entityType: string | null; entityId: string | null; source: string
}
export interface ApiAuditAction { code: string; category: string; description: string }
export interface ApiAuditPage { items: ApiAuditEntry[]; total: number; limit: number; offset: number }
export interface ApiAuditQuery { username?: string; action?: string; from?: string; to?: string; limit?: number; offset?: number }
export interface ApiAuditService {
  actions(signal?: AbortSignal): Promise<ApiAuditAction[]>
  search(query: ApiAuditQuery, signal?: AbortSignal): Promise<ApiAuditPage>
}

export interface ApiStaffAccount {
  id: string; staffMemberId: string; username: string; firstName: string; lastName: string
  title: string | null; displayName: string; role: Role; status: string; departmentId: string | null; version: number
}
export interface ApiDepartment { id: string; name: string }
export interface ApiPermission { code: string; module: string; story: string; description: string }
export interface ApiRoleGrants { role: Role; permissions: string[] }
export interface ApiRoleMatrix { permissions: ApiPermission[]; roles: ApiRoleGrants[] }
export interface ApiNewStaff { username: string; firstName: string; lastName: string; title: string; role: Role; password: string }
export interface ApiStaffChanges { username?: string; firstName: string; lastName: string; title: string; role: Role; version: number }
export interface ApiStaffService {
  list(signal?: AbortSignal): Promise<ApiStaffAccount[]>
  departments(signal?: AbortSignal): Promise<ApiDepartment[]>
  matrix(signal?: AbortSignal): Promise<ApiRoleMatrix>
  create(input: ApiNewStaff, signal?: AbortSignal): Promise<ApiStaffAccount>
  update(id: string, input: ApiStaffChanges, signal?: AbortSignal): Promise<ApiStaffAccount>
  setActive(id: string, active: boolean, signal?: AbortSignal): Promise<ApiStaffAccount>
  resetPassword(id: string, password: string, signal?: AbortSignal): Promise<void>
  assignDepartment(id: string, departmentId: string | null, signal?: AbortSignal): Promise<ApiStaffAccount>
  createDepartment(name: string, signal?: AbortSignal): Promise<ApiDepartment>
  setRolePermission(role: Role, code: string, granted: boolean, signal?: AbortSignal): Promise<void>
}

const string = (value: unknown): value is string => typeof value === 'string'
const role = (value: unknown): value is Role => roles.some(item => item === value)
const staffRow = (value: unknown): value is ApiStaffAccount => object(value)
  && string(value.id) && string(value.staffMemberId) && string(value.username)
  && string(value.firstName) && string(value.lastName) && (value.title === null || string(value.title))
  && string(value.displayName) && role(value.role) && string(value.status)
  && (value.departmentId === null || string(value.departmentId)) && Number.isSafeInteger(value.version)
const department = (value: unknown): value is ApiDepartment => object(value) && string(value.id) && string(value.name)
const permission = (value: unknown): value is ApiPermission => object(value)
  && string(value.code) && string(value.module) && string(value.story) && string(value.description)
const grants = (value: unknown): value is ApiRoleGrants => object(value) && role(value.role)
  && Array.isArray(value.permissions) && value.permissions.every(string)
const auditAction = (value: unknown): value is ApiAuditAction => object(value)
  && string(value.code) && string(value.category) && string(value.description)
const auditEntry = (value: unknown): value is ApiAuditEntry => object(value)
  && Number.isSafeInteger(value.id) && string(value.occurredAt) && (value.actor === null || string(value.actor))
  && (value.actorRole === null || string(value.actorRole)) && string(value.action) && string(value.category)
  && string(value.result) && (value.entityType === null || string(value.entityType))
  && (value.entityId === null || string(value.entityId)) && string(value.source)

// Permissions are checked by createAuthorizedRequest and re-checked by Spring Security and PostgreSQL.
// These clients never fall back to synthetic data if the real API fails.
export function createHttpAdminServices(session: AuthSession): { apiAudit: ApiAuditService; apiStaff: ApiStaffService } {
  const audit = createAuthorizedRequest(session, 'viewAuditLogs')
  const staff = createAuthorizedRequest(session, 'manageDemoStaff')
  const departments = createAuthorizedRequest(session, 'manageDepartments')
  const matrix = createAuthorizedRequest(session, 'manageRolePermissions')
  const directory = createAuthorizedRequest(session, 'viewDoctors')

  async function staffResult(path: string, init?: RequestInit, request = staff) {
    const item = await httpJson(request, path, init)
    assertResponse(staffRow(item))
    return item
  }
  return {
    apiAudit: {
      async actions(signal) { return listOf(await httpJson(audit, '/audit-actions', { signal }), auditAction) },
      async search(query, signal) {
        const params = new URLSearchParams()
        for (const field of ['username', 'action', 'from', 'to', 'limit', 'offset'] as const) {
          const value = query[field]
          if (value !== undefined && value !== '') params.set(field, String(value))
        }
        const result = await httpJson(audit, '/audit-events?' + params.toString(), { signal })
        assertResponse(object(result) && Number.isSafeInteger(result.total)
          && Number.isSafeInteger(result.limit) && Number.isSafeInteger(result.offset))
        return { items: listOf(result.items, auditEntry), total: result.total as number,
          limit: result.limit as number, offset: result.offset as number }
      },
    },
    apiStaff: {
      async list(signal) { return listOf(await httpJson(staff, '/staff-accounts', { signal }), staffRow) },
      async departments(signal) { return listOf(await httpJson(directory, '/departments', { signal }), department) },
      async matrix(signal) {
        const result = await httpJson(matrix, '/role-permissions', { signal })
        assertResponse(object(result))
        return { permissions: listOf(result.permissions, permission), roles: listOf(result.roles, grants) }
      },
      create(input, signal) { return staffResult('/staff-accounts', { signal, method: 'POST', ...jsonBody(input) }) },
      async update(id, input, signal) {
        const saved = await staffResult('/staff-accounts/' + pathId(id), { signal, method: 'PUT', ...jsonBody(input) })
        assertResponse(saved.id === id)
        return saved
      },
      setActive(id, active, signal) { return staffResult('/staff-accounts/' + pathId(id) + (active ? '/activate' : '/deactivate'), { signal, method: 'POST' }) },
      async resetPassword(id, password, signal) {
        await httpResponse(staff, '/staff-accounts/' + pathId(id) + '/password', { signal, method: 'PUT', ...jsonBody({ password }) })
      },
      assignDepartment(id, departmentId, signal) { return staffResult('/staff-accounts/' + pathId(id) + '/department', {
        signal, method: 'PUT', ...jsonBody({ departmentId: departmentId ? pathId(departmentId) : null }),
      }, departments) },
      async createDepartment(name, signal) {
        const item = await httpJson(departments, '/departments', { signal, method: 'POST', ...jsonBody({ name }) })
        assertResponse(department(item))
        return item
      },
      async setRolePermission(targetRole, code, granted, signal) {
        // Never accept arbitrary code as a path segment from the UI.
        assertResponse(/^[A-Z][A-Z0-9_]+$/.test(code) && role(targetRole))
        await httpResponse(matrix, '/role-permissions/' + encodeURIComponent(targetRole) + '/' + code,
          { signal, method: granted ? 'PUT' : 'DELETE' })
      },
    },
  }
}
