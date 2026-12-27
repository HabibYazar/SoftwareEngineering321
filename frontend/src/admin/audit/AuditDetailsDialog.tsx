import { t } from '../../i18n/language'
import { useCallback } from 'react'
import { Dialog } from '../../components/Dialog'
import { formatTimestamp } from '../../components/time'
import { Alert, Button } from '../../components/ui'
import { useResource } from '../../components/useResource'
import { workflowMessage } from '../../sprintWorkflows/http'
import type { ApiAuditChange, ApiAuditDetails, ApiAuditService } from '../httpAdminService'
import { fieldName, fieldValue, words } from './auditModel'
import { AuditResultLabel } from './HttpAuditLogsPage'

export function AuditDetailsDialog({ service, id, roleName, onClose }: {
  service: ApiAuditService; id: number; roleName: (role: string) => string; onClose: () => void
}) {
  const load = useCallback((signal: AbortSignal) => service.details(id, signal), [service, id])
  const { state, retry } = useResource(load)
  return <Dialog className="app-drawer audit-drawer" title={t('Audit Event')} description={t('Event {0}', id)} onClose={onClose}>
    {state.status === 'loading' && <p className="resource-loading" role="status">{t('Loading event details…')}</p>}
    {state.status === 'error' && <div className="admin-feedback"><Alert tone="error">{workflowMessage(state.error)}</Alert>
      <Button variant="secondary" onClick={retry}>{t('Try again')}</Button></div>}
    {state.status === 'success' && <Details event={state.data} roleName={roleName} />}
  </Dialog>
}

const hidden = () => <span className="audit-hidden">{t('Hidden')}</span>
const value = (change: ApiAuditChange, text?: string | null) => change.masked ? hidden() : text === null || text === undefined || text === '' ? <span className="muted">{t('Empty')}</span> : fieldValue(change.field, text)

function Details({ event, roleName }: { event: ApiAuditDetails; roleName: (role: string) => string }) {
  const masked = event.changes.some(item => item.masked) || event.information.some(item => item.masked)
  return <>
    <dl className="detail-list">
      <dt>{t('Log ID')}</dt><dd>{event.id}</dd>
      <dt>{t('Timestamp')}</dt><dd><time dateTime={event.occurredAt}>{formatTimestamp(event.occurredAt)}</time></dd>
      <dt>{t('User')}</dt><dd>{event.actor ?? t('System')}</dd>
      <dt>{t('User role')}</dt><dd>{event.actorRole ? roleName(event.actorRole) : '–'}</dd>
      <dt>{t('Action')}</dt><dd>{t(event.description ?? words(event.action))}</dd>
      <dt>{t('Module')}</dt><dd>{words(event.category)}</dd>
      <dt>{t('Entity')}</dt><dd>{event.entityType ? words(event.entityType) : '–'}</dd>
      <dt>{t('Entity ID')}</dt><dd>{event.entityId ? <code>{event.entityId}</code> : '–'}</dd>
      <dt>{t('Status')}</dt><dd><AuditResultLabel value={event.result} /></dd>
      <dt>{t('Source')}</dt><dd>{words(event.source)}</dd>
    </dl>
    {event.changes.length > 0 && <><h3>{t('Changes')}</h3>
      <div className="table-scroll" role="region" aria-label={t('Changed values')} tabIndex={0}><table className="data-table audit-diff">
        <thead><tr><th scope="col">{t('Changed Field')}</th><th scope="col">{t('Previous Value')}</th><th scope="col">{t('Updated Value')}</th></tr></thead>
        <tbody>{event.changes.map(change => <tr key={change.field}><th scope="row">{fieldName(change.field, event.entityType)}</th>
          <td data-side="before">{value(change, change.before)}</td><td data-side="after">{value(change, change.after)}</td></tr>)}</tbody></table></div></>}
    {event.fields.length > 0 && <><h3>{t('Recorded Fields')}</h3>
      <ul className="department-names">{event.fields.map(field => <li key={field}><span className="status-chip">{fieldName(field, event.entityType)}</span></li>)}</ul></>}
    {event.information.length > 0 && <><h3>{event.result === 'SUCCESS' ? t('Additional Information') : t('Error Details')}</h3>
      <dl className="detail-list">{event.information.map(item => <div key={item.name} className="detail-row"><dt>{fieldName(item.name, event.entityType)}</dt><dd>{item.masked ? hidden() : item.value ? fieldValue(item.name, item.value) : '–'}</dd></div>)}</dl></>}
    {!event.changes.length && !event.fields.length && !event.information.length && <p className="muted">{t('No field changes were recorded for this event.')}</p>}
    {masked && <p className="field-hint">{t('Patient, contact and security values are hidden.')}</p>}
  </>
}
