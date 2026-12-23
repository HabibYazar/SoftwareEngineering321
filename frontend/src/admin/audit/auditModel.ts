import { t } from '../../i18n/language.ts'
import type { ApiAuditFilters, AuditResult, AuditSortColumn } from '../httpAdminService.ts'

export const auditResults: Record<AuditResult, { label: string; color: string }> = {
  SUCCESS: { label: 'Success', color: 'var(--status-completed)' },
  FAILURE: { label: 'Failure', color: 'var(--status-active)' },
  DENIED: { label: 'Denied', color: 'var(--status-occupied)' },
}
export const auditResultLabel = (value: string) => Object.hasOwn(auditResults, value) ? t(auditResults[value as AuditResult].label) : words(value)

/** SUNUCU_KODU → "Sunucu kodu"; kod adları ekranda okunur metne çevrilir. */
export function words(code: string) {
  const text = code.replaceAll('_', ' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()
  return t(text.slice(0, 1).toUpperCase() + text.slice(1))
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
