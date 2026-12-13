import type { AuthSession } from '../auth/session'
import { createHttpAdminServices, type ApiAuditService, type ApiStaffService } from './httpAdminService'
import type { AuditService } from './audit/model'
import type { StaffManagementService } from './staff/model'

export interface AdminServices {
  audit: AuditService | null
  staffManagement: StaffManagementService | null
  apiAudit: ApiAuditService | null
  apiStaff: ApiStaffService | null
}

export async function createAdminServices(session: AuthSession): Promise<AdminServices> {
  const [auditModule, staffModule] = await Promise.all([
    import.meta.env.DEV && import.meta.env.VITE_ADMIN_AUDIT_MOCK === 'true' ? import('./audit/mockAuditService') : null,
    import.meta.env.DEV && import.meta.env.VITE_ADMIN_STAFF_MOCK === 'true' ? import('./staff/mockStaffManagementService') : null,
  ])
  // The production frontend always uses real backend clients, never synthetic fallbacks.
  const http = createHttpAdminServices(session)
  return {
    audit: auditModule?.createMockAuditService() ?? null,
    staffManagement: staffModule?.createMockStaffManagementService() ?? null,
    apiAudit: auditModule ? null : http.apiAudit,
    apiStaff: staffModule ? null : http.apiStaff,
  }
}
