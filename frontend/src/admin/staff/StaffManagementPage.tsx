import { t } from '../../i18n'
import { useCallback, useState } from 'react'
import { roleLabels } from '../../auth/routing'
import { roles, type Role } from '../../auth/types'
import { useResource } from '../../components/useResource'
import { useFeedback } from '../../components/FeedbackProvider'
import { useReportRefresh, type RefreshReport } from '../../components/refreshFeedback'
import { Alert, Button, Card, TextField } from '../../components/ui'
import { useAction } from '../../sprintWorkflows/ui'
import { DemoStaffError, filterDemoStaff, isOwnStaffAccount, type DemoStaff, type StaffManagementService } from './model'
import { StaffForm } from './StaffForm'
import { StaffSettings } from './StaffSettings'

// Bu sayfanın servis seçimi gerçek hesap yönetimi için ağ isteği oluşturamaz.
export function StaffManagementPage({ service, username, refreshVersion, reportRefresh, onRenameSelf }: {
  service: StaffManagementService | null; username: string | null; refreshVersion: number; reportRefresh?: RefreshReport
  onRenameSelf?: (previous: string, next: string) => void
}) {
  const load = useCallback((signal: AbortSignal) => service!.list(signal), [service])
  const { state, retry, lastSuccess } = useResource(service ? load : null, refreshVersion)
  useReportRefresh(reportRefresh, refreshVersion, state.status, true)
  const [query, setQuery] = useState('')
  const [role, setRole] = useState<Role | ''>('')
  const [form, setForm] = useState<DemoStaff | null | undefined>(undefined)
  const { confirm } = useFeedback()
  const action = useAction(error => error instanceof DemoStaffError ? error.message : 'Unable to complete this demo operation.')
  const busy = action.busy || !username
  const data = lastSuccess?.data ?? null
  const people = data ? filterDemoStaff(data.staff, query, role) : []

  // Başarısız yazmada form açık kalır. Başarılı yazma yalnızca sentetik listeyi yeniden yükler.
  function operate(operation: () => Promise<void>, success: string, closeForm = false, afterSave?: () => void) {
    return action.run(operation, () => {
      afterSave?.()
      if (closeForm) setForm(undefined)
      retry()
      return success
    })
  }

  function openForm(record: DemoStaff | null) {
    action.clear()
    setForm(record)
  }

  return <section className="intro admin-page" aria-labelledby="page-title">
    <div className="page-heading">
      <h1 id="page-title" tabIndex={-1}>{t("Staff management")}</h1>
      <p className="muted">{t("Manage synthetic accounts, roles and doctor assignments.")}</p>
    </div>
    {!service ? <Alert>{t("Staff management is unavailable. This release has no approved staff management API.")}</Alert> : <>
      <Alert tone="warning">{t("DEMO MODE — All staff, permission and assignment changes are simulated.")}</Alert>
      {!username && <Alert>{t("Sign in as a demo Administrator to manage staff.")}</Alert>}
      {form !== undefined && <StaffForm key={form?.id ?? 'new'} record={form} busy={busy}
        roleLocked={!!form && isOwnStaffAccount(username, form.username)}
        save={input => void operate(() => service.save(input, form?.id), 'Demo staff account saved.', true, () => {
          if (form && isOwnStaffAccount(username, form.username)) onRenameSelf?.(form.username, input.username)
        })}
        cancel={() => { setForm(undefined); action.clear() }} />}
      <Card>
        <div className="admin-heading-row">
          <h2 id="staff-table-heading">{t("Demo staff accounts")}</h2>
          <Button disabled={busy} onClick={() => openForm(null)}>{t("Add demo staff")}</Button>
        </div>
        <div className="admin-filters staff-filters">
          <TextField label={t("Search demo staff")} type="search" value={query} onChange={event => setQuery(event.target.value)} />
          <div className="field">
            <label htmlFor="demo-staff-filter">{t("Filter by role")}</label>
            <select className="text-field" id="demo-staff-filter" value={role}
              onChange={event => setRole(event.target.value as Role | '')}>
              <option value="">{t("All roles")}</option>
              {roles.map(item => <option key={item} value={item}>{t(roleLabels[item])}</option>)}
            </select>
          </div>
        </div>
        {state.status === 'loading' && <p className="resource-loading" role="status">{t("Loading demo staff…")}</p>}
        {state.status === 'error' && <div className="admin-feedback">
          <Alert tone="error">{t("Unable to load demo staff.")}</Alert><Button onClick={retry}>{t("Try again")}</Button>
        </div>}
        {data && (people.length ? <div className="table-scroll" role="region" aria-labelledby="staff-table-heading" tabIndex={0}>
          <table className="data-table staff-table">
            <thead><tr><th scope="col">{t("Staff member")}</th><th scope="col">{t("Role")}</th><th scope="col">{t("Status")}</th><th scope="col">{t("Demo actions")}</th></tr></thead>
            <tbody>{people.map(person => {
              const own = isOwnStaffAccount(username, person.username)
              return <tr key={person.id}>
              <th scope="row"><strong>{person.displayName}</strong><small className="muted">{person.username}</small></th>
              <td><span className="role-chip">{t(roleLabels[person.role])}</span></td>
              <td><span className="status-chip" data-status={person.active ? 'Active' : 'Inactive'}>{t(person.active ? 'Active' : 'Inactive')}</span></td>
              <td><div className="admin-actions">
                <Button variant="secondary" disabled={busy} onClick={() => openForm(person)}>{t("Edit")}</Button>
                {own ? <span className="muted staff-account-note">{t("Your account stays active.")}</span>
                  : <Button variant={person.active ? 'danger' : 'secondary'} disabled={busy} onClick={() => {
                    const change = () => void operate(() => service.setActive(person.id, !person.active), person.active
                      ? 'Demo account deactivated.' : 'Demo account activated.')
                    if (person.active) confirm({ title: 'Deactivate demo account?', description: person.username + ' will be marked inactive in this demo.',
                      action: 'Deactivate', danger: true }, change)
                    else change()
                  }}>{t(person.active ? 'Deactivate' : 'Activate')}</Button>}
                <Button variant="tertiary" disabled={busy || !person.active} onClick={() => {
                  confirm({ title: 'Simulate a password reset?', description: 'This demo action does not change a password, generate credentials, or send email.',
                    action: 'Simulate reset' }, () => {
                    void operate(() => service.requestPasswordReset(person.id),
                      'Demo password reset simulated. No password was changed or generated, and no email was sent.')
                  })
                }}>{t("Request reset")}</Button>
              </div></td>
            </tr>
            })}</tbody>
          </table>
        </div> : <p className="muted" role="status">{t("No demo staff match these filters.")}</p>)}
      </Card>
      {data && <StaffSettings data={data} busy={busy}
        addDepartment={name => operate(() => service.addDepartment(name), 'Demo department added.')}
        setPermission={(target, permission, enabled) => {
          const change = () => void operate(() => service.setPermission(target, permission, enabled), 'Demo permission preview updated.')
          if (enabled) change()
          else confirm({ title: 'Remove demo permission?', description: 'This changes the preview role only.',
            action: 'Remove permission', danger: true }, change)
        }}
        setAssignment={(id, departmentId, assigned) => {
          const change = () => void operate(() => service.setAssignment(id, departmentId, assigned), 'Demo doctor assignment updated.')
          if (assigned) change()
          else confirm({ title: 'Remove demo department assignment?', description: 'This removes the assignment from the synthetic staff record.',
            action: 'Remove assignment', danger: true }, change)
        }} />}
    </>}
  </section>
}
