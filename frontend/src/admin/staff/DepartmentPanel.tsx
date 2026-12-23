import { t } from '../../i18n/language'
import { useState } from 'react'
import { isPhysicianRole } from '../../auth/types'
import { Button, TextField } from '../../components/ui'
import { useAction } from '../../sprintWorkflows/ui'
import type { ApiDepartment, ApiStaffAccount, ApiStaffService } from '../httpAdminService'

export function DepartmentPanel({ service, departments, accounts, busy, onSaved }: {
  service: ApiStaffService; departments: ApiDepartment[]; accounts?: ApiStaffAccount[]; busy: boolean; onSaved: () => void
}) {
  const action = useAction()
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const locked = busy || action.busy
  // Hesap listesi yalnızca hesap yönetimi izniyle gelir; yoksa sayı sütunu gösterilmez.
  const doctors = (id: string) => accounts?.filter(account => account.departmentId === id && account.status === 'ACTIVE' && isPhysicianRole(account.role)).length
  return <section className="table-card" aria-labelledby="department-table">
    <div className="table-toolbar"><h2 id="department-table">{t('Departments')}</h2><span className="muted">{departments.length}</span></div>
    <form className="filter-row table-filters" onSubmit={event => {
      event.preventDefault()
      if (action.pending()) return
      const next = name.trim().replace(/\s+/g, ' ')
      if (!next) { setError(t('Enter a department name.')); return }
      if (departments.some(item => item.name.toLocaleLowerCase('tr-TR') === next.toLocaleLowerCase('tr-TR'))) {
        setError(t('A department with this name already exists.')); return
      }
      void action.run(signal => service.createDepartment(next, signal), () => { setName(''); onSaved(); return t('Department created.') })
    }}>
      <TextField label={t('New department')} value={name} maxLength={100} required disabled={locked} error={error || action.fieldError('name')}
        onChange={event => { setName(event.target.value); setError('') }} />
      <Button type="submit" disabled={locked} loading={action.busy}>{t('Add department')}</Button>
    </form>
    <div className="table-scroll" role="region" aria-labelledby="department-table" tabIndex={0}>
      <table className="data-table"><thead><tr><th scope="col">{t('Department')}</th>{accounts && <th scope="col">{t('Active Doctors')}</th>}</tr></thead>
        <tbody>{departments.map(item => <tr key={item.id}><th scope="row">{item.name}</th>{accounts && <td>{doctors(item.id)}</td>}</tr>)}</tbody></table>
      {!departments.length && <p className="table-empty">{t('No departments yet.')}</p>}
    </div>
  </section>
}
