import { t, dateLocale } from '../i18n'
import { AuditChart, Chart } from '../analytics/Charts'
import { counts } from '../analytics/metrics'
import { useCallback, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { RolePermissionEditor, staffRoleLabel } from './RolePermissionEditor'
import { isPhysicianRole, roles, type Role } from '../auth/types'
import { normalizeUsername, usernameHint, validUsername } from '../auth/username'
import { hospitalDate } from '../appointments/model'
import { Alert, Button, Card, TextField } from '../components/ui'
import { useFeedback } from '../components/FeedbackProvider'
import { useReportRefresh, type RefreshReport } from '../components/refreshFeedback'
import { DateField } from '../components/DateField'
import { useResource } from '../components/useResource'
import { WorkflowError, workflowFieldMessage, workflowMessage } from '../sprintWorkflows/http'
import { useAction } from '../sprintWorkflows/ui'
import { isOwnStaffAccount } from './staff/model'
import type {
  ApiAuditAction, ApiAuditPage, ApiAuditQuery, ApiAuditService, ApiNewStaff,
  ApiStaffAccount, ApiStaffService,
} from './httpAdminService'

import { matchesName } from '../staff/filtering'
import { DetailsDialog } from '../components/DetailsDialog'
import { auditCsv } from './audit/csv'

const columns = ['Türkiye Time (UTC+03:00)', 'Actor', 'Role', 'Action', 'Result', 'Target type']
function fields(event: ApiAuditPage['items'][number]) {
  return [new Date(event.occurredAt).toLocaleString(dateLocale(), { timeZone: 'Europe/Istanbul' }),
    event.actor ?? '—', event.actorRole ?? '—', event.action, event.result, event.entityType ?? '—']
}
function downloadPage(page: ApiAuditPage) {
  const csv = auditCsv([columns, ...page.items.map(fields)])
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  link.download = 'audit-' + page.offset + '.csv'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}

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
    <div className="page-heading"><h1 id="page-title">{t("Audit logs")}</h1><p className="muted">{t("Event times and date filters use Türkiye Time (UTC+03:00).")}</p></div>
    <Card><form className="admin-filters" onSubmit={submit}>
      <TextField label={t("Username")} value={draft.username ?? ''} onChange={event => setDraft({ ...draft, username: event.target.value })} />
      <div className="field"><label htmlFor="live-audit-action">{t("Action")}</label><select id="live-audit-action" className="text-field"
        value={draft.action ?? ''} onChange={event => setDraft({ ...draft, action: event.target.value })}>
        <option value="">{t("All actions")}</option>{actions.map(action => <option key={action.code} value={action.code}>{t(action.description)}</option>)}
      </select></div>
      <DateField label={t("From (hospital date)")} today={hospitalDate()} value={draft.from ?? ''} onValueChange={from => setDraft(current => ({ ...current, from }))} />
      <DateField label={t("To (hospital date)")} today={hospitalDate()} value={draft.to ?? ''} onValueChange={to => setDraft(current => ({ ...current, to }))} />
      <div className="admin-actions"><Button type="submit">{t("Search")}</Button><Button variant="secondary" onClick={() => {
        setDateError(''); setDraft(emptyAudit); setQuery({ ...emptyAudit })
      }}>{t("Clear")}</Button></div>
    </form></Card>
    <AuditChart service={service} version={refreshVersion}/>
    <Card>
      {catalogStatus === 'error' && <Alert tone="error">{t("Could not load audit action filters. Event search remains available.")}</Alert>}
      {dateError && <Alert tone="error">{dateError}</Alert>}
      {!dateError && state.status === 'loading' && <p className="resource-loading" role="status">{t("Loading audit events…")}</p>}
      {!dateError && state.status === 'error' && <><Alert tone="error">{workflowMessage(state.error)}</Alert><Button onClick={retry}>{t("Retry")}</Button></>}
      {!dateError && page && <>
        <p className="muted">{page.total} {t("matching events. Showing")} {page.items.length} {t("records.")}</p>
        <Button disabled={!page.items.length || state.status !== 'success'} onClick={() => downloadPage(page)}>{t("Download current page (CSV)")}</Button>
        <div className="table-scroll" role="region" aria-label={t("Audit events")} tabIndex={0}>
          <table className="data-table audit-table"><thead><tr><th>{t("Türkiye Time (UTC+03:00)")}</th><th>{t("Actor")}</th><th>{t("Role")}</th><th>{t("Action")}</th><th>{t("Result")}</th><th>{t("Target type")}</th><th>{t("Event")}</th></tr></thead>
            <tbody>{page.items.map(event => <tr key={event.id}>
              <td><time dateTime={event.occurredAt}>{t(new Date(event.occurredAt).toLocaleString(dateLocale(), { timeZone: 'Europe/Istanbul' }))}</time></td>
              <td>{event.actor ?? '—'}</td><td>{t(event.actorRole) ?? '—'}</td><td>{event.action}</td><td>{t(event.result)}</td><td>{event.entityType ?? '—'}</td>
              <td><DetailsDialog label={t("Read")} title={t("Audit event")}><dl>{fields(event).map((value, index) =>
                <div key={t(columns[index])}><dt>{t(columns[index])}</dt><dd>{value}</dd></div>)}</dl></DetailsDialog></td>
            </tr>)}</tbody>
          </table>
        </div>
        {!page.items.length && <p role="status">{t("No audit events found.")}</p>}
        <div className="admin-actions">
          <Button variant="secondary" disabled={state.status === 'loading' || !page.offset} onClick={() => {
            setQuery({ ...query, offset: Math.max(0, page.offset - page.limit) })
          }}>{t("Previous")}</Button>
          <Button variant="secondary" disabled={state.status === 'loading' || page.offset + page.limit >= page.total} onClick={() => {
            setQuery({ ...query, offset: page.offset + page.limit })
          }}>{t("Next")}</Button>
        </div>
      </>}
    </Card>
  </section>
}

type StaffDraft = ApiNewStaff & { id?: string; version?: number; originalUsername?: string; originalRole?: Role }
const initialDraft: StaffDraft = { username: '', firstName: '', lastName: '', title: '', role: 'Receptionist', password: '' }

export function HttpStaffManagementPage({ service, username, refreshVersion, reportRefresh, onRenameSelf }: {
  service: ApiStaffService; username: string | null; refreshVersion: number; reportRefresh?: RefreshReport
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
  const accountResource = useResource(loadAccounts, refreshVersion)
  const departmentResource = useResource(loadDepartments, refreshVersion)
  const matrixResource = useResource(loadMatrix, refreshVersion)
  const statuses = [accountResource.state.status, departmentResource.state.status, matrixResource.state.status]
  useReportRefresh(reportRefresh, refreshVersion, action.busy || statuses.includes('loading') ? 'loading'
    : statuses.includes('error') ? 'error' : 'success')
  const busy = action.busy || accountResource.state.status !== 'success'
  const departments = departmentResource.lastSuccess?.data
  const matrix = matrixResource.lastSuccess?.data
  const distinctDoctor = matrix?.roles.some(item => item.role === 'Doctor') ?? false
  const selectableRoles = roles.filter(role => role !== 'Doctor' || distinctDoctor || draft?.role === 'Doctor')
    .sort((a, b) => Number(b === 'Doctor') - Number(a === 'Doctor'))
  const labelRole = (role: Role) => t(staffRoleLabel(role))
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

  const [roleFilter, setRoleFilter] = useState('')
  const accounts = accountsData?.filter(account => (!roleFilter || account.role === roleFilter)
    && matchesName(account.displayName + ' ' + account.username, filter)) ?? []
  return <section className="intro admin-page" aria-labelledby="page-title">
    <div className="page-heading"><h1 id="page-title">{t("Staff management")}</h1>
      <p className="muted">{t("Manage staff accounts, departments and role permissions.")}</p></div>
    {accountsData && !identified && <Alert>{t("Sign in again to enable role changes and deactivation.")}</Alert>}
    {accountResource.state.status === 'loading' && <p className="resource-loading" role="status">{t("Loading staff accounts…")}</p>}
    {accountResource.state.status === 'error' && <><Alert tone="error">{workflowMessage(accountResource.state.error)}</Alert><Button onClick={refresh}>{t("Retry")}</Button></>}
    {accountsData && <>
      <Chart title={t("Staff accounts")} kind="stack" items={counts(accountsData.map(row=>row.role))}/>
      <Card>
        <div className="admin-heading-row"><h2>{t("Staff accounts")}</h2><Button disabled={busy} onClick={() => {
          setUsernameError(''); setDraft({ ...initialDraft })
        }}>{t("Add staff")}</Button></div>
        <div className="admin-filters"><label className="field">{t("Filter by role")}<select className="text-field" value={roleFilter} onChange={e => setRoleFilter(e.target.value)}>
          <option value="">{t("All roles")}</option>{selectableRoles.map(role => <option key={role} value={role}>{labelRole(role)}</option>)}
        </select></label><TextField label={t("Search staff")} type="search" value={filter} onChange={event => setFilter(event.target.value)} />
        <p role="status">{accounts.length} {t("of")} {accountsData.length} {t("accounts")}</p></div>
        <ul className="staff-card-grid">{accounts.map(account => <li key={account.id}>
          <details className="staff-identity-card"><summary>
            <header><div><h3>{account.displayName}</h3><p>{account.username} · {labelRole(account.role)}</p></div>
              <span className="status-chip" data-status={account.status === 'ACTIVE' ? 'Active' : 'Inactive'}>
                {t(account.status === 'ACTIVE' ? 'Active' : account.status === 'DEACTIVATED' ? 'Deactivated' : 'Unknown')}
              </span>
            </header>
            </summary>{isPhysicianRole(account.role) && <label className="field">{t("Department")}
              <select className="text-field" aria-label={t('Department for ' + account.username)}
                value={account.departmentId ?? ''} disabled={busy || departmentResource.state.status !== 'success'} onChange={event => {
                  const id = event.target.value || null
                  confirm({ title: 'Update department assignment?', description: t('Apply this department assignment to') + ' ' + account.username + '.',
                    action: 'Update assignment' }, () => void operate(signal => service.assignDepartment(account.id, id, signal), 'Department assignment saved.'))
                }}>
                <option value="">{t("Unassigned")}</option>
                {account.departmentId && !departments?.some(item => item.id === account.departmentId) &&
                  <option value={account.departmentId} disabled>{t("Current department unavailable")}</option>}
                {departments?.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </label>}
              <div className="admin-actions live-staff-actions">
                <Button variant="secondary" disabled={busy} onClick={() => edit(account)}>{t("Edit")}</Button>
                {(account.status === 'DEACTIVATED' || (account.status === 'ACTIVE' && canChangeAccountAccess(account)))
                && <Button variant={account.status === 'ACTIVE' ? 'danger' : 'secondary'} disabled={busy}
                  onClick={() => {
                    const active = account.status !== 'ACTIVE'
                    const label = active ? 'Activate' : 'Deactivate'
                    confirm({ title: label + ' staff account?', description: t(label) + ' ' + account.username + '.',
                      action: label, danger: !active }, () => void operate(signal => service.setActive(account.id, active, signal), 'Account status updated.'))
                  }}>{t(account.status === 'ACTIVE' ? 'Deactivate' : 'Activate')}</Button>}
                <Button variant="tertiary" disabled={busy} onClick={() => { setResetAccount(account); setResetPassword('') }}>{t("Reset password")}</Button>
            </div>
          </details>
        </li>)}</ul>
        {!accounts.length && <p>{t("No matching staff.")}</p>}
      </Card>
      {draft && <Card className="admin-edit-card">
        <h2 ref={editorHeading} tabIndex={-1}>{t(draft.id ? 'Edit staff account' : 'Create staff account')}</h2>
        <form className="admin-filters" onSubmit={save} autoComplete="off">
          <TextField label={t("Username")} required maxLength={50} disabled={busy}
            autoCapitalize="none" spellCheck={false} error={usernameError} hint={usernameHint}
            value={draft.username} onChange={event => { setUsernameError(''); setDraft({ ...draft, username: event.target.value }) }} />
          <TextField label={t("First name")} required maxLength={100} disabled={busy} value={draft.firstName}
            onChange={event => setDraft({ ...draft, firstName: event.target.value })} />
          <TextField label={t("Last name")} required maxLength={100} disabled={busy} value={draft.lastName}
            onChange={event => setDraft({ ...draft, lastName: event.target.value })} />
          <TextField label={t("Title")} maxLength={50} disabled={busy} value={draft.title}
            onChange={event => setDraft({ ...draft, title: event.target.value })} />
          <div className="field"><label htmlFor="real-staff-role">{t("Role")}</label><select id="real-staff-role" className="text-field" value={draft.role}
            disabled={busy || lockRole} aria-describedby={lockRole ? 'real-staff-role-hint' : undefined}
            onChange={event => setDraft({ ...draft, role: event.target.value as Role })}>
            {selectableRoles.map(role => <option key={role} value={role}>{labelRole(role)}</option>)}
          </select>{lockRole && <p className="field-hint" id="real-staff-role-hint">{t(username
            ? 'Your Administrator role is locked while signed in.' : 'Sign in again to enable role changes.')}</p>}</div>
          {!draft.id && <TextField label={t("Temporary password (12–72 bytes)")} type="password" autoComplete="new-password"
            required minLength={12} maxLength={72} disabled={busy} value={draft.password}
            onChange={event => setDraft({ ...draft, password: event.target.value })} />}
          <div className="admin-actions"><Button type="submit" disabled={busy} loading={busy}>{t("Save")}</Button>
            <Button variant="secondary" onClick={() => setDraft(null)}>{t("Cancel")}</Button></div>
        </form>
      </Card>}
      {resetAccount && <Card>
        <h2>{t("Set temporary password for")} {resetAccount.username}</h2>
        <p className="muted">{t("This replaces the password and invalidates existing sessions. Never use real patient credentials.")}</p>
        <form className="admin-filters" onSubmit={event => {
          event.preventDefault()
          if (action.pending()) return
          confirm({ title: 'Replace this account password?', description: t('Confirm the temporary password and end existing sessions for') + ' ' + resetAccount.username + '.',
            action: 'Replace password', danger: true }, () => {
            const accountId = resetAccount.id, password = resetPassword
            setResetAccount(null); setResetPassword('')
            void operate(signal => service.resetPassword(accountId, password, signal), 'Password updated.')
          })
        }}>
          <TextField label={t("New temporary password")} type="password" autoComplete="new-password" required minLength={12} maxLength={72}
            disabled={busy} value={resetPassword} onChange={event => setResetPassword(event.target.value)} />
          <div className="admin-actions"><Button type="submit" disabled={busy} loading={busy}>{t("Reset password")}</Button>
            <Button variant="secondary" onClick={() => { setResetAccount(null); setResetPassword('') }}>{t("Cancel")}</Button></div>
        </form>
      </Card>}
    </>}
    {departmentResource.state.status === 'loading' && <p role="status">{t("Loading departments…")}</p>}
    {departmentResource.state.status === 'error' && <Alert tone="error">{t("Departments could not be loaded.")} {workflowMessage(departmentResource.state.error)}</Alert>}
    {departments && <Card className="live-departments-card">
        <h2>{t("Departments")}</h2>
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
        }}><TextField label={t("New department")} value={newDepartment} maxLength={100} required disabled={action.busy || departmentResource.state.status !== 'success'} error={departmentError}
            onChange={event => { setNewDepartment(event.target.value); setDepartmentError('') }} />
          <Button type="submit" disabled={action.busy || departmentResource.state.status !== 'success'}>{t("Add department")}</Button></form>
        <ul className="department-names live-department-list">{departments.map(item => <li key={item.id}><span aria-hidden="true">✚ </span>{item.name}</li>)}</ul>
      </Card>}
    {matrixResource.state.status === 'loading' && <p role="status">{t("Loading role permissions…")}</p>}
    {matrixResource.state.status === 'error' && <Alert tone="error">{t("Role permissions could not be loaded.")} {workflowMessage(matrixResource.state.error)}</Alert>}
    {matrix && <RolePermissionEditor matrix={matrix} busy={action.busy || matrixResource.state.status !== 'success'}
      onChange={(role, code, enabled) => {
        const label = enabled ? 'Grant' : 'Revoke'
        confirm({ title: label + ' role permission?', description: t(label) + ' · ' + code + ' · ' + labelRole(role),
          action: label + ' permission', danger: !enabled },
          () => void operate(signal => service.setRolePermission(role, code, enabled, signal), 'Role permissions updated.'))
      }} />}
  </section>
}
