import { t } from '../i18n/language'
import { useId, useState, type FormEvent } from 'react'
import { Alert, Button, Card, TextField } from '../components/ui'
import { useAuth } from './AuthProvider'
import { PasswordChangeError } from './types'

/** Rules of the server (#341): at least 12 characters, at most 72 UTF-8 bytes, different from the current password. */
export function passwordRuleError(current: string, next: string, confirmation: string): { field: 'next' | 'confirmation'; message: string } | null {
  if ([...next].length < 12) return { field: 'next', message: t('Use at least 12 characters.') }
  if (new TextEncoder().encode(next).length > 72) return { field: 'next', message: t('Use at most 72 bytes. Letters such as ş or ğ count as two.') }
  if (next === current) return { field: 'next', message: t('Choose a password different from the current one.') }
  if (next !== confirmation) return { field: 'confirmation', message: t('The new passwords do not match.') }
  return null
}

/**
 * US-01 (#341): own password change. With a temporary password it is the only screen shown after sign-in;
 * every role can also open it later from the sidebar.
 */
export function ChangePasswordPage({ forced, onDone }: { forced: boolean; onDone?: () => void }) {
  const { changePassword, logout, busy } = useAuth()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [errors, setErrors] = useState<{ current?: string; next?: string; confirmation?: string }>({})
  const [failure, setFailure] = useState('')
  const [saved, setSaved] = useState(false)
  const [saving, setSaving] = useState(false)
  const heading = useId()

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!changePassword || saving) return
    setFailure(''); setSaved(false)
    if (!current) { setErrors({ current: t('Enter your current password.') }); return }
    const rule = passwordRuleError(current, next, confirmation)
    if (rule) { setErrors({ [rule.field]: rule.message }); return }
    setErrors({}); setSaving(true)
    try {
      await changePassword({ currentPassword: current, newPassword: next })
      setCurrent(''); setNext(''); setConfirmation(''); setSaved(true)
      onDone?.()
    } catch (error) {
      if (error instanceof PasswordChangeError && error.code === 'current') setErrors({ current: error.message })
      else if (error instanceof PasswordChangeError && error.code === 'rules') setErrors({ next: error.message })
      else setFailure(error instanceof Error ? error.message : t('The password could not be changed. Please try again later.'))
    } finally { setSaving(false) }
  }

  return <section className="admin-page" aria-labelledby={heading}>
    <h1 id={heading}>{forced ? t('Change your temporary password') : t('Change password')}</h1>
    <Card className="sprint-stack">
      {forced && <Alert>{t('An administrator set a temporary password for your account. Choose your own password to continue.')}</Alert>}
      {!changePassword && <Alert>{t('Password changes are unavailable in this release.')}</Alert>}
      {saved && <Alert>{t('Your password was changed. Other sessions of your account were signed out.')}</Alert>}
      {failure && <Alert tone="error">{failure}</Alert>}
      <form className="admin-filters" onSubmit={event => void submit(event)} noValidate>
        <TextField label={t('Current password')} type="password" autoComplete="current-password" required value={current}
          error={errors.current} disabled={saving || !changePassword}
          onChange={event => { setCurrent(event.target.value); setErrors(previous => ({ ...previous, current: undefined })) }} />
        <TextField label={t('New password')} type="password" autoComplete="new-password" required value={next}
          hint={t('At least 12 characters and at most 72 bytes; different from the current password.')}
          error={errors.next} disabled={saving || !changePassword}
          onChange={event => { setNext(event.target.value); setErrors(previous => ({ ...previous, next: undefined })) }} />
        <TextField label={t('Confirm new password')} type="password" autoComplete="new-password" required value={confirmation}
          error={errors.confirmation} disabled={saving || !changePassword}
          onChange={event => { setConfirmation(event.target.value); setErrors(previous => ({ ...previous, confirmation: undefined })) }} />
        <div className="admin-actions">
          <Button type="submit" loading={saving} disabled={saving || !changePassword}>{t('Change password')}</Button>
          {forced && <Button variant="secondary" disabled={busy || saving} onClick={() => void logout()}>{t('Sign out')}</Button>}
        </div>
      </form>
    </Card>
  </section>
}
