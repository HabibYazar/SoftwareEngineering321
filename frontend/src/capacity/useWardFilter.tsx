import { t } from '../i18n/language'
import { useState } from 'react'
import { noDepartment, type BedCapacity } from '../analytics/model'
import { SelectField } from '../sprintWorkflows/ui'

// Bölüm ve servis süzgeci sayfadaki sayılara, grafiklere ve tabloya birlikte uygulanır.
export function useWardFilter(data: Pick<BedCapacity, 'wards' | 'departments'>) {
  const [department, setDepartment] = useState('')
  const [wardId, setWardId] = useState('')
  const inDepartment = data.wards.filter(ward => !department || (ward.departmentId ?? 'none') === department)
  const wards = inDepartment.filter(ward => !wardId || ward.id === wardId)
  return {
    department, wardId, setWardId, wards, filtered: wards.length !== data.wards.length,
    filters: <div className="filter-row">
      <SelectField label={t('Department')} value={department} onChange={event => { setDepartment(event.target.value); setWardId('') }}>
        <option value="">{t('All departments')}</option>
        {data.departments.map(item => <option key={item.id ?? 'none'} value={item.id ?? 'none'}>{item.name ?? t(noDepartment)}</option>)}
      </SelectField>
      <SelectField label={t('Ward')} value={wardId} onChange={event => setWardId(event.target.value)}>
        <option value="">{t('All wards')}</option>
        {inDepartment.map(ward => <option key={ward.id} value={ward.id}>{ward.name}</option>)}
      </SelectField>
    </div>,
  }
}
