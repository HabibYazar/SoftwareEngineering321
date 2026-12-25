import { roleLabels } from '../../auth/routing.ts'
import { permissionNames } from '../../auth/permissions.ts'
import { t } from '../../i18n/language.ts'
import type { ApiAuditFilters, AuditResult, AuditSortColumn } from '../httpAdminService.ts'

export const auditResults: Record<AuditResult, { label: string; color: string }> = {
  SUCCESS: { label: 'Success', color: 'var(--status-completed)' },
  FAILURE: { label: 'Failure', color: 'var(--status-active)' },
  DENIED: { label: 'Denied', color: 'var(--status-occupied)' },
}
export const auditResultLabel = (value: string) => Object.hasOwn(auditResults, value) ? t(auditResults[value as AuditResult].label) : words(value)

// Kendiliğinden okunur olmayan kod ve alan adları.
const names: Record<string, string> = {
  AUTH: 'Sign-in', UI: 'Interface', id: 'Record ID', ip: 'IP address', sha256: 'File checksum (SHA-256)', file_sha256: 'File checksum (SHA-256)',
  missingPermission: 'Missing permission', method: 'HTTP method', path: 'Request path',
  actorUserId: 'User account ID', accountId: 'User account ID', fileBytes: 'File size (bytes)', contentBytes: 'Content size (bytes)',
}

/** SUNUCU_KODU → "Sunucu kodu"; kod adları ekranda okunur metne çevrilir. */
export function words(code: string) {
  if (Object.hasOwn(names, code)) return t(names[code])
  const text = code.replaceAll('_', ' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()
  return t(text.slice(0, 1).toUpperCase() + text.slice(1))
}

/** Alan adı. Raporun başlığı ile kişinin unvanı aynı sütun adını taşır. */
export const fieldName = (field: string, entityType?: string | null) => field === 'title' && entityType === 'MEDICAL_REPORT' ? t('Title|report') : words(field)

// Değeri sabit bir kod listesinden gelen alanlar. Ad, kimlik, dosya özeti ve serbest metin buraya girmez, olduğu gibi gösterilir.
const statuses = { SCHEDULED: 'Scheduled', WAITING: 'Waiting', IN_EXAMINATION: 'In Examination', CANCELLED: 'Cancelled', COMPLETED: 'Completed', NO_SHOW: 'No-show',
  REQUESTED: 'Requested', ACTIVE: 'Active', DEACTIVATED: 'Deactivated', AVAILABLE: 'Available|bed', OCCUPIED: 'Occupied', CLEANING: 'Cleaning', OUT_OF_SERVICE: 'Out of Service' }
const codes: Record<string, Record<string, string>> = {
  status: statuses,
  reason: { BAD_CREDENTIALS: 'Wrong password', UNKNOWN_ACCOUNT: 'Unknown account', ACCOUNT_DEACTIVATED: 'The account is deactivated',
    NOT_ASSIGNED_PHYSICIAN: 'Not the assigned physician', PASSWORD_CHANGE_REQUIRED: 'Password change required' },
  revoke_reason: { LOGOUT: 'Signed out', ADMIN_REVOKED: 'Ended by an administrator' },
  purpose: { LIST: 'Event list', DETAIL: 'Event details', EXPORT: 'Export' },
  shift_type: { DAY: 'Day', NIGHT: 'Night', ON_CALL: 'On-call' },
  result_flag: { LOW: 'Low', NORMAL: 'Normal', HIGH: 'High' },
  condition_level: { MILD: 'Mild', MODERATE: 'Moderate', ADVANCED: 'Advanced' },
  role: roleLabels, actorRole: roleLabels, permission: permissionNames, missingPermission: permissionNames,
}
const codeFields = new Set(['action', 'category', 'entityType'])

/** Kayıttaki kodun ekrandaki karşılığı. Bilinmeyen değer değiştirilmez; veri ve istekler her zaman özgün kodu taşır. */
export function fieldValue(field: string, value: string) {
  if (value === 'true' || value === 'false') return value === 'true' ? t('Yes') : t('No')
  if (field === 'result') return auditResultLabel(value)
  if (codeFields.has(field)) return words(value)
  const known = Object.hasOwn(codes, field) ? codes[field] : undefined
  return known && Object.hasOwn(known, value) ? t(known[value]) : value
}

export type AuditFilters = Required<ApiAuditFilters>
export const noAuditFilters: AuditFilters = { username: '', role: '', action: '', module: '', entityType: '', result: '', query: '', from: '', to: '' }
export const auditFilterLabels: Record<keyof AuditFilters, string> = {
  query: 'Keyword', username: 'User', role: 'Role', module: 'Module', action: 'Action', entityType: 'Entity type', result: 'Status', from: 'From', to: 'To',
}
export const defaultSort = { column: 'occurredAt' as AuditSortColumn, descending: true }
export const defaultPageSize = 20
/** Sunucunun tek istekte kabul ettiği en çok seçili kayıt. */
export const maxSelected = 200

export const trimmed = (filters: AuditFilters): AuditFilters => ({ ...filters, username: filters.username.trim(), query: filters.query.trim() })
export const rangeProblem = ({ from, to }: AuditFilters) => from && to && from > to ? t('The end date must be on or after the start date.') : ''
