import { t, dateLocale } from '../i18n'
import { AuditChart } from '../analytics/Charts'
import { Modal } from '../components/Modal'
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
        <div className="audit-bar"><p className="muted">{page.total} {t("matching events. Showing")} {page.items.length} {t("records.")}</p>
        <Button variant="secondary" disabled={!page.items.length || state.status !== 'success'} onClick={() => downloadPage(page)}>{t("Download current page (CSV)")}</Button></div>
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

/** A bar chart that is also the filter. */
function FilterBars({ title, items, value, onChange }: { title: string; items: { id: string; label: string; value: number }[]; value: string; onChange: (id: string) => void }) {
  const top = Math.max(1, ...items.map(item => item.value))
  return <section className="filter-bars" role="group" aria-label={t(title)}><h2>{t(title)}</h2>{items.map(item =>
    <button type="button" key={item.id} aria-pressed={value === item.id} data-empty={!item.value || undefined} onClick={() => onChange(value === item.id ? '' : item.id)}>
      <span>{item.label}</span><i><b style={{ width: item.value / top * 100 + '%' }} /></i><strong>{item.value}</strong></button>)}</section>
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
    if (!account.role) return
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
  const [tab,setTab]=useState(0)
  const tabs=['Staff accounts','Role permissions','Departments']
  const [unit,setUnit]=useState('')
  const [inactive, setInactive] = useState(false)
  const accounts = accountsData?.filter(account => (!roleFilter || account.role === roleFilter)
    && (!inactive || account.status !== 'ACTIVE')
    && (!unit || (unit === '-' ? isPhysicianRole(account.role) && !account.departmentId : account.departmentId === unit))
    && matchesName(account.displayName + ' ' + account.username, filter)) ?? []
  const doctors = accountsData?.filter(account => isPhysicianRole(account.role)) ?? []
  const roleBars = selectableRoles.map(role => ({ id: role as string, label: labelRole(role), value: accountsData?.filter(row => row.role === role).length ?? 0 }))
    .sort((a, b) => b.value - a.value)
  const unitBars = [...(departments?.map(item => ({ id: item.id, label: item.name, value: doctors.filter(row => row.departmentId === item.id).length })) ?? [])
    .sort((a, b) => b.value - a.value), { id: '-', label: t('Unassigned'), value: doctors.filter(row => !row.departmentId).length }]
  const disabledCount = accountsData?.filter(account => account.status !== 'ACTIVE').length ?? 0
  return <section className="intro admin-page" aria-labelledby="page-title">
    <div className="page-heading"><h1 id="page-title">{t("Staff management")}</h1>
      <p className="muted">{t("Manage staff accounts, departments and role permissions.")}</p></div>
    <div className="section-tabs">{tabs.map((name,i)=><button key={name} type="button" aria-pressed={tab===i}
      disabled={action.busy} onClick={()=>setTab(i)}>{t(name)}</button>)}</div>
    <div hidden={tab!==0} className="staff-pane">
    {accountsData && !identified && <Alert>{t("Sign in again to enable role changes and deactivation.")}</Alert>}
    {accountResource.state.status === 'loading' && <p className="resource-loading" role="status">{t("Loading staff accounts…")}</p>}
    {accountResource.state.status === 'error' && <><Alert tone="error">{workflowMessage(accountResource.state.error)}</Alert><Button onClick={refresh}>{t("Retry")}</Button></>}
    {accountsData && <>
      <div className="staff-layout">
      <Card className="staff-facets">
        <FilterBars title="By role" items={roleBars} value={roleFilter} onChange={setRoleFilter} />
        {departments && <FilterBars title="Doctors by department" items={unitBars} value={unit} onChange={setUnit} />}
      </Card>
      <Card className="staff-list">
        <div className="staff-bar">
          <input type="search" className="text-field" aria-label={t("Search staff")} placeholder={t("Search staff")} value={filter} onChange={event => setFilter(event.target.value)} />
          <button type="button" className="chip" aria-pressed={inactive} disabled={!disabledCount && !inactive} onClick={() => setInactive(!inactive)}>{t('Inactive')} {disabledCount}</button>
          <p role="status">{accounts.length} {t("of")} {accountsData.length} {t("accounts")}{(roleFilter || unit || filter || inactive) && <>{' '}
            <button type="button" className="chip" onClick={() => { setRoleFilter(''); setUnit(''); setFilter(''); setInactive(false) }}>{t('Clear')}</button></>}</p>
          <Button disabled={busy} onClick={() => { setUsernameError(''); setDraft({ ...initialDraft }) }}>{t("Add staff")}</Button>
        </div>
        <ul className="compact-staff">{accounts.map(account => <li key={account.id} data-inactive={account.status !== 'ACTIVE' || undefined}>
          <span className="person-mark" aria-hidden="true">{account.firstName[0]}{account.lastName[0]}</span>
          <div className="staff-name"><strong>{account.displayName}</strong><small>{account.username}</small></div>
          <span className="staff-role">{account.role ? labelRole(account.role) : <small role="alert">{account.unknownRole} · {t('Role not supported by this version')}</small>}{account.status !== 'ACTIVE' && <small className="status-chip">{t(account.status === 'DEACTIVATED' ? 'Deactivated' : 'Unknown')}</small>}</span>
          {isPhysicianRole(account.role) ? <select aria-label={t('Department for') + ' ' + account.username} data-empty={!account.departmentId || undefined}
            value={account.departmentId ?? ''} disabled={busy || departmentResource.state.status !== 'success'} onChange={event => {
              const id = event.target.value || null
              confirm({ title: 'Update department assignment?', description: t('Apply this department assignment to') + ' ' + account.username + '.',
                action: 'Update assignment' }, () => void operate(signal => service.assignDepartment(account.id, id, signal), 'Department assignment saved.'))
            }}>
            <option value="">{t("Unassigned")}</option>
            {account.departmentId && !departments?.some(item => item.id === account.departmentId) &&
              <option value={account.departmentId} disabled>{t("Current department unavailable")}</option>}
            {departments?.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select> : <span />}
          <div className="staff-actions">
            {account.title === '⚠' && <small role="alert">{t('Unsupported optional value')}</small>}
            <button type="button" disabled={busy || account.title === '⚠' || !account.role} onClick={() => edit(account)}>{t("Edit")}</button>
            <button type="button" disabled={busy} onClick={() => { setResetAccount(account); setResetPassword('') }}>{t("Reset password")}</button>
            {(account.status === 'DEACTIVATED' || (account.status === 'ACTIVE' && canChangeAccountAccess(account)))
              && <button type="button" className={account.status === 'ACTIVE' ? 'danger' : undefined} disabled={busy} onClick={() => {
                const active = account.status !== 'ACTIVE'
                const label = active ? 'Activate' : 'Deactivate'
                confirm({ title: label + ' staff account?', description: t(label) + ' ' + account.username + '.',
                  action: label, danger: !active }, () => void operate(signal => service.setActive(account.id, active, signal), 'Account status updated.'))
              }}>{t(account.status === 'ACTIVE' ? 'Deactivate' : 'Activate')}</button>}
          </div>
        </li>)}</ul>
        {!accounts.length && <p>{t("No matching staff.")}</p>}
      </Card></div>
      {draft && <Modal title={t(draft.id ? 'Edit staff account' : 'Create staff account')} onClose={() => { if (!action.busy) setDraft(null) }}>
        {action.error && !usernameError && <Alert tone="error">{t(workflowMessage(action.error))}</Alert>}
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
      </Modal>}
      {resetAccount && <Modal title={t("Set temporary password for") + ' ' + resetAccount.username} onClose={() => { setResetAccount(null); setResetPassword('') }}>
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
      </Modal>}
    </>}
    </div>
    <div hidden={tab!==2}>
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
        <ul className="department-names live-department-list">{unitBars.filter(item => item.id !== '-').map(item => <li key={item.id}>{item.label} <b title={t('doctors')}>{item.value}</b></li>)}</ul>
      </Card>}
    </div>
    <div hidden={tab!==1}>
    {matrixResource.state.status === 'loading' && <p role="status">{t("Loading role permissions…")}</p>}
    {matrixResource.state.status === 'error' && <Alert tone="error">{t("Role permissions could not be loaded.")} {workflowMessage(matrixResource.state.error)}</Alert>}
    {matrix && <RolePermissionEditor matrix={matrix} busy={action.busy || matrixResource.state.status !== 'success'}
      onChange={(role, code, enabled) => {
        const label = enabled ? 'Grant' : 'Revoke'
        confirm({ title: label + ' role permission?', description: labelRole(role)+' · '+t(matrix.permissions.find(p=>p.code===code)?.description??code)+' · '+code,
          action: label + ' permission', danger: !enabled },
          () => void operate(signal => service.setRolePermission(role, code, enabled, signal), 'Role permissions updated.'))
      }} />}
    </div>
  </section>
}
