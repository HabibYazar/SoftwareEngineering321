import { t } from '../i18n'
import { useId, useState } from 'react'
import { roleLabels } from '../auth/routing'
import type { Role } from '../auth/types'
import { Card, TextField } from '../components/ui'
import { SelectField } from '../sprintWorkflows/ui'
import type { ApiPermission, ApiRoleMatrix } from './httpAdminService'
import './rolePermissionEditor.css'

export function staffRoleLabel(role: Role) {
  return t(roleLabels[role])
}

const categoryLabel = (module: string) => t(module.replaceAll('_', ' ').toLowerCase().replace(/^./, first => first.toUpperCase()))

export function RolePermissionEditor({ matrix, busy, onChange }: {
  matrix: ApiRoleMatrix; busy: boolean; onChange: (role: Role, code: string, enabled: boolean) => void
}) {
  const id = useId()
  const [selected, setSelected] = useState<Role | ''>('')
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const grant = matrix.roles.find(item => item.role === selected) ?? matrix.roles[0]
  const grants = new Set(grant?.permissions)
  const protectedRole = grant?.role === 'Administrator'
  const query = search.trim().toLowerCase()
  const categories = [...new Set(matrix.permissions.map(permission => permission.module))]
  const groups = new Map<string, ApiPermission[]>()
  for (const permission of matrix.permissions) {
    if (category && permission.module !== category) continue
    if (query && ![permission.code, permission.description, t(permission.description), categoryLabel(permission.module), permission.story]
      .some(value => value.toLowerCase().includes(query))) continue

    const group = groups.get(permission.module) ?? []
    group.push(permission)
    groups.set(permission.module, group)
  }
  const visibleCount = [...groups.values()].reduce((total, group) => total + group.length, 0)

  return <Card className="role-permission-editor sprint-stack">
    <div>
      <h2>{t("Role permissions")}</h2>
      <p className="muted">{t("Select a role to review access.")}</p>
    </div>
    {grant ? <div className="role-permission-layout">
      <fieldset className="role-permission-roles">
        <legend>{t("Role to manage")}</legend>
        <div>
          {matrix.roles.map(item => <label key={item.role}>
            <input type="radio" name={id + '-role'} value={item.role} checked={item.role === grant.role}
              onChange={() => setSelected(item.role)} />
            <span>{staffRoleLabel(item.role)}</span><small>{item.permissions.length} / {matrix.permissions.length}</small>
          </label>)}
        </div>
      </fieldset>

      <section className="role-permission-detail" aria-labelledby={id + '-role-heading'}>
        <div className="role-permission-heading">
          <h3 id={id + '-role-heading'}>{staffRoleLabel(grant.role)}</h3>
          <meter aria-label={t("Granted permissions")} max={matrix.permissions.length || 1} value={grants.size}/>
          <span>{grants.size} {t("of")} {matrix.permissions.length} {t("granted")}</span>
        </div>
        {protectedRole && <p className="role-permission-protected" id={id + '-protected'}>{t("Administrator grants are protected.")}</p>}
        <div className="role-permission-filters">
          <TextField label={t("Search permissions")} type="search" value={search} onChange={event => setSearch(event.target.value)} />
          <SelectField label={t("Permission category")} value={category} onChange={event => setCategory(event.target.value)}>
            <option value="">{t("All categories")}</option>
            {categories.map(module => <option key={module} value={module}>{categoryLabel(module)}</option>)}
          </SelectField>
        </div>
        <p className="muted role-permission-count" role="status">{visibleCount} {t("of")} {matrix.permissions.length} {t("permissions shown")}</p>
        {!visibleCount && <p>{t(matrix.permissions.length ? 'No permissions match these filters.' : 'The server returned no permissions.')}</p>}
        {[...groups].map(([module, permissions]) => <section key={module} className="role-permission-group">
          <h4>{categoryLabel(module)}</h4>
          <ul>
            {permissions.map(permission => {
              const enabled = grants.has(permission.code)
              const name = staffRoleLabel(grant.role) + ' ' + permission.code
              const descriptionId = id + '-' + permission.code
              return <li key={permission.code}>
                <label className="role-permission-control">
                  <input type="checkbox" aria-label={name}
                    aria-describedby={descriptionId + (protectedRole ? ' ' + id + '-protected' : '')}
                    disabled={busy || protectedRole} checked={enabled}
                    onChange={event => onChange(grant.role, permission.code, event.target.checked)} />
                  <span className="role-permission-copy" id={descriptionId}>
                    <strong>{t(permission.description)}</strong><small>{permission.code}</small>
                  </span>
                  <span className="role-permission-state" data-granted={enabled}>{t(enabled ? '✓ Granted' : '– Denied')}</span>
                </label>
              </li>
            })}
          </ul>
        </section>)}
      </section>
    </div> : <p>{t("No roles returned by the server.")}</p>}
  </Card>
}
