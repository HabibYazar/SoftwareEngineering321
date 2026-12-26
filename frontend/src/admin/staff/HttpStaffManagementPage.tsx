import { language, t, words } from '../../i18n/language'
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { availabilityColors, availabilityKeys, availabilityLabels, type AnalyticsService, type Availability, type DoctorActivity } from '../../analytics/model'
import '../../analytics/analytics.css'
import { staffManagementPath, workingHoursPath } from '../../auth/routing'
import { permissionNames, type Permission } from '../../auth/permissions'
import { isPhysicianRole, roles, type Role } from '../../auth/types'
import { ChartCard, Kpi } from '../../components/charts/ChartCard'
import { BarList, ChartEmpty, DonutChart } from '../../components/charts/Charts'
import { Pagination, SortHeader, useTable, type Sort } from '../../components/DataTable'
import { Dialog } from '../../components/Dialog'
import { useFeedback } from '../../components/FeedbackProvider'
import { MissingPermission } from '../../components/MissingPermission'
import { PageHeading } from '../../components/PageHeading'
import { useReportRefresh, type RefreshReport } from '../../components/refreshFeedback'
import { formatDate, formatDateTime, hospitalToday } from '../../components/time'
import { Alert, Button, Icon, IconButton } from '../../components/ui'
import { useResource } from '../../components/useResource'
import { workflowMessage } from '../../sprintWorkflows/http'
import { SelectField, useAction } from '../../sprintWorkflows/ui'
import { AvailabilityLabel } from '../../staff/FindDoctorPage'
import { RolePermissionEditor, staffRoleLabel } from '../RolePermissionEditor'
import type { ApiDepartment, ApiStaffAccount, ApiStaffService } from '../httpAdminService'
import { DepartmentPanel } from './DepartmentPanel'
import { isOwnStaffAccount } from './model'
import { ResetPasswordDialog, StaffAccountDialog } from './StaffDialogs'
import './staffManagement.css'

type View = 'staff' | 'departments' | 'permissions'
const views: Record<View, string> = { staff: 'Staff', departments: 'Departments', permissions: 'Role Permissions' }
const viewPermissions: Record<View, Permission> = { staff: 'manageDemoStaff', departments: 'manageDepartments', permissions: 'manageRolePermissions' }
type Column = 'displayName' | 'role' | 'department' | 'availability' | 'status'
interface Row { account: ApiStaffAccount; role: string; department: string | null; doctor?: DoctorActivity; unbookable?: boolean }
type Panel = { kind: 'details'; id: string } | { kind: 'edit'; id: string } | { kind: 'create' } | { kind: 'password'; id: string }

const statusLabels: Record<string, string> = { ACTIVE: 'Active', DEACTIVATED: 'Deactivated' }
const statusLabel = (status: string) => t(statusLabels[status]) ?? t('Unknown')
const readColumn = (row: Row, column: Column) => column === 'displayName' ? row.account.displayName : column === 'role' ? row.role
  : column === 'department' ? row.department : column === 'status' ? statusLabel(row.account.status) : row.doctor ? t(availabilityLabels[row.doctor.availability]) : null
const byName: Sort<Column> = { column: 'displayName', descending: false }
const initials = (account: ApiStaffAccount) => (account.firstName.slice(0, 1) + account.lastName.slice(0, 1)).toLocaleUpperCase('tr-TR')
const noFilters = { text: '', role: '', department: '', status: '', availability: '' }

function StatusLabel({ status }: { status: string }) {
  return <span className="state-label" style={{ '--swatch': status === 'ACTIVE' ? 'var(--status-available)' : 'var(--status-cancelled)' } as CSSProperties}>{statusLabel(status)}</span>
}

// Hesaplar, departmanlar ve izin matrisi ayrı izinlerdir; her bölüm yalnızca kendi izni varsa yüklenir ve gösterilir.
export function HttpStaffManagementPage({ service, analytics, username, can, canRename, onPermissionsChange, refreshVersion, reportRefresh, onRenameSelf }: {
  service: ApiStaffService; analytics?: AnalyticsService; username: string | null; refreshVersion: number; reportRefresh?: RefreshReport
  can: (permission: Permission) => boolean; canRename: boolean; onPermissionsChange?: () => void
  onRenameSelf?: (previous: string, next: string) => void
}) {
  const [chosen, setView] = useState<View>('staff')
  const allowed = (Object.keys(views) as View[]).filter(key => can(viewPermissions[key]))
  const view = allowed.includes(chosen) ? chosen : allowed[0]
  const mayManageAccounts = can('manageDemoStaff')
  const mayManageDepartments = can('manageDepartments')
  const mayManageMatrix = can('manageRolePermissions')
  // Departman listesi ve hekimlerin görev durumu doktor dizini iznine bağlıdır.
  const mayReadDirectory = can('viewDoctors')
  const [panel, setPanel] = useState<Panel | null>(null)
  const { confirm } = useFeedback()
  const action = useAction()

  const loadAccounts = useCallback((signal: AbortSignal) => service.list(signal), [service])
  const loadDepartments = useCallback((signal: AbortSignal) => service.departments(signal), [service])
  const loadMatrix = useCallback((signal: AbortSignal) => service.matrix(signal), [service])
  // Görev durumu vardiya kayıtlarından gelir ve yalnızca hekimler için vardır.
  const loadActivity = useCallback((signal: AbortSignal) => { const today = hospitalToday(); return analytics!.staffActivity({ from: today, to: today }, signal) }, [analytics])
  const accountResource = useResource(mayManageAccounts ? loadAccounts : null, refreshVersion)
  const departmentResource = useResource(mayReadDirectory && (mayManageAccounts || mayManageDepartments) ? loadDepartments : null, refreshVersion)
  const matrixResource = useResource(mayManageMatrix ? loadMatrix : null, refreshVersion)
  const activityResource = useResource(analytics && mayManageAccounts && mayReadDirectory ? loadActivity : null, refreshVersion)
  const statuses = [accountResource.state.status, departmentResource.state.status, matrixResource.state.status, activityResource.state.status]
  useReportRefresh(reportRefresh, refreshVersion, action.busy || statuses.includes('loading') ? 'loading'
    : statuses.includes('error') ? 'error' : 'success')

  const busy = action.busy || accountResource.state.status !== 'success'
  const accounts = accountResource.lastSuccess?.data
  const departments = departmentResource.lastSuccess?.data
  const matrix = matrixResource.lastSuccess?.data
  const activity = activityResource.lastSuccess?.data
  // Matrisi göremeyen hesap için ayrı Doctor rolü (V21) varsayılır.
  const distinctDoctor = matrix?.roles.some(item => item.role === 'Doctor') ?? !mayManageMatrix
  const labelRole = (role: Role) => staffRoleLabel(role, distinctDoctor)

  // Kullanıcı kendi adını değiştirse de hesabı kimliğiyle tanınır; kendi rolünü ve durumunu değiştiremez.
  const ownMatch = accounts?.find(account => isOwnStaffAccount(username, account.username))?.id
  const ownId = useRef<string>(undefined)
  useLayoutEffect(() => { if (ownMatch) ownId.current = ownMatch }, [ownMatch])
  const identified = username && (ownMatch ?? ownId.current)
  const canChangeAccess = (account: Pick<ApiStaffAccount, 'id' | 'username'>) =>
    Boolean(identified && identified !== account.id && !isOwnStaffAccount(username, account.username))

  function refresh() {
    accountResource.retry(); departmentResource.retry(); matrixResource.retry()
    if (analytics) activityResource.retry()
  }
  function operate(operation: (signal: AbortSignal) => Promise<unknown>, success: string) {
    return action.run(operation, () => { setPanel(null); refresh(); return success })
  }

  const rows: Row[] = useMemo(() => {
    const names = new Map(departments?.map(item => [item.id, item.name]))
    const doctors = new Map(activity?.doctors.map(doctor => [doctor.id, doctor]))
    return accounts?.map(account => ({ account, role: staffRoleLabel(account.role, distinctDoctor), doctor: account.status === 'ACTIVE' ? doctors.get(account.staffMemberId) : undefined,
      // FR-12.8: the activity read holds every doctor who can be booked (active account, active department).
      unbookable: Boolean(activity) && isPhysicianRole(account.role) && !doctors.has(account.staffMemberId),
      department: account.departmentId ? names.get(account.departmentId) ?? t('Department unavailable') : null })) ?? []
  }, [accounts, departments, activity, distinctDoctor, language()])
  const target = panel && panel.kind !== 'create' ? rows.find(row => row.account.id === panel.id) : undefined

  function toggle(account: ApiStaffAccount) {
    const active = account.status !== 'ACTIVE'
    confirm({ title: active ? t('Activate the staff account?') : t('Deactivate the staff account?'), description: active ? t('{0} will be able to sign in again.', account.displayName)
      : t('{0} will be signed out and cannot sign in until the account is activated again.', account.displayName), action: active ? t('Activate') : t('Deactivate'), danger: !active },
    () => void operate(signal => service.setActive(account.id, active, signal), t('Account status updated.')))
  }

  return <section className="admin-page" aria-labelledby="page-title">
    <PageHeading path={staffManagementPath} actions={mayManageAccounts && <Button disabled={busy} onClick={() => setPanel({ kind: 'create' })}><Icon name="userPlus" /> {t('Add staff')}</Button>} />
    {accounts && !identified && <Alert>{t('Sign in again to enable role changes and deactivation.')}</Alert>}
    {allowed.length > 1 && <div className="segmented" role="group" aria-label={t('View')}>{allowed.map(key =>
      <button key={key} type="button" aria-pressed={view === key} onClick={() => setView(key)}>{t(views[key])}</button>)}</div>}

    {view === 'staff' && <>
      {accountResource.state.status === 'loading' && !accounts && <p className="resource-loading" role="status">{t('Loading staff accounts…')}</p>}
      {accountResource.state.status === 'error' && <div className="admin-feedback"><Alert tone="error">{workflowMessage(accountResource.state.error)}</Alert>
        <Button variant="secondary" onClick={refresh}>{t('Try again')}</Button></div>}
      {activityResource.state.status === 'error' && <Alert tone="warning">{t('Duty status could not be loaded. {0}', workflowMessage(activityResource.state.error))}</Alert>}
      {accounts && <StaffOverview rows={rows} activity={activity?.doctors} onOpen={id => setPanel({ kind: 'details', id })} onEdit={id => setPanel({ kind: 'edit', id })} busy={busy} />}
    </>}
    {view === 'departments' && (!mayReadDirectory ? <MissingPermission permissions={['viewDoctors']} subject={t('Managing departments')} />
      : departments ? <DepartmentPanel service={service} departments={departments} accounts={accounts}
      busy={action.busy || departmentResource.state.status !== 'success'} onSaved={refresh} />
      : <ResourceState resource={departmentResource} label={t('departments')} />)}
    {view === 'permissions' && (matrix ? <RolePermissionEditor matrix={matrix} busy={action.busy || matrixResource.state.status !== 'success'}
      onChange={(role, code, enabled) => {
        const name = t(matrix.permissions.find(item => item.code === code)?.description ?? permissionNames[code] ?? words(code))
        confirm({ title: enabled ? t('Grant the role permission?') : t('Revoke the role permission?'), description: enabled ? t('Grant “{0}” for {1}.', name, labelRole(role)) : t('Revoke “{0}” for {1}.', name, labelRole(role)), action: enabled ? t('Grant permission') : t('Revoke permission'), danger: !enabled },
          () => void operate(signal => service.setRolePermission(role, code, enabled, signal), t('Role permissions updated.'))
            .then(saved => { if (saved) onPermissionsChange?.() }))
      }} /> : <ResourceState resource={matrixResource} label={t('role permissions')} />)}

    {panel?.kind === 'details' && target && <StaffDetails row={target} departments={departments} canAssign={mayManageDepartments} canOpenHours={can('manageWorkingHours')} busy={busy} error={t(action.error?.message)}
      canDeactivate={canChangeAccess(target.account)} own={identified === target.account.id} onClose={() => { action.clear(); setPanel(null) }}
      onEdit={() => setPanel({ kind: 'edit', id: target.account.id })} onPassword={() => setPanel({ kind: 'password', id: target.account.id })} onToggle={() => toggle(target.account)}
      onDepartment={departmentId => confirm({ title: t('Update department assignment?'), description: t('Apply this department assignment to {0}.', target.account.displayName),
        action: t('Update assignment') }, () => void operate(signal => service.assignDepartment(target.account.id, departmentId, signal), t('Department assignment saved.')))} />}
    {(panel?.kind === 'create' || panel?.kind === 'edit' && target) && accounts && <StaffAccountDialog key={target?.account.id ?? 'new'} service={service}
      account={target?.account} accounts={accounts} roles={roles.filter(role => role !== 'Doctor' || distinctDoctor || target?.account.role === 'Doctor')} labelRole={labelRole}
      usernameLocked={Boolean(target && !canRename)} roleLocked={Boolean(target && !canChangeAccess(target.account))} signedIn={Boolean(username)} onClose={() => setPanel(null)}
      onSaved={saved => {
        if (target && username && identified === target.account.id && saved.username !== username) onRenameSelf?.(username, saved.username)
        setPanel(null); refresh()
      }} />}
    {panel?.kind === 'password' && target && <ResetPasswordDialog service={service} account={target.account} onClose={() => setPanel(null)} onSaved={() => { setPanel(null); refresh() }} />}
  </section>
}

function ResourceState({ resource, label }: { resource: { state: { status: string; error?: unknown }; retry: () => void }; label: string }) {
  return resource.state.status === 'error' ? <div className="admin-feedback"><Alert tone="error">{workflowMessage(resource.state.error)}</Alert>
    <Button variant="secondary" onClick={resource.retry}>{t('Try again')}</Button></div> : <p className="resource-loading" role="status">{t('Loading {0}…', label)}</p>
}

function UnbookableLabel() {
  return <span className="state-label" style={{ '--swatch': 'var(--status-cancelled)' } as CSSProperties}>{t('Cannot be booked')}</span>
}

function StaffOverview({ rows, activity, busy, onOpen, onEdit }: {
  rows: Row[]; activity?: DoctorActivity[]; busy: boolean; onOpen: (id: string) => void; onEdit: (id: string) => void
}) {
  const [filters, setFilters] = useState(noFilters)
  const set = (values: Partial<typeof noFilters>) => setFilters(previous => ({ ...previous, ...values }))
  const active = rows.filter(row => row.account.status === 'ACTIVE')
  const doctors = active.filter(row => row.doctor)
  const available = (key: Availability) => doctors.filter(row => row.doctor!.availability === key).length
  const tally = (items: Row[], name: (row: Row) => string) => {
    const counts = new Map<string, number>()
    for (const row of items) counts.set(name(row), (counts.get(name(row)) ?? 0) + 1)
    return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'tr'))
  }
  const roleCounts = tally(active, row => row.role)
  const departmentCounts = tally(active.filter(row => isPhysicianRole(row.account.role)), row => row.department ?? 'Unassigned')
  const departmentNames = [...new Set(rows.flatMap(row => row.department ? [row.department] : []))].sort((a, b) => a.localeCompare(b, 'tr'))
  const shown = useMemo(() => {
    const words = filters.text.trim().toLocaleLowerCase('tr-TR').split(/\s+/).filter(Boolean)
    return rows.filter(row => (!filters.role || row.account.role === filters.role) && (!filters.department || (row.department ?? 'none') === filters.department)
      && (!filters.status || row.account.status === filters.status) && (!filters.availability || row.doctor?.availability === filters.availability)
      && words.every(word => [row.account.displayName, row.account.username, row.account.specialty ?? '', row.account.title ?? '']
        .some(value => value.toLocaleLowerCase('tr-TR').includes(word))))
  }, [rows, filters])
  const table = useTable(shown, byName, readColumn)
  const bars = (title: string, name: string, description: string, counts: [string, number][]) =>
    <ChartCard title={title} description={description} table={{ head: [name, t('Staff')], rows: counts }}>
      {({ expanded }) => counts.length ? <BarList label={title} expanded={expanded} rows={counts.map(([label, value]) => ({ key: label, label,
        parts: [{ key: 'staff', label: t('Staff'), color: 'var(--series-1)', value }] }))} /> : <ChartEmpty>{t('No active staff.')}</ChartEmpty>}</ChartCard>

  return <>
    <div className="kpi-grid">
      <Kpi label={t('Total Staff')} value={rows.length} detail={t('{0} deactivated', rows.length - active.length)} icon="users" />
      <Kpi label={t('Active Staff')} value={active.length} detail={rows.length ? t('{0}% of accounts', Math.round(100 * active.length / rows.length)) : undefined} icon="check" status="var(--status-available)" />
      <Kpi label={t('Doctors on Duty')} value={activity ? doctors.filter(row => row.doctor!.dutyUntil).length : '–'} detail={t('On shift or on call now')} icon="calendarShift" />
      <Kpi label={t('Available Doctors')} value={activity ? available('AVAILABLE') : '–'} detail={t('On shift, not in an examination')} icon="stethoscope" />
      <Kpi label={t('Departments Staffed')} value={departmentCounts.filter(([name]) => name !== 'Unassigned').length} detail={t('{0} doctors unassigned', new Map(departmentCounts).get('Unassigned') ?? 0)} icon="hospital" />
    </div>
    <div className="chart-grid-layout staff-charts" style={{ '--columns': 3 } as CSSProperties}>
      {bars(t('Role Distribution'), t('Role'), t('Active accounts'), roleCounts)}
      {bars(t('Department Distribution'), t('Department'), t('Active doctors'), departmentCounts.map(([name, value]) => [name === 'Unassigned' ? t(name) : name, value]))}
      <ChartCard title={t('Doctor Availability')} description={t('Right now, from planned shifts')} table={{ head: [t('Availability'), t('Doctors')], rows: availabilityKeys.map(key => [t(availabilityLabels[key]), available(key)]) }}>
        {({ hidden, toggle }) => doctors.length ? <DonutChart label={t('Doctors by availability')} unit={t('Doctors')} hidden={hidden} onToggle={toggle}
          slices={availabilityKeys.map(key => ({ key, label: t(availabilityLabels[key]), color: availabilityColors[key], value: available(key) }))} />
          : <ChartEmpty>{activity ? t('No active doctors.') : t('Duty status is not available.')}</ChartEmpty>}
      </ChartCard>
    </div>
    <section className="table-card" aria-labelledby="staff-table">
      <div className="table-toolbar"><h2 id="staff-table">{t('Staff Directory')}</h2><span className="muted" role="status">{t('{0} of {1}', shown.length, rows.length)}</span></div>
      <div className="filter-row table-filters" role="search" aria-label={t('Filter staff')}>
        <div className="field"><label htmlFor="staff-search">{t('Search')}</label><span className="search-field"><Icon name="search" />
          <input id="staff-search" className="text-field" type="search" placeholder={t('Name, username or specialty')} value={filters.text} onChange={event => set({ text: event.target.value })} /></span></div>
        <SelectField label={t('Role')} value={filters.role} onChange={event => set({ role: event.target.value })}>
          <option value="">{t('All roles')}</option>{[...new Map(rows.map(row => [row.role, row.account.role]))].sort((a, b) => a[0].localeCompare(b[0], 'tr')).map(([name, role]) => <option key={name} value={role}>{name}</option>)}</SelectField>
        <SelectField label={t('Department')} value={filters.department} onChange={event => set({ department: event.target.value })}>
          <option value="">{t('All departments')}</option>{departmentNames.map(name => <option key={name}>{name}</option>)}<option value="none">{t('No department')}</option></SelectField>
        <SelectField label={t('Account status')} value={filters.status} onChange={event => set({ status: event.target.value })}>
          <option value="">{t('Any status')}</option>{Object.entries(statusLabels).map(([key, label]) => <option key={key} value={key}>{t(label)}</option>)}</SelectField>
        {activity && <SelectField label={t('Availability')} value={filters.availability} onChange={event => set({ availability: event.target.value })}>
          <option value="">{t('Any availability')}</option>{availabilityKeys.map(key => <option key={key} value={key}>{t(availabilityLabels[key])}</option>)}</SelectField>}
        {Object.values(filters).some(value => value.trim()) && <Button variant="tertiary" onClick={() => setFilters(noFilters)}>{t('Clear filters')}</Button>}
      </div>
      <div className="table-scroll" role="region" aria-labelledby="staff-table" tabIndex={0}>
        <table className="data-table staff-directory"><thead><tr>
          <SortHeader column="displayName" sort={table.sort} onSort={table.setSort}>{t('Staff Member')}</SortHeader>
          <SortHeader column="role" sort={table.sort} onSort={table.setSort}>{t('Role')}</SortHeader>
          <SortHeader column="department" sort={table.sort} onSort={table.setSort}>{t('Department')}</SortHeader>
          <SortHeader column="availability" sort={table.sort} onSort={table.setSort}>{t('Duty Status')}</SortHeader>
          <SortHeader column="status" sort={table.sort} onSort={table.setSort}>{t('Account')}</SortHeader>
          <th scope="col">{t('Actions')}</th>
        </tr></thead><tbody>{table.rows.map(row => <tr key={row.account.id}>
          <th scope="row"><span className="staff-person"><span className="staff-avatar" aria-hidden="true">{initials(row.account)}</span>
            <span><button type="button" className="link-button" aria-haspopup="dialog" onClick={() => onOpen(row.account.id)}>{row.account.displayName}</button><small>{row.account.username}</small></span></span></th>
          <td>{row.role}</td><td>{row.department ?? '–'}{row.account.specialty && <small className="muted staff-specialty">{row.account.specialty}</small>}</td>
          <td>{row.doctor ? <AvailabilityLabel value={row.doctor.availability} /> : row.unbookable ? <UnbookableLabel /> : '–'}</td><td><StatusLabel status={row.account.status} /></td>
          <td><div className="admin-actions">
            <IconButton icon="eye" label={t('View {0}', row.account.displayName)} aria-haspopup="dialog" onClick={() => onOpen(row.account.id)} />
            <IconButton icon="edit" label={t('Edit {0}', row.account.displayName)} aria-haspopup="dialog" disabled={busy} onClick={() => onEdit(row.account.id)} />
          </div></td>
        </tr>)}</tbody></table>
        {!shown.length && <p className="table-empty">{t('No staff match these filters.')}</p>}
      </div>
      {shown.length > 10 && <Pagination {...table.pagination} />}
    </section>
  </>
}

function StaffDetails({ row, departments, canAssign, canOpenHours, busy, own, error, canDeactivate, onClose, onEdit, onPassword, onToggle, onDepartment }: {
  row: Row; departments?: ApiDepartment[]; canAssign: boolean; canOpenHours: boolean; busy: boolean; own: boolean; error?: string; canDeactivate: boolean
  onClose: () => void; onEdit: () => void; onPassword: () => void; onToggle: () => void; onDepartment: (id: string | null) => void
}) {
  const { account, doctor } = row
  const active = account.status === 'ACTIVE'
  return <Dialog className="app-drawer" title={account.displayName} description={(account.specialty ? row.role + ' · ' + account.specialty : row.role)} onClose={onClose}>
    {error && <Alert tone="error">{error}</Alert>}
    <dl className="detail-list">
      <dt>{t('Account')}</dt><dd><StatusLabel status={account.status} /></dd>
      <dt>{t('Username')}</dt><dd>{account.username}{own && ' ' + t('(you)')}</dd>
      <dt>{t('Title')}</dt><dd>{account.title || '–'}</dd>
      <dt>{t('Role')}</dt><dd>{row.role}</dd>
      {isPhysicianRole(account.role) && <><dt>{t('Specialty')}</dt><dd>{account.specialty || t('Not specified')}</dd></>}
      {isPhysicianRole(account.role) && departments && !canAssign && <><dt>{t('Department')}</dt><dd>{row.department ?? t('Unassigned')}</dd></>}
      {row.unbookable && <><dt>{t('New appointments')}</dt><dd><UnbookableLabel /></dd></>}
      {account.createdAt && <><dt>{t('Account created')}</dt><dd>{formatDate(account.createdAt)}</dd></>}
    </dl>
    {doctor && <><h3>{t('Duty')}</h3><dl className="detail-list">
      <dt>{t('Status')}</dt><dd><AvailabilityLabel value={doctor.availability} /></dd>
      <dt>{t('On duty until')}</dt><dd>{doctor.dutyUntil ? formatDateTime(doctor.dutyUntil) : t('Not on duty')}</dd>
      <dt>{t('Next shift')}</dt><dd>{doctor.nextDutyAt ? formatDateTime(doctor.nextDutyAt) : t('No shift planned')}</dd>
    </dl>{canOpenHours && <p><a href={'#' + workingHoursPath}>{t('Doctor working hours')}</a></p>}</>}
    {isPhysicianRole(account.role) && departments && canAssign && <SelectField label={t('Department')} value={account.departmentId ?? ''} disabled={busy}
      onChange={event => onDepartment(event.target.value || null)}>
      <option value="">{t('Unassigned')}</option>
      {account.departmentId && !departments.some(item => item.id === account.departmentId) && <option value={account.departmentId} disabled>{t('Current department unavailable')}</option>}
      {departments.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </SelectField>}
    <div className="dialog-actions staff-actions">
      <Button disabled={busy} onClick={onEdit}><Icon name="edit" /> {t('Edit')}</Button>
      <Button variant="secondary" disabled={busy} onClick={onPassword}><Icon name="key" /> {t('Reset password')}</Button>
      {(account.status === 'DEACTIVATED' || active && canDeactivate) && <Button variant={active ? 'danger' : 'secondary'} disabled={busy} onClick={onToggle}>
        <Icon name="power" />{active ? ' ' + t('Deactivate') : ' ' + t('Activate')}</Button>}
    </div>
    {own && <p className="field-hint">{t('You cannot deactivate your own account or change your own role.')}</p>}
  </Dialog>
}
