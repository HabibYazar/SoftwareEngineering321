import { t } from '../i18n'
import { useState } from 'react'
import { roleLabels } from '../auth/routing'
import { roles, type Role } from '../auth/types'
import { Card } from '../components/ui'
import type { ApiRoleMatrix } from './httpAdminService'
import './rolePermissionEditor.css'

export function staffRoleLabel(role: Role) {
  return t(roleLabels[role])
}

const categoryLabel = (module: string) => t(module.replaceAll('_', ' ').toLowerCase().replace(/^./, first => first.toUpperCase()))

/** All roles and all permissions in one view: a role is a row, a permission is a numbered column. */
export function RolePermissionEditor({ matrix, busy, onChange }: {
  matrix: ApiRoleMatrix; busy: boolean; onChange: (role: Role, code: string, enabled: boolean) => void
}) {
  const [search, setSearch] = useState('')
  const [compared, setCompared] = useState<Role[]>([])
  const [pointed, setPointed] = useState('')
  const [pinned, setPinned] = useState('')
  const modules = [...new Set(matrix.permissions.map(item => item.module))]
  // Columns stay grouped even if the server returns the catalogue in another order.
  const columns = modules.flatMap(module => matrix.permissions.filter(item => item.module === module)
    .map((item, i) => ({ ...item, first: i === 0 }))).map((item, i) => ({ ...item, number: i + 1 }))
  const grants = (role: Role) => matrix.roles.find(row => row.role === role)?.permissions
  const query = search.trim().toLowerCase()
  const matches = (item: typeof columns[number]) => !query
    || [item.code, item.story, item.description, t(item.description), categoryLabel(item.module)].join(' ').toLowerCase().includes(query)
  const [a, b] = compared
  const differs = (code: string) => Boolean(a && b) && Boolean(grants(a)?.includes(code)) !== Boolean(grants(b)?.includes(code))
  const muted = (item: typeof columns[number]) => !matches(item) || Boolean(a && b && !differs(item.code))
  const focus = columns.find(item => item.code === (pointed || pinned))
  const compare = (role: Role) => setCompared(compared.includes(role) ? compared.filter(item => item !== role) : [...compared, role].slice(-2))

  return <Card className="grant-card">
    <div className="grant-bar">
      <input type="search" className="text-field" aria-label={t('Search permissions')} placeholder={t('Search permissions')} value={search} onChange={e => setSearch(e.target.value)} />
      <div className="grant-key"><span><i data-on="true" />{t('Granted')}</span><span><i />{t('Denied')}</span><span><i data-on="true" data-locked="true" />{t('Locked')}</span></div>
      <p role="status">{a && b ? <><b>{columns.filter(item => differs(item.code)).length}</b> {t('differences')} · {staffRoleLabel(a)} / {staffRoleLabel(b)}
        {' '}<button type="button" onClick={() => setCompared([])}>{t('Clear')}</button></>
        : query && !columns.some(matches) ? t('No permissions match these filters.')
        : a ? t('Choose a second role to compare.') : t('Select two role names to compare them.')}</p>
    </div>
    <div className="grant-scroll" role="region" aria-label={t('Role permissions')} tabIndex={0} onMouseLeave={() => setPointed('')}>
      <table className="grant-matrix"><thead>
        <tr><th className="grant-role" scope="col" rowSpan={2}>{t('Role')}</th>{modules.map(module => <th key={module} scope="colgroup" colSpan={columns.filter(item => item.module === module).length}><span>{categoryLabel(module)}</span></th>)}
          <th className="grant-sum" scope="col" rowSpan={2}>{t('Total')}</th></tr>
        <tr>{columns.map(item => <th key={item.code} scope="col" title={t(item.description)} aria-label={item.number + ' · ' + t(item.description)} data-first={item.first || undefined}
          data-focus={item === focus || undefined} data-dim={muted(item) || undefined}>{item.number}</th>)}</tr>
      </thead><tbody>{roles.map(role => {
        const own = grants(role), locked = role === 'Administrator'
        const total = columns.filter(item => own?.includes(item.code)).length
        return <tr key={role} data-dim={a && b && !compared.includes(role) ? true : undefined}>
          <th scope="row"><button type="button" aria-pressed={compared.includes(role)} onClick={() => compare(role)}>{staffRoleLabel(role)}</button></th>
          {columns.map(item => {
            const enabled = own?.includes(item.code)
            const hint = enabled === undefined ? 'Unavailable' : locked ? 'Administrator grants are protected.' : enabled ? 'Revoke' : 'Grant'
            return <td key={item.code} data-first={item.first || undefined} data-focus={item === focus || undefined} data-dim={muted(item) || undefined}>
              <button type="button" data-permission={item.code} data-role={role} data-locked={locked || undefined}
                title={staffRoleLabel(role) + '\n' + t(item.description) + '\n' + t(hint)}
                aria-label={staffRoleLabel(role) + ' · ' + t(item.description) + ' · ' + t(hint)} aria-pressed={enabled}
                disabled={locked || enabled === undefined || busy} onMouseEnter={() => setPointed(item.code)} onFocus={() => setPointed(item.code)}
                onBlur={() => setPointed('')} onClick={() => onChange(role, item.code, !enabled)}><i data-on={enabled || undefined} data-locked={locked || undefined} /></button></td>
          })}
          <td className="grant-total">{own ? <><i><b style={{ width: total / (columns.length || 1) * 100 + '%' }} /></i>{total}</> : t('Unavailable')}</td>
        </tr>
      })}</tbody></table>
    </div>
    <div className="grant-legend">{modules.map(module => <section key={module}><h3>{categoryLabel(module)}</h3><ol>
      {columns.filter(item => item.module === module).map(item => <li key={item.code} data-focus={item === focus || undefined} data-dim={muted(item) || undefined}>
        <button type="button" title={item.code + ' · ' + item.story} aria-pressed={pinned === item.code} onMouseEnter={() => setPointed(item.code)} onMouseLeave={() => setPointed('')}
          onClick={() => setPinned(pinned === item.code ? '' : item.code)}><b>{item.number}</b>{t(item.description)}</button></li>)}</ol></section>)}</div>
  </Card>
}
