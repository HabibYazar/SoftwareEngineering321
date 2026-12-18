import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { roleLabels } from '../auth/routing'
import { roles, type Role } from '../auth/types'
import { Alert, Button, Card, TextField } from '../components/ui'
import { useFeedback } from '../components/FeedbackProvider'
import { useReportRefresh, type RefreshReport } from '../components/refreshFeedback'
import { useResource } from '../components/useResource'
import { WorkflowError, workflowFieldMessage, workflowMessage } from '../sprintWorkflows/http'
import { useAction } from '../sprintWorkflows/ui'
import { isOwnStaffAccount } from './staff/model'
import type {
  ApiAuditAction, ApiAuditPage, ApiAuditQuery, ApiAuditService, ApiDepartment, ApiNewStaff,
  ApiRoleMatrix, ApiStaffAccount, ApiStaffService,
} from './httpAdminService'

const emptyAudit: ApiAuditQuery = { username: '', action: '', from: '', to: '', limit: 100, offset: 0 }

export function HttpAuditLogsPage({ service, refreshVersion, reportRefresh }: {
  service: ApiAuditService; refreshVersion: number; reportRefresh?: RefreshReport
}) {
  const [draft, setDraft] = useState<ApiAuditQuery>(emptyAudit)
  const [query, setQuery] = useState<ApiAuditQuery>(emptyAudit)
  const load = useCallback((signal: AbortSignal) => service.search(query, signal), [service, query])
  const { state, retry, lastSuccess } = useResource<ApiAuditPage>(load, refreshVersion)
  const page = lastSuccess?.data
  useReportRefresh(reportRefresh, refreshVersion, state.status)
  const [actions, setActions] = useState<ApiAuditAction[]>([])
  const [dateError, setDateError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    void service.actions(controller.signal).then(list => {
      if (!controller.signal.aborted) setActions(list)
    }).catch(() => {
      // The audit table still works even when the action catalogue is temporarily unavailable.
    })
    return () => controller.abort()
  }, [service])

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (draft.from && draft.to && draft.from > draft.to) {
      setDateError('The end date must be on or after the start date.')
      return
    }
    setDateError('')
    setQuery({ ...draft, offset: 0 })
  }

  return <section className="intro admin-page" aria-labelledby="page-title">
    <div className="page-heading"><h1 id="page-title">Audit logs</h1><p className="muted">Review recorded events in UTC.</p></div>
    <Card><form className="admin-filters" onSubmit={submit}>
      <TextField label="Username" value={draft.username ?? ''} onChange={event => setDraft({ ...draft, username: event.target.value })} />
      <div className="field"><label htmlFor="live-audit-action">Action</label><select id="live-audit-action" className="text-field"
        value={draft.action ?? ''} onChange={event => setDraft({ ...draft, action: event.target.value })}>
        <option value="">All actions</option>{actions.map(action => <option key={action.code} value={action.code}>{action.description}</option>)}
      </select></div>
      <TextField label="From (UTC)" type="date" value={draft.from ?? ''} onChange={event => setDraft({ ...draft, from: event.target.value })} />
      <TextField label="To (UTC)" type="date" value={draft.to ?? ''} onChange={event => setDraft({ ...draft, to: event.target.value })} />
      <div className="admin-actions"><Button type="submit">Search</Button><Button variant="secondary" onClick={() => {
        setDateError(''); setDraft(emptyAudit); setQuery({ ...emptyAudit })
      }}>Clear</Button></div>
    </form></Card>
    <Card>
      {dateError && <Alert tone="error">{dateError}</Alert>}
      {!dateError && state.status === 'loading' && <p className="resource-loading" role="status">Loading audit events…</p>}
      {!dateError && state.status === 'error' && <><Alert tone="error">{workflowMessage(state.error)}</Alert><Button onClick={retry}>Retry</Button></>}
      {!dateError && page && <>
        <p className="muted">{page.total} matching events. Showing {page.items.length} records.</p>
        <div className="table-scroll" role="region" aria-label="Audit events" tabIndex={0}>
          <table className="data-table audit-table"><thead><tr><th>UTC timestamp</th><th>Actor</th><th>Role</th><th>Action</th><th>Result</th><th>Target type</th></tr></thead>
            <tbody>{page.items.map(event => <tr key={event.id}>
              <td><time dateTime={event.occurredAt}>{new Date(event.occurredAt).toLocaleString('tr-TR', { timeZone: 'UTC' })}</time></td>
              <td>{event.actor ?? '—'}</td><td>{event.actorRole ?? '—'}</td><td>{event.action}</td><td>{event.result}</td><td>{event.entityType ?? '—'}</td>
            </tr>)}</tbody>
          </table>
        </div>
        {!page.items.length && <p role="status">No audit events found.</p>}
        <div className="admin-actions">
          <Button variant="secondary" disabled={state.status === 'loading' || !page.offset} onClick={() => {
            setQuery({ ...query, offset: Math.max(0, page.offset - page.limit) })
          }}>Previous</Button>
          <Button variant="secondary" disabled={state.status === 'loading' || page.offset + page.limit >= page.total} onClick={() => {
            setQuery({ ...query, offset: page.offset + page.limit })
          }}>Next</Button>
        </div>
      </>}
    </Card>
  </section>
}

type Snapshot = { accounts: ApiStaffAccount[]; departments: ApiDepartment[]; matrix: ApiRoleMatrix }
type StaffDraft = ApiNewStaff & { id?: string; version?: number }
const initialDraft: StaffDraft = { username: '', firstName: '', lastName: '', title: '', role: 'Receptionist', password: '' }

export function HttpStaffManagementPage({ service, username, refreshVersion, reportRefresh }: {
  service: ApiStaffService; username: string | null; refreshVersion: number; reportRefresh?: RefreshReport
}) {
  const [draft, setDraft] = useState<StaffDraft | null>(null)
  const [resetAccount, setResetAccount] = useState<ApiStaffAccount | null>(null)
  const [resetPassword, setResetPassword] = useState('')
  const [newDepartment, setNewDepartment] = useState('')
  const [departmentError, setDepartmentError] = useState('')
  const { confirm } = useFeedback()
  const action = useAction()
  const [filter, setFilter] = useState('')

  const load = useCallback(async (signal: AbortSignal): Promise<Snapshot> => {
    const [accounts, departments, matrix] = await Promise.all([service.list(signal), service.departments(signal), service.matrix(signal)])
    return { accounts, departments, matrix }
  }, [service])
  const { state, retry: refresh, lastSuccess } = useResource(load, refreshVersion)
  useReportRefresh(reportRefresh, refreshVersion, state.status)
  const busy = action.busy || state.status === 'loading'

  function operate(operation: (signal: AbortSignal) => Promise<unknown>, success: string, onFailure?: (error: unknown) => boolean) {
    return action.run(operation, () => { refresh(); return success }, onFailure)
  }

  function edit(account: ApiStaffAccount) {
    setDraft({ id: account.id, version: account.version, username: account.username, firstName: account.firstName,
      lastName: account.lastName, title: account.title ?? '', role: account.role, password: '' })
  }
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!draft || action.pending()) return
    const input = { ...draft, firstName: draft.firstName.trim(), lastName: draft.lastName.trim(), title: draft.title.trim() }
    if (draft.id) {
      const { id, version } = draft
      if (version === undefined) return
      void operate(signal => service.update(id, { firstName: input.firstName, lastName: input.lastName, title: input.title,
        role: input.role, version }, signal), 'Staff account updated.')
    } else {
      void operate(signal => service.create({ username: input.username.trim().toLowerCase(), firstName: input.firstName,
        lastName: input.lastName, title: input.title, role: input.role, password: input.password }, signal), 'Staff account created.')
    }
    // Passwords must not be retained in component state after submission.
    setDraft(null)
  }

  const data = lastSuccess?.data
  const canChangeAccountAccess = (accountUsername: string) =>
    username !== null && !isOwnStaffAccount(username, accountUsername)
  const lockRole = !!draft?.id && !canChangeAccountAccess(draft.username)
  const accounts = data?.accounts.filter(account => (account.displayName + ' ' + account.username).toLocaleLowerCase('tr-TR')
    .includes(filter.toLocaleLowerCase('tr-TR'))) ?? []
  return <section className="intro admin-page" aria-labelledby="page-title">
    <div className="page-heading"><h1 id="page-title">Staff management</h1>
      <p className="muted">Manage staff accounts, departments and role permissions.</p></div>
    {!username && <Alert>Sign in again to enable role changes and deactivation.</Alert>}
    {state.status === 'loading' && <p className="resource-loading" role="status">Loading staff accounts…</p>}
    {state.status === 'error' && <><Alert tone="error">{workflowMessage(state.error)}</Alert><Button onClick={refresh}>Retry</Button></>}
    {data && <>
      <Card>
        <div className="admin-heading-row"><h2>Staff accounts</h2><Button disabled={busy} onClick={() => setDraft({ ...initialDraft })}>Add staff</Button></div>
        <TextField label="Search staff" type="search" value={filter} onChange={event => setFilter(event.target.value)} />
        <div className="table-scroll" role="region" aria-label="Staff accounts" tabIndex={0}>
          <table className="data-table live-staff-table"><thead><tr><th>Name</th><th>Username</th><th>Role</th><th>Status</th><th>Department</th><th>Actions</th></tr></thead>
            <tbody>{accounts.map(account => <tr key={account.id}>
              <td>{account.displayName}</td><td>{account.username}</td><td>{roleLabels[account.role]}</td>
              <td><span className="status-chip" data-status={account.status === 'ACTIVE' ? 'Active' : 'Inactive'}>
                {account.status === 'ACTIVE' ? 'Active' : account.status === 'DEACTIVATED' ? 'Deactivated' : 'Unknown'}
              </span></td>
              <td>{account.role === 'Physician' ? <select className="text-field" aria-label={'Department for ' + account.username}
                value={account.departmentId ?? ''} disabled={busy} onChange={event => {
                  const id = event.target.value || null
                  confirm({ title: 'Update department assignment?', description: 'Apply this department assignment to ' + account.username + '.',
                    action: 'Update assignment' }, () => void operate(signal => service.assignDepartment(account.id, id, signal), 'Department assignment saved.'))
                }}><option value="">Unassigned</option>{data.departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select> : '—'}</td>
              <td><div className="admin-actions live-staff-actions">
                <Button variant="secondary" disabled={busy} onClick={() => edit(account)}>Edit</Button>
                {(account.status === 'DEACTIVATED' || (account.status === 'ACTIVE' && canChangeAccountAccess(account.username)))
                && <Button variant={account.status === 'ACTIVE' ? 'danger' : 'secondary'} disabled={busy}
                  onClick={() => {
                    const active = account.status !== 'ACTIVE'
                    const label = active ? 'Activate' : 'Deactivate'
                    confirm({ title: label + ' staff account?', description: label + ' ' + account.username + '.',
                      action: label, danger: !active }, () => void operate(signal => service.setActive(account.id, active, signal), 'Account status updated.'))
                  }}>{account.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}</Button>}
                <Button variant="tertiary" disabled={busy} onClick={() => { setResetAccount(account); setResetPassword('') }}>Reset password</Button>
              </div></td>
            </tr>)}</tbody>
          </table>
        </div>
        {!accounts.length && <p>No matching staff.</p>}
      </Card>
      {draft && <Card className="admin-edit-card">
        <h2>{draft.id ? 'Edit staff account' : 'Create staff account'}</h2>
        <form className="admin-filters" onSubmit={save} autoComplete="off">
          <TextField label="Username" required minLength={3} maxLength={50} pattern="[a-z0-9._-]+" disabled={busy || !!draft.id}
            value={draft.username} onChange={event => setDraft({ ...draft, username: event.target.value })} />
          <TextField label="First name" required maxLength={100} disabled={busy} value={draft.firstName}
            onChange={event => setDraft({ ...draft, firstName: event.target.value })} />
          <TextField label="Last name" required maxLength={100} disabled={busy} value={draft.lastName}
            onChange={event => setDraft({ ...draft, lastName: event.target.value })} />
          <TextField label="Title" maxLength={50} disabled={busy} value={draft.title}
            onChange={event => setDraft({ ...draft, title: event.target.value })} />
          <div className="field"><label htmlFor="real-staff-role">Role</label><select id="real-staff-role" className="text-field" value={draft.role}
            disabled={busy || lockRole} aria-describedby={lockRole ? 'real-staff-role-hint' : undefined}
            onChange={event => setDraft({ ...draft, role: event.target.value as Role })}>
            {roles.map(role => <option key={role} value={role}>{roleLabels[role]}</option>)}
          </select>{lockRole && <p className="field-hint" id="real-staff-role-hint">{username
            ? 'Your Administrator role is locked while signed in.' : 'Sign in again to enable role changes.'}</p>}</div>
          {!draft.id && <TextField label="Temporary password (12–72 bytes)" type="password" autoComplete="new-password"
            required minLength={12} maxLength={72} disabled={busy} value={draft.password}
            onChange={event => setDraft({ ...draft, password: event.target.value })} />}
          <div className="admin-actions"><Button type="submit" disabled={busy} loading={busy}>Save</Button>
            <Button variant="secondary" onClick={() => setDraft(null)}>Cancel</Button></div>
        </form>
      </Card>}
      {resetAccount && <Card>
        <h2>Set temporary password for {resetAccount.username}</h2>
        <p className="muted">This replaces the password and invalidates existing sessions. Never use real patient credentials.</p>
        <form className="admin-filters" onSubmit={event => {
          event.preventDefault()
          if (action.pending()) return
          confirm({ title: 'Replace this account password?', description: 'Confirm the temporary password and end existing sessions for ' + resetAccount.username + '.',
            action: 'Replace password', danger: true }, () => {
            const accountId = resetAccount.id, password = resetPassword
            setResetAccount(null); setResetPassword('')
            void operate(signal => service.resetPassword(accountId, password, signal), 'Password updated.')
          })
        }}>
          <TextField label="New temporary password" type="password" autoComplete="new-password" required minLength={12} maxLength={72}
            disabled={busy} value={resetPassword} onChange={event => setResetPassword(event.target.value)} />
          <div className="admin-actions"><Button type="submit" disabled={busy} loading={busy}>Reset password</Button>
            <Button variant="secondary" onClick={() => { setResetAccount(null); setResetPassword('') }}>Cancel</Button></div>
        </form>
      </Card>}
      <Card className="live-departments-card">
        <h2>Departments</h2>
        <form className="admin-filters live-department-form" onSubmit={event => {
          event.preventDefault()
          const name = newDepartment.trim().replace(/\s+/g, ' ')
          if (!name) { setDepartmentError('Enter a department name.'); return }
          if (data.departments.some(item => item.name.toLowerCase() === name.toLowerCase())) {
            setDepartmentError('A department with this name already exists.')
            return
          }
          void operate(signal => service.createDepartment(name, signal), 'Department created.', error => {
            const message = error instanceof WorkflowError && workflowFieldMessage(error, 'name')
            if (!message) return false
            setDepartmentError(message)
            return true
          }).then(saved => { if (saved) setNewDepartment('') })
        }}><TextField label="New department" value={newDepartment} maxLength={100} required disabled={busy} error={departmentError}
            onChange={event => { setNewDepartment(event.target.value); setDepartmentError('') }} />
          <Button type="submit" disabled={busy}>Add department</Button></form>
        <ul className="department-names live-department-list">{data.departments.map(item => <li key={item.id}>{item.name}</li>)}</ul>
      </Card>
      <Card className="live-permissions-card">
        <div className="admin-heading-row"><h2 id="live-permission-heading">Role–permission matrix</h2></div>
        <p className="muted">Changes take effect immediately in the backend. Administrator grants cannot be revoked.</p>
        <p className="muted live-permission-hint">Permissions are listed vertically. Scroll the table sideways to see every role.</p>
        <div className="table-scroll live-permission-region" role="region" aria-labelledby="live-permission-heading" tabIndex={0}>
          <table className="data-table live-permission-table">
            <thead><tr><th scope="col">Permission</th>{data.matrix.roles.map(grant =>
              <th scope="col" key={grant.role}>{roleLabels[grant.role]}</th>)}</tr></thead>
            <tbody>{data.matrix.permissions.map(permission => <tr key={permission.code}>
              <th scope="row"><span className="live-permission-name">{permission.description}</span>
                <span className="live-permission-code">{permission.code}</span></th>
              {data.matrix.roles.map(grant => <td key={grant.role}>
                <input type="checkbox" aria-label={grant.role + ' ' + permission.code}
                  disabled={busy || grant.role === 'Administrator'}
                  checked={grant.role === 'Administrator' || grant.permissions.includes(permission.code)}
                  onChange={event => {
                    const enabled = event.target.checked
                    const label = enabled ? 'Grant' : 'Revoke'
                    confirm({ title: label + ' role permission?', description: label + ' ' + permission.code + ' for ' + roleLabels[grant.role] + '.',
                      action: label + ' permission', danger: !enabled },
                    () => void operate(signal => service.setRolePermission(grant.role, permission.code, enabled, signal), 'Role permissions updated.'))
                  }} />
              </td>)}</tr>)}</tbody>
          </table>
        </div>
      </Card>
    </>}
  </section>
}
