import { t } from '../../i18n/language'
import { useState, type FormEvent } from 'react'
import { isPhysicianRole, type Role } from '../../auth/types'
import { normalizeUsername, usernameHint, validUsername } from '../../auth/username'
import { Dialog } from '../../components/Dialog'
import { useFeedback } from '../../components/FeedbackProvider'
import { Alert, Button, TextField } from '../../components/ui'
import { SelectField, useAction } from '../../sprintWorkflows/ui'
import type { ApiStaffAccount, ApiStaffService } from '../httpAdminService'

const passwordHint = 'At least 12 characters. The staff member should change it after signing in.'

export function StaffAccountDialog({ service, account, accounts, roles, labelRole, usernameLocked, roleLocked, signedIn, onClose, onSaved }: {
  service: ApiStaffService; account?: ApiStaffAccount; accounts: ApiStaffAccount[]; roles: Role[]; labelRole: (role: Role) => string
  usernameLocked: boolean; roleLocked: boolean; signedIn: boolean; onClose: () => void; onSaved: (saved: ApiStaffAccount) => void
}) {
  const action = useAction()
  const [draft, setDraft] = useState({ username: account?.username ?? '', firstName: account?.firstName ?? '', lastName: account?.lastName ?? '',
    title: account?.title ?? '', specialty: account?.specialty ?? '', role: account?.role ?? 'Receptionist', password: '' })
  const [usernameError, setUsernameError] = useState('')
  const set = (values: Partial<typeof draft>) => setDraft(previous => ({ ...previous, ...values }))

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (action.pending()) return
    const username = normalizeUsername(draft.username)
    if (!validUsername.test(username)) { setUsernameError(usernameHint); return }
    if (accounts.some(item => item.id !== account?.id && normalizeUsername(item.username) === username)) {
      setUsernameError('That username is already in use.'); return
    }
    if (account && roleLocked && draft.role !== account.role) return
    setUsernameError('')
    const { password } = draft
    const input = { firstName: draft.firstName.trim(), lastName: draft.lastName.trim(), title: draft.title.trim(), role: draft.role,
      ...(isPhysicianRole(draft.role) ? { specialty: draft.specialty.trim() } : {}) }
    // Geçici parola istek gönderildikten sonra ekran durumunda tutulmaz.
    if (!account) set({ password: '' })
    void action.run(signal => account
      ? service.update(account.id, { ...input, version: account.version, ...(username === account.username ? {} : { username }) }, signal)
      : service.create({ ...input, username, password }, signal), saved => {
      onSaved(saved)
      return account ? t('Staff account updated.') : t('Staff account created.')
    })
  }

  return <Dialog className="app-drawer" title={account ? t('Edit Staff Account') : t('Add Staff')} description={account?.displayName} onClose={onClose}>
    {action.error && <Alert tone="error">{t(action.error.message)}</Alert>}
    <form className="staff-form" onSubmit={save} autoComplete="off">
      <TextField label={t('First name')} required maxLength={100} disabled={action.busy} error={action.fieldError('firstName')} value={draft.firstName}
        onChange={event => set({ firstName: event.target.value })} />
      <TextField label={t('Last name')} required maxLength={100} disabled={action.busy} error={action.fieldError('lastName')} value={draft.lastName}
        onChange={event => set({ lastName: event.target.value })} />
      <TextField label={t('Username')} required maxLength={50} disabled={action.busy || usernameLocked} autoCapitalize="none" spellCheck={false}
        error={t(usernameError) || action.fieldError('username')} hint={usernameLocked ? t('Only an Administrator can change a username.') : t(usernameHint)} value={draft.username}
        onChange={event => { setUsernameError(''); set({ username: event.target.value }) }} />
      <TextField label={t('Title')} maxLength={50} disabled={action.busy} error={action.fieldError('title')} value={draft.title}
        onChange={event => set({ title: event.target.value })} />
      <div><SelectField label={t('Role')} value={draft.role} disabled={action.busy || roleLocked} onChange={event => set({ role: event.target.value as Role })}>
        {roles.map(role => <option key={role} value={role}>{labelRole(role)}</option>)}</SelectField>
        {roleLocked && <p className="field-hint">{signedIn ? t('You cannot change your own role.') : t('Sign in again to enable role changes.')}</p>}</div>
      {isPhysicianRole(draft.role) && <TextField label={t('Specialty')} maxLength={100} disabled={action.busy} error={action.fieldError('specialty')} value={draft.specialty}
        onChange={event => set({ specialty: event.target.value })} />}
      {!account && <TextField label={t('Temporary password')} type="password" autoComplete="new-password" required minLength={12} maxLength={72} disabled={action.busy}
        hint={t(passwordHint)} error={action.fieldError('password')} value={draft.password} onChange={event => set({ password: event.target.value })} />}
      <div className="dialog-actions"><Button variant="secondary" onClick={onClose}>{t('Cancel')}</Button>
        <Button type="submit" disabled={action.busy} loading={action.busy}>{account ? t('Save changes') : t('Create account')}</Button></div>
    </form>
  </Dialog>
}

export function ResetPasswordDialog({ service, account, onClose, onSaved }: {
  service: ApiStaffService; account: ApiStaffAccount; onClose: () => void; onSaved: () => void
}) {
  const action = useAction()
  const { confirm } = useFeedback()
  const [password, setPassword] = useState('')
  return <Dialog title={t('Reset Password')} description={account.displayName + ' · ' + account.username} onClose={onClose}>
    {action.error && <Alert tone="error">{t(action.error.message)}</Alert>}
    <form className="staff-form" onSubmit={event => {
      event.preventDefault()
      if (action.pending()) return
      confirm({ title: t('Replace the password of this account?'), description: t('Existing sessions of {0} will end.', account.displayName),
        action: t('Replace password'), danger: true }, () => {
        setPassword('')
        void action.run(signal => service.resetPassword(account.id, password, signal), () => { onSaved(); return t('Password updated.') })
      })
    }}>
      <TextField label={t('New temporary password')} type="password" autoComplete="new-password" required minLength={12} maxLength={72} disabled={action.busy}
        hint={t(passwordHint)} error={action.fieldError('password')} value={password} onChange={event => setPassword(event.target.value)} />
      <div className="dialog-actions"><Button variant="secondary" onClick={onClose}>{t('Cancel')}</Button>
        <Button type="submit" disabled={action.busy} loading={action.busy}>{t('Reset password')}</Button></div>
    </form>
  </Dialog>
}
