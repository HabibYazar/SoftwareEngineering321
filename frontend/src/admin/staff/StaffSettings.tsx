import { t } from '../../i18n/language'
import { useState } from 'react'
import { roleLabels } from '../../auth/routing'
import { isPhysicianRole, roles, type Role } from '../../auth/types'
import { Button, Card, TextField } from '../../components/ui'
import { demoPermissions, type DemoPermission, type StaffSnapshot } from './model'

interface SettingsProps {
  data: StaffSnapshot
  busy: boolean
  setPermission: (role: Role, permission: DemoPermission, enabled: boolean) => void
  addDepartment: (name: string) => Promise<boolean>
  setAssignment: (id: string, departmentId: string, assigned: boolean) => void
}

// Matris bir yönetim simülasyonudur. Uygulamanın gerçek rota izinleri bu bileşenden okunmaz.
export function StaffSettings({ data, busy, setPermission, addDepartment, setAssignment }: SettingsProps) {
  const permissions = Object.entries(demoPermissions) as [DemoPermission, string][]
  const physicians = data.staff.filter(person => isPhysicianRole(person.role))
  const [departmentName, setDepartmentName] = useState('')
  const [departmentError, setDepartmentError] = useState('')

  return <>
    <Card>
      <h2 id="demo-permission-heading">{t('Demo role-permission matrix')}</h2>
      <p className="muted">{t('Changes here affect this preview only. Administrator permissions are locked.')}</p>
      {/* Tek kontrol kümesi masaüstünde tablo, mobilde rol kartları olarak sunulur. */}
      <div className="permission-region" role="region" aria-labelledby="demo-permission-heading" tabIndex={0}>
        <table className="data-table permission-table" role="table">
          <thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">{t('Role')}</th>{permissions.map(([key, label]) => <th scope="col" role="columnheader" key={key}>{t(label)}</th>)}</tr></thead>
          <tbody role="rowgroup">{roles.map(role => <tr key={role} role="row">
            <th scope="row" role="rowheader">{t(roleLabels[role])}</th>
            {permissions.map(([permission, label]) => <td key={permission} role="cell">
              <label className="permission-control">
                <input type="checkbox" aria-label={t(roleLabels[role]) + ': ' + t(label)} disabled={busy || role === 'Administrator'}
                  checked={data.rolePermissions[role].includes(permission)}
                  onChange={event => setPermission(role, permission, event.target.checked)} />
                <span aria-hidden="true">{t(label)}</span>
              </label>
            </td>)}
          </tr>)}</tbody>
        </table>
      </div>
    </Card>
    <Card>
      <h2>{t('Demo departments and doctor assignments')}</h2>
      <form className="admin-filters" noValidate onSubmit={event => {
        event.preventDefault()
        if (busy) return
        if (!departmentName.trim()) { setDepartmentError(t('Enter a department name.')); return }
        void addDepartment(departmentName).then(saved => { if (saved) setDepartmentName('') })
      }}>
        <TextField label={t('New department name')} value={departmentName} required maxLength={100}
          disabled={busy} error={departmentError} onChange={event => { setDepartmentName(event.target.value); setDepartmentError('') }} />
        <div className="admin-actions"><Button type="submit" disabled={busy}>{t('Add demo department')}</Button></div>
      </form>
      <ul className="department-names">{data.departments.map(department => <li className="status-chip" key={department.id}>{department.name}</li>)}</ul>
      {physicians.length ? <div className="assignment-grid">{physicians.map(physician => <fieldset key={physician.id} disabled={busy}>
        <legend>{physician.displayName}</legend>
        {data.departments.map(department => <label key={department.id} className="registration-checkbox">
          <input type="checkbox" checked={physician.departmentIds.includes(department.id)}
            onChange={event => setAssignment(physician.id, department.id, event.target.checked)} />
          {department.name}
        </label>)}
      </fieldset>)}</div> : <p className="muted">{t('No demo doctors to assign.')}</p>}
    </Card>
  </>
}
