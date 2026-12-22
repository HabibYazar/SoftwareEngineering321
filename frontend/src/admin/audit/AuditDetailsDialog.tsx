import { useCallback } from 'react'
import { Dialog } from '../../components/Dialog'
import { formatTimestamp } from '../../components/time'
import { Alert, Button } from '../../components/ui'
import { useResource } from '../../components/useResource'
import { workflowMessage } from '../../sprintWorkflows/http'
import type { ApiAuditChange, ApiAuditDetails, ApiAuditService } from '../httpAdminService'
import { words } from './auditModel'
import { AuditResultLabel } from './HttpAuditLogsPage'

export function AuditDetailsDialog({ service, id, roleName, onClose }: {
  service: ApiAuditService; id: number; roleName: (role: string) => string; onClose: () => void
}) {
  const load = useCallback((signal: AbortSignal) => service.details(id, signal), [service, id])
  const { state, retry } = useResource(load)
  return <Dialog className="app-drawer audit-drawer" title="Audit Event" description={'Event ' + id} onClose={onClose}>
    {state.status === 'loading' && <p className="resource-loading" role="status">Loading event details…</p>}
    {state.status === 'error' && <div className="admin-feedback"><Alert tone="error">{workflowMessage(state.error)}</Alert>
      <Button variant="secondary" onClick={retry}>Try again</Button></div>}
    {state.status === 'success' && <Details event={state.data} roleName={roleName} />}
  </Dialog>
}

const hidden = <span className="audit-hidden">Hidden</span>
const value = (change: ApiAuditChange, text?: string | null) => change.masked ? hidden : text === null || text === undefined || text === '' ? <span className="muted">Empty</span> : text

function Details({ event, roleName }: { event: ApiAuditDetails; roleName: (role: string) => string }) {
  const masked = event.changes.some(item => item.masked) || event.information.some(item => item.masked)
  return <>
    <dl className="detail-list">
      <dt>Log ID</dt><dd>{event.id}</dd>
      <dt>Timestamp</dt><dd><time dateTime={event.occurredAt}>{formatTimestamp(event.occurredAt)}</time></dd>
      <dt>User</dt><dd>{event.actor ?? 'System'}</dd>
      <dt>User role</dt><dd>{event.actorRole ? roleName(event.actorRole) : '–'}</dd>
      <dt>Action</dt><dd>{event.description ?? words(event.action)}<br /><code>{event.action}</code></dd>
      <dt>Module</dt><dd>{words(event.category)}</dd>
      <dt>Entity</dt><dd>{event.entityType ? words(event.entityType) : '–'}</dd>
      <dt>Entity ID</dt><dd>{event.entityId ? <code>{event.entityId}</code> : '–'}</dd>
      <dt>Status</dt><dd><AuditResultLabel value={event.result} /></dd>
      <dt>Source</dt><dd>{words(event.source)}</dd>
    </dl>
    {event.changes.length > 0 && <><h3>Changes</h3>
      <div className="table-scroll" role="region" aria-label="Changed values" tabIndex={0}><table className="data-table audit-diff">
        <thead><tr><th scope="col">Changed Field</th><th scope="col">Previous Value</th><th scope="col">Updated Value</th></tr></thead>
        <tbody>{event.changes.map(change => <tr key={change.field}><th scope="row">{words(change.field)}</th>
          <td data-side="before">{value(change, change.before)}</td><td data-side="after">{value(change, change.after)}</td></tr>)}</tbody></table></div></>}
    {event.fields.length > 0 && <><h3>Recorded Fields</h3>
      <ul className="department-names">{event.fields.map(field => <li key={field}><span className="status-chip">{words(field)}</span></li>)}</ul></>}
    {event.information.length > 0 && <><h3>{event.result === 'SUCCESS' ? 'Additional Information' : 'Error Details'}</h3>
      <dl className="detail-list">{event.information.map(item => <div key={item.name} className="detail-row"><dt>{words(item.name)}</dt><dd>{item.masked ? hidden : item.value ?? '–'}</dd></div>)}</dl></>}
    {!event.changes.length && !event.fields.length && !event.information.length && <p className="muted">No field changes were recorded for this event.</p>}
    <p className="field-hint">{masked && 'Patient, contact and security values are hidden. '}HTTP method, endpoint and correlation ID are not part of the audit log.</p>
  </>
}
