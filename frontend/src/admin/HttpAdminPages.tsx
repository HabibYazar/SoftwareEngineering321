import { useCallback, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { RolePermissionEditor, staffRoleLabel } from './RolePermissionEditor'
import type { Permission } from '../auth/permissions'
import { isPhysicianRole, roles, type Role } from '../auth/types'
import { normalizeUsername, usernameHint, validUsername } from '../auth/username'
import { hospitalDate } from '../appointments/model'
import { Alert, Button, Card, TextField } from '../components/ui'
import { useFeedback } from '../components/FeedbackProvider'
import { useReportRefresh, type RefreshReport } from '../components/refreshFeedback'
import { DateField } from '../components/DateField'
import { MissingPermission } from '../components/MissingPermission'
import { useResource } from '../components/useResource'
import { WorkflowError, workflowFieldMessage, workflowMessage } from '../sprintWorkflows/http'
import { useAction } from '../sprintWorkflows/ui'
import { isOwnStaffAccount } from './staff/model'
import type {
  ApiAuditAction, ApiAuditPage, ApiAuditQuery, ApiAuditService, ApiNewStaff,
  ApiStaffAccount, ApiStaffService,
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
  const loadActions = useCallback((signal: AbortSignal) => service.actions(signal), [service])
  const actionCatalog = useResource<ApiAuditAction[]>(loadActions, refreshVersion)
  const catalogStatus = actionCatalog.state.status
  useReportRefresh(reportRefresh, refreshVersion, state.status === 'loading' || catalogStatus === 'loading' ? 'loading'
    : state.status === 'error' || catalogStatus === 'error' ? 'error' : state.status)
  const actions = actionCatalog.lastSuccess?.data ?? []
  const [dateError, setDateError] = useState('')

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
    <div className="page-heading"><h1 id="page-title">Audit logs</h1><p className="muted">Event times and date filters use Istanbul time.</p></div>
    <Card><form className="admin-filters" onSubmit={submit}>
      <TextField label="Username" value={draft.username ?? ''} onChange={event => setDraft({ ...draft, username: event.target.value })} />
      <div className="field"><label htmlFor="live-audit-action">Action</label><select id="live-audit-action" className="text-field"
        value={draft.action ?? ''} onChange={event => setDraft({ ...draft, action: event.target.value })}>
        <option value="">All actions</option>{actions.map(action => <option key={action.code} value={action.code}>{action.description}</option>)}
      </select></div>
      <DateField label="From (hospital date)" today={hospitalDate()} value={draft.from ?? ''} onValueChange={from => setDraft(current => ({ ...current, from }))} />
      <DateField label="To (hospital date)" today={hospitalDate()} value={draft.to ?? ''} onValueChange={to => setDraft(current => ({ ...current, to }))} />
      <div className="admin-actions"><Button type="submit">Search</Button><Button variant="secondary" onClick={() => {
        setDateError(''); setDraft(emptyAudit); setQuery({ ...emptyAudit })
      }}>Clear</Button></div>
    </form></Card>
    <Card>
      {catalogStatus === 'error' && <Alert tone="error">Could not load audit action filters. Event search remains available.</Alert>}
      {dateError && <Alert tone="error">{dateError}</Alert>}
      {!dateError && state.status === 'loading' && <p className="resource-loading" role="status">Loading audit events…</p>}
      {!dateError && state.status === 'error' && <><Alert tone="error">{workflowMessage(state.error)}</Alert><Button onClick={retry}>Retry</Button></>}
      {!dateError && page && <>
        <p className="muted">{page.total} matching events. Showing {page.items.length} records.</p>
        <div className="table-scroll" role="region" aria-label="Audit events" tabIndex={0}>
          <table className="data-table audit-table"><thead><tr><th>Istanbul time</th><th>Actor</th><th>Role</th><th>Action</th><th>Result</th><th>Target type</th></tr></thead>
            <tbody>{page.items.map(event => <tr key={event.id}>
              <td><time dateTime={event.occurredAt}>{new Date(event.occurredAt).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul' })}</time></td>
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

type StaffDraft = ApiNewStaff & { id?: string; version?: number; originalUsername?: string; originalRole?: Role }
const initialDraft: StaffDraft = { username: '', firstName: '', lastName: '', title: '', role: 'Receptionist', password: '' }

// Hesaplar, departmanlar ve izin matrisi ayrı izinlerdir; her bölüm yalnızca kendi izni varsa yüklenir ve gösterilir.
export function HttpStaffManagementPage({ service, username, can, canRename, onPermissionsChange, refreshVersion, reportRefresh, onRenameSelf }: {
  service: ApiStaffService; username: string | null; refreshVersion: number; reportRefresh?: RefreshReport
  can: (permission: Permission) => boolean; canRename: boolean; onPermissionsChange?: () => void
  onRenameSelf?: (previous: string, next: string) => void
}) {
  const [draft, setDraft] = useState<StaffDraft | null>(null)
  const [resetAccount, setResetAccount] = useState<ApiStaffAccount | null>(null)
  const [resetPassword, setResetPassword] = useState('')
  const [newDepartment, setNewDepartment] = useState('')
  const [departmentError, setDepartmentError] = useState('')
  const [usernameError, setUsernameError] = useState('')
  const { confirm } = useFeedback()
  const action = useAction()
  const [filter, setFilter] = useState('')
  const editorHeading = useRef<HTMLHeadingElement>(null)
  const editTarget = draft ? draft.id ?? 'create' : null
  useLayoutEffect(() => { if (editTarget) editorHeading.current?.focus() }, [editTarget])

  const loadAccounts = useCallback((signal: AbortSignal) => service.list(signal), [service])
  const loadDepartments = useCallback((signal: AbortSignal) => service.departments(signal), [service])
  const loadMatrix = useCallback((signal: AbortSignal) => service.matrix(signal), [service])
  const mayManageAccounts = can('manageDemoStaff')
  const mayManageDepartments = can('manageDepartments')
  const mayManageMatrix = can('manageRolePermissions')
  const mayListDepartments = can('viewDoctors')
  const accountResource = useResource(mayManageAccounts ? loadAccounts : null, refreshVersion)
  const departmentResource = useResource(mayListDepartments && (mayManageAccounts || mayManageDepartments) ? loadDepartments : null, refreshVersion)
  const matrixResource = useResource(mayManageMatrix ? loadMatrix : null, refreshVersion)
  const statuses = [accountResource.state.status, departmentResource.state.status, matrixResource.state.status]
  useReportRefresh(reportRefresh, refreshVersion, action.busy || statuses.includes('loading') ? 'loading'
    : statuses.includes('error') ? 'error' : 'success')
  const busy = action.busy || accountResource.state.status !== 'success'
  const departments = departmentResource.lastSuccess?.data
  const matrix = matrixResource.lastSuccess?.data
  // Matrisi göremeyen hesap için ayrı Doctor rolü (V21) varsayılır.
  const distinctDoctor = matrix?.roles.some(item => item.role === 'Doctor') ?? !mayManageMatrix
  const selectableRoles = roles.filter(role => role !== 'Doctor' || distinctDoctor || draft?.role === 'Doctor')
  const labelRole = (role: Role) => staffRoleLabel(role, distinctDoctor)
  const accountsData = accountResource.lastSuccess?.data
  const ownMatch = accountsData?.find(account => isOwnStaffAccount(username, account.username))?.id
  const ownId = useRef<string>(undefined)
  useLayoutEffect(() => { if (ownMatch) ownId.current = ownMatch }, [ownMatch])
  const identified = username && (ownMatch ?? ownId.current)
  const canChangeAccountAccess = (account: Pick<ApiStaffAccount, 'id' | 'username'>) =>
    Boolean(identified && identified !== account.id && !isOwnStaffAccount(username, account.username))
  const lockRole = !!draft?.id && !canChangeAccountAccess({ id: draft.id, username: draft.originalUsername ?? '' })

  function refresh() {
    accountResource.retry()
    departmentResource.retry()
    matrixResource.retry()
  }

  function operate(operation: (signal: AbortSignal) => Promise<unknown>, success: string, onFailure?: (error: unknown) => boolean) {
    return action.run(operation, () => { refresh(); return success }, onFailure)
  }

  function edit(account: ApiStaffAccount) {
    setUsernameError('')
    setDraft({ id: account.id, version: account.version, username: account.username, originalUsername: account.username,
      firstName: account.firstName, lastName: account.lastName, title: account.title ?? '', role: account.role,
      originalRole: account.role, password: '' })
  }
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!draft || busy || action.pending()) return
    const normalized = normalizeUsername(draft.username)
    if (!validUsername.test(normalized)) { setUsernameError(usernameHint); return }
    if (accountsData?.some(account => account.id !== draft.id && normalizeUsername(account.username) === normalized)) {
      setUsernameError('That username is already in use.'); return
    }
    const { id, version, originalUsername, originalRole, password } = draft
    if (id && (version === undefined || (lockRole && draft.role !== originalRole))) return
    const input = { firstName: draft.firstName.trim(), lastName: draft.lastName.trim(), title: draft.title.trim(), role: draft.role }
    setUsernameError('')
    if (!id) setDraft({ ...draft, password: '' })
    void action.run(signal => id && version !== undefined
      ? service.update(id, { ...input, version, ...(normalized === originalUsername ? {} : { username: normalized }) }, signal)
      : service.create({ ...input, username: normalized, password }, signal), saved => {
      if (id && username && identified === id && saved.username !== username) onRenameSelf?.(username, saved.username)
      setDraft(null); refresh()
      return id ? 'Staff account updated.' : 'Staff account created.'
    }, failure => {
      const message = failure instanceof WorkflowError && workflowFieldMessage(failure, 'username')
      if (!message) return false
      setUsernameError(message)
      return true
    })
  }

  const accounts = accountsData?.filter(account => (account.displayName + ' ' + account.username).toLocaleLowerCase('tr-TR')
    .includes(filter.toLocaleLowerCase('tr-TR'))) ?? []
  return <section className="intro admin-page" aria-labelledby="page-title">
    <div className="page-heading"><h1 id="page-title">Staff management</h1>
      <p className="muted">Manage staff accounts, departments and role permissions.</p></div>
    {accountsData && !identified && <Alert>Sign in again to enable role changes and deactivation.</Alert>}
    {accountResource.state.status === 'loading' && <p className="resource-loading" role="status">Loading staff accounts…</p>}
    {accountResource.state.status === 'error' && <><Alert tone="error">{workflowMessage(accountResource.state.error)}</Alert><Button onClick={refresh}>Retry</Button></>}
    {accountsData && <>
      <Card>
        <div className="admin-heading-row"><h2>Staff accounts</h2><Button disabled={busy} onClick={() => {
          setUsernameError(''); setDraft({ ...initialDraft })
        }}>Add staff</Button></div>
        <TextField label="Search staff" type="search" value={filter} onChange={event => setFilter(event.target.value)} />
        <ul className="staff-card-grid">{accounts.map(account => <li key={account.id}>
          <article className="staff-identity-card">
            <header><div><h3>{account.displayName}</h3><p>{account.username} · {labelRole(account.role)}</p></div>
              <span className="status-chip" data-status={account.status === 'ACTIVE' ? 'Active' : 'Inactive'}>
                {account.status === 'ACTIVE' ? 'Active' : account.status === 'DEACTIVATED' ? 'Deactivated' : 'Unknown'}
              </span>
            </header>
            {isPhysicianRole(account.role) && !mayManageDepartments && mayListDepartments && <p>Department:{' '}
              {account.departmentId ? departments?.find(item => item.id === account.departmentId)?.name ?? 'Unavailable' : 'Unassigned'}</p>}
            {isPhysicianRole(account.role) && mayManageDepartments && mayListDepartments && <label className="field">Department
              <select className="text-field" aria-label={'Department for ' + account.username}
                value={account.departmentId ?? ''} disabled={busy || departmentResource.state.status !== 'success'} onChange={event => {
                  const id = event.target.value || null
                  confirm({ title: 'Update department assignment?', description: 'Apply this department assignment to ' + account.username + '.',
                    action: 'Update assignment' }, () => void operate(signal => service.assignDepartment(account.id, id, signal), 'Department assignment saved.'))
                }}>
                <option value="">Unassigned</option>
                {account.departmentId && !departments?.some(item => item.id === account.departmentId) &&
                  <option value={account.departmentId} disabled>Current department unavailable</option>}
                {departments?.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </label>}
              <div className="admin-actions live-staff-actions">
                <Button variant="secondary" disabled={busy} onClick={() => edit(account)}>Edit</Button>
                {(account.status === 'DEACTIVATED' || (account.status === 'ACTIVE' && canChangeAccountAccess(account)))
                && <Button variant={account.status === 'ACTIVE' ? 'danger' : 'secondary'} disabled={busy}
                  onClick={() => {
                    const active = account.status !== 'ACTIVE'
                    const label = active ? 'Activate' : 'Deactivate'
                    confirm({ title: label + ' staff account?', description: label + ' ' + account.username + '.',
                      action: label, danger: !active }, () => void operate(signal => service.setActive(account.id, active, signal), 'Account status updated.'))
                  }}>{account.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}</Button>}
                <Button variant="tertiary" disabled={busy} onClick={() => { setResetAccount(account); setResetPassword('') }}>Reset password</Button>
            </div>
          </article>
        </li>)}</ul>
        {!accounts.length && <p>No matching staff.</p>}
      </Card>
      {draft && <Card className="admin-edit-card">
        <h2 ref={editorHeading} tabIndex={-1}>{draft.id ? 'Edit staff account' : 'Create staff account'}</h2>
        <form className="admin-filters" onSubmit={save} autoComplete="off">
          <TextField label="Username" required maxLength={50} disabled={busy || (!!draft.id && !canRename)}
            autoCapitalize="none" spellCheck={false} error={usernameError}
            hint={draft.id && !canRename ? 'Only an Administrator can change a username.' : usernameHint}
            value={draft.username} onChange={event => { setUsernameError(''); setDraft({ ...draft, username: event.target.value }) }} />
          <TextField label="First name" required maxLength={100} disabled={busy} value={draft.firstName}
            onChange={event => setDraft({ ...draft, firstName: event.target.value })} />
          <TextField label="Last name" required maxLength={100} disabled={busy} value={draft.lastName}
            onChange={event => setDraft({ ...draft, lastName: event.target.value })} />
          <TextField label="Title" maxLength={50} disabled={busy} value={draft.title}
            onChange={event => setDraft({ ...draft, title: event.target.value })} />
          <div className="field"><label htmlFor="real-staff-role">Role</label><select id="real-staff-role" className="text-field" value={draft.role}
            disabled={busy || lockRole} aria-describedby={lockRole ? 'real-staff-role-hint' : undefined}
            onChange={event => setDraft({ ...draft, role: event.target.value as Role })}>
            {selectableRoles.map(role => <option key={role} value={role}>{labelRole(role)}</option>)}
          </select>{lockRole && <p className="field-hint" id="real-staff-role-hint">{username
            ? 'Your own role is locked while signed in.' : 'Sign in again to enable role changes.'}</p>}</div>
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
    </>}
    {mayManageDepartments && !mayListDepartments && <MissingPermission permissions={['viewDoctors']} subject="Managing departments" />}
    {departmentResource.state.status === 'loading' && <p role="status">Loading departments…</p>}
    {departmentResource.state.status === 'error' && <Alert tone="error">Departments could not be loaded. {workflowMessage(departmentResource.state.error)}</Alert>}
    {departments && mayManageDepartments && <Card className="live-departments-card">
        <h2>Departments</h2>
        <form className="admin-filters live-department-form" onSubmit={event => {
          event.preventDefault()
          const name = newDepartment.trim().replace(/\s+/g, ' ')
          if (!name) { setDepartmentError('Enter a department name.'); return }
          if (departments.some(item => item.name.toLowerCase() === name.toLowerCase())) {
            setDepartmentError('A department with this name already exists.')
            return
          }
          void operate(signal => service.createDepartment(name, signal), 'Department created.', error => {
            const message = error instanceof WorkflowError && workflowFieldMessage(error, 'name')
            if (!message) return false
            setDepartmentError(message)
            return true
          }).then(saved => { if (saved) setNewDepartment('') })
        }}><TextField label="New department" value={newDepartment} maxLength={100} required disabled={action.busy || departmentResource.state.status !== 'success'} error={departmentError}
            onChange={event => { setNewDepartment(event.target.value); setDepartmentError('') }} />
          <Button type="submit" disabled={action.busy || departmentResource.state.status !== 'success'}>Add department</Button></form>
        <ul className="department-names live-department-list">{departments.map(item => <li key={item.id}>{item.name}</li>)}</ul>
      </Card>}
    {matrixResource.state.status === 'loading' && <p role="status">Loading role permissions…</p>}
    {matrixResource.state.status === 'error' && <Alert tone="error">Role permissions could not be loaded. {workflowMessage(matrixResource.state.error)}</Alert>}
    {matrix && <RolePermissionEditor matrix={matrix} busy={action.busy || matrixResource.state.status !== 'success'}
      onChange={(role, code, enabled) => {
        const label = enabled ? 'Grant' : 'Revoke'
        confirm({ title: label + ' role permission?', description: label + ' ' + code + ' for ' + labelRole(role) + '.',
          action: label + ' permission', danger: !enabled },
          () => void operate(signal => service.setRolePermission(role, code, enabled, signal), 'Role permissions updated.')
            .then(saved => { if (saved) onPermissionsChange?.() }))
      }} />}
  </section>
}
