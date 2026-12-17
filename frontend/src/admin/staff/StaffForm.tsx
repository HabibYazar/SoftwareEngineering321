import { useState, type FormEvent } from 'react'
import { roleLabels } from '../../auth/routing'
import { roles, type Role } from '../../auth/types'
import { useFeedback } from '../../components/FeedbackProvider'
import { Button, Card, TextField } from '../../components/ui'
import type { DemoStaff, StaffInput } from './model'

// Her açılışta seçilen hesabın kopyası kullanılır. Kaydetmeden yapılan değişiklikler demo kaydına ulaşmaz.
export function StaffForm({ record, busy, roleLocked, save, cancel }: {
  record: DemoStaff | null; busy: boolean; roleLocked: boolean; save: (input: StaffInput) => void; cancel: () => void
}) {
  const [draft, setDraft] = useState<StaffInput>(() => record ?? { username: '', displayName: '', role: 'Receptionist' })
  const { confirm } = useFeedback()

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    if (record && draft.role !== record.role) {
      if (roleLocked) return
      confirm({ title: 'Change demo staff role?', description: 'The new role applies to this synthetic staff record.',
        action: 'Change role' }, () => save(draft))
    } else save(draft)
  }

  return <Card className="admin-edit-card">
    <h2>{record ? 'Edit demo staff account' : 'Add demo staff account'}</h2>
    <form className="admin-filters" aria-busy={busy} onSubmit={submit} autoComplete="off">
      <TextField label="Display name" value={draft.displayName} required maxLength={100} disabled={busy}
        onChange={event => setDraft({ ...draft, displayName: event.target.value })} />
      <TextField label="Username" value={draft.username} required minLength={3} maxLength={40} disabled={busy || !!record}
        hint={record ? 'Existing usernames are locked.' : undefined}
        onChange={event => setDraft({ ...draft, username: event.target.value })} />
      <div className="field">
        <label htmlFor="demo-staff-role">Role</label>
        <select className="text-field" id="demo-staff-role" value={draft.role} disabled={busy || roleLocked}
          aria-describedby={roleLocked ? 'demo-staff-role-hint' : undefined}
          onChange={event => setDraft({ ...draft, role: event.target.value as Role })}>
          {roles.map(role => <option key={role} value={role}>{roleLabels[role]}</option>)}
        </select>
        {roleLocked && <p className="field-hint" id="demo-staff-role-hint">Your Administrator role is locked while signed in.</p>}
      </div>
      <div className="admin-actions">
        <Button type="submit" disabled={busy} loading={busy}>{busy ? 'Saving demo account…' : 'Save demo account'}</Button>
        <Button variant="secondary" disabled={busy} onClick={cancel}>Cancel</Button>
      </div>
    </form>
  </Card>
}
