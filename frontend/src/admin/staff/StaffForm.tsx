import { t } from '../../i18n/language'
import { useState, type FormEvent } from 'react'
import { roleLabels } from '../../auth/routing'
import { roles, type Role } from '../../auth/types'
import { normalizeUsername, usernameHint, validUsername } from '../../auth/username'
import { useFeedback } from '../../components/FeedbackProvider'
import { Button, Card, TextField } from '../../components/ui'
import type { DemoStaff, StaffInput } from './model'

// Her açılışta seçilen hesabın kopyası kullanılır. Kaydetmeden yapılan değişiklikler demo kaydına ulaşmaz.
export function StaffForm({ record, busy, roleLocked, save, cancel }: {
  record: DemoStaff | null; busy: boolean; roleLocked: boolean; save: (input: StaffInput) => void; cancel: () => void
}) {
  const [draft, setDraft] = useState<StaffInput>(() => record ?? { username: '', displayName: '', role: 'Receptionist' })
  const { confirm } = useFeedback()
  const [usernameError, setUsernameError] = useState('')

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const input = { ...draft, username: normalizeUsername(draft.username) }
    if (!validUsername.test(input.username)) { setUsernameError(usernameHint); return }
    if (record && draft.role !== record.role) {
      if (roleLocked) return
      confirm({ title: t('Change demo staff role?'), description: t('The new role applies to this synthetic staff record.'),
        action: t('Change role') }, () => save(input))
    } else save(input)
  }

  return <Card className="admin-edit-card">
    <h2>{record ? t('Edit demo staff account') : t('Add demo staff account')}</h2>
    <form className="admin-filters" aria-busy={busy} onSubmit={submit} autoComplete="off">
      <TextField label={t('Display name')} value={draft.displayName} required maxLength={100} disabled={busy}
        onChange={event => setDraft({ ...draft, displayName: event.target.value })} />
      <TextField label={t('Username')} value={draft.username} required maxLength={50} disabled={busy}
        autoCapitalize="none" spellCheck={false} error={usernameError} hint={t(usernameHint)}
        onChange={event => { setUsernameError(''); setDraft({ ...draft, username: event.target.value }) }} />
      <div className="field">
        <label htmlFor="demo-staff-role">{t('Role')}</label>
        <select className="text-field" id="demo-staff-role" value={draft.role} disabled={busy || roleLocked}
          aria-describedby={roleLocked ? 'demo-staff-role-hint' : undefined}
          onChange={event => setDraft({ ...draft, role: event.target.value as Role })}>
          {roles.map(role => <option key={role} value={role}>{t(roleLabels[role])}</option>)}
        </select>
        {roleLocked && <p className="field-hint" id="demo-staff-role-hint">{t('Your Administrator role is locked while signed in.')}</p>}
      </div>
      <div className="admin-actions">
        <Button type="submit" disabled={busy} loading={busy}>{busy ? t('Saving demo account…') : t('Save demo account')}</Button>
        <Button variant="secondary" disabled={busy} onClick={cancel}>{t('Cancel')}</Button>
      </div>
    </form>
  </Card>
}
