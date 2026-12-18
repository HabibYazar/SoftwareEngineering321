import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useAuth } from '../../auth/AuthProvider'
import { hasPermission } from '../../auth/permissions'
import { patientSearchPath } from '../../auth/routing'
import { formatDateOnly } from '../../components/dateOnly'
import { Alert, Button, Card } from '../../components/ui'
import { PatientExaminationHistory } from '../../examinations/PreviousExaminations'
import type { SprintServices } from '../../sprintWorkflows/model'
import { PatientDetailFields, PatientRelativeFields } from '../PatientDetailFields'
import { CountryFlag } from '../PhoneCountryPicker'
import { displayPhone, phoneCountryField, type PhoneCountry, type PhoneField } from '../phoneNumbers'
import type { Patient } from '../types'
import { useFieldFeedback } from '../useFieldFeedback'
import { useUnsavedPatientForm } from '../useUnsavedPatientForm'
import type { PatientDetailsDraft, PatientDetailsField } from '../validation'
import { draftFromPatient, isProfileDirty, PatientProfileError, validateProfile, type PatientProfileService } from './model'
import { createProfileSaver } from './saveRunner'
import { patientProfileMockEnabled } from './service'
import './profile.css'

interface ProfileProps {
  service: PatientProfileService
  onDirtyChange: (dirty: boolean) => void
  onSaved: (patient: Patient) => void
}

type LoadState = { status: 'loading' } | { status: 'ready'; patient: Patient } | { status: 'error'; error: PatientProfileError }
type Feedback = { tone: 'info' | 'error'; message: string }
type ProfileMode = ({ mode: 'edit' } & ProfileProps) | { mode: 'view'; load: PatientProfileService['load'] }

function SearchLink({ children }: { children: string }) {
  return <a href={'#' + patientSearchPath} className="button button--secondary">{children}</a>
}

// Yalnızca URL'de seçilen kayıt yüklenir. Hatalı adresler servis çağrısı yapmaz.
export function PatientProfilePage({ patientId, sprint, ...props }: ProfileMode & { patientId: string | null; sprint?: SprintServices | null }) {
  const load = props.mode === 'edit' ? props.service.load : props.load
  const { getAccessToken, role } = useAuth()
  const [record, setRecord] = useState<LoadState>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [historyOpen, setHistoryOpen] = useState(false)
  const historyService = sprint && (sprint.mode === 'demo') === patientProfileMockEnabled
    && hasPermission(role, 'viewClinicalHistory') ? sprint.encounters ?? sprint.examinations : null
  const historyAction = historyService && sprint?.clinical && <Button variant="secondary" aria-expanded={historyOpen}
    onClick={() => setHistoryOpen(open => !open)}>{historyOpen ? 'Hide previous examinations' : 'Show previous examinations'}</Button>

  useEffect(() => {
    if (!patientId) return
    const controller = new AbortController()
    load(patientId, getAccessToken(), controller.signal).then(patient => {
      if (!controller.signal.aborted) setRecord({ status: 'ready', patient })
    }).catch((failure: unknown) => {
      if (controller.signal.aborted) return
      const error = failure instanceof PatientProfileError ? failure : new PatientProfileError('server')
      setRecord({ status: 'error', error })
    })
    return () => controller.abort()
  }, [attempt, getAccessToken, patientId, load])

  const error = patientId === null ? new PatientProfileError('missing') : record.status === 'error' ? record.error : null
  function retry() {
    document.getElementById('page-title')?.focus()
    setRecord({ status: 'loading' })
    setAttempt(current => current + 1)
  }

  return <section className="intro registration patient-profile" aria-labelledby="page-title">
    <div className="page-heading">
      <h1 id="page-title" tabIndex={-1}>{props.mode === 'edit' ? 'Edit patient profile' : 'View patient profile'}</h1>
      {record.status === 'ready' && <p className="muted">{record.patient.firstName} {record.patient.lastName}</p>}
    </div>
    {patientProfileMockEnabled && <Alert tone="warning">{props.mode === 'edit' ? 'Demo profile editing is active.' : 'Demo profile viewing is active.'} Records are synthetic and temporary.</Alert>}
    {props.mode === 'edit' && !props.service.canUpdate && <Alert tone="warning">{new PatientProfileError('unavailable').message}</Alert>}
    <Card className={props.mode === 'edit' && record.status === 'ready' && !error ? 'form-surface' : undefined}>
      {error ? <div className="profile-actions">
        <Alert tone="error">{error.message}</Alert>
        <div className="profile-buttons">
          {(error.code === 'network' || error.code === 'server') && <Button onClick={retry}>Try again</Button>}
          <SearchLink>Back to search</SearchLink>
        </div>
      </div> : record.status === 'loading' ? <p className="resource-loading" role="status">Loading patient profile…</p>
        : record.status === 'ready' && (props.mode === 'edit'
          ? <ProfileForm {...props} initial={record.patient} historyAction={historyAction} />
          : <ReadOnlyPatientDetails patient={record.patient} historyAction={historyAction} />)}
    </Card>
    {patientId && !error && record.status === 'ready' && historyOpen && historyService && sprint?.clinical
      && <PatientExaminationHistory service={historyService} clinical={sprint.clinical} patientId={patientId}
        laboratory={hasPermission(role, 'viewLabResults') ? sprint.laboratory : null} demo={sprint.mode === 'demo'} />}
  </section>
}

function PhoneText({ value }: { value: string }) {
  const phone = displayPhone(value)
  return <span className="profile-phone">{phone.country && <CountryFlag code={phone.country} />}<bdi>{phone.text}</bdi></span>
}

function ReadOnlyField({ label, children }: { label: string; children: ReactNode }) {
  return <div><dt>{label}</dt><dd>{children}</dd></div>
}

export function ReadOnlyPatientDetails({ patient, historyAction }: { patient: Patient; historyAction?: ReactNode }) {
  const relative = patient.relativeInformation
  return <div className="profile-actions profile-read-only">
    <Alert>Read-only profile</Alert>
    <section aria-labelledby="profile-details-title">
      <h2 id="profile-details-title">Patient details</h2>
      <dl className="registration-fields">
        <ReadOnlyField label="First name">{patient.firstName}</ReadOnlyField>
        <ReadOnlyField label="Last name">{patient.lastName}</ReadOnlyField>
        <ReadOnlyField label="T.C. Kimlik No">{patient.nationalId}</ReadOnlyField>
        <ReadOnlyField label="Date of birth"><time dateTime={patient.dateOfBirth}>{formatDateOnly(patient.dateOfBirth)}</time></ReadOnlyField>
        <ReadOnlyField label="Gender">{patient.gender}</ReadOnlyField>
        <ReadOnlyField label="Phone number"><PhoneText value={patient.phone} /></ReadOnlyField>
        <div className="registration-wide"><dt>Address</dt><dd>{patient.address}</dd></div>
        <ReadOnlyField label="Condition level">{patient.conditionLevel.toLowerCase()}</ReadOnlyField>
      </dl>
    </section>
    {relative && <section aria-labelledby="profile-relative-title">
      <h2 id="profile-relative-title">Relative contact</h2>
      <dl className="registration-fields">
        <ReadOnlyField label="Relative’s full name">{relative.fullName}</ReadOnlyField>
        <ReadOnlyField label="Relationship">{relative.relationship}</ReadOnlyField>
        <ReadOnlyField label="Relative’s phone number"><PhoneText value={relative.phone} /></ReadOnlyField>
      </dl>
    </section>}
    <div className="profile-buttons"><SearchLink>Back to search</SearchLink>{historyAction}</div>
  </div>
}

// Kaydedilmiş veri ve taslak ayrı tutulur. Başarısız kayıtta kullanıcı girdileri korunur.
function ProfileForm({ initial, service, onDirtyChange, onSaved, historyAction }:
  ProfileProps & { initial: Patient; historyAction?: ReactNode }) {
  const { getAccessToken } = useAuth()
  const [patient, setPatient] = useState(initial)
  const [draft, setDraft] = useState(() => draftFromPatient(initial))
  const [includeRelative, setIncludeRelative] = useState(Boolean(initial.relativeInformation))
  const [feedback, setFeedback] = useState<Feedback | null>(null)
  const [saving, setSaving] = useState(false)
  const [saver] = useState(() => createProfileSaver(service))
  const form = useRef<HTMLFormElement>(null)
  const notice = useRef<HTMLDivElement>(null)
  const focusAfterRender = useRef<'field' | 'notice' | null>(null)
  const validation = validateProfile(draft, includeRelative, patient)
  const fieldsFeedback = useFieldFeedback<PatientDetailsField>('errors' in validation ? validation.errors : {})
  const { errors } = fieldsFeedback
  const changed = isProfileDirty(patient, draft, includeRelative)
  const advanced = draft.conditionLevel === 'ADVANCED'
  const hasRelative = Boolean(patient.relativeInformation)
  const disabled = saving || !service.canUpdate
  useUnsavedPatientForm(service.canUpdate && (saving || changed), onDirtyChange)
  useEffect(() => () => saver.cancel(), [saver])

  useLayoutEffect(() => {
    if (saving || !focusAfterRender.current) return
    const target = focusAfterRender.current === 'field'
      ? form.current?.querySelector<HTMLElement>('[aria-invalid="true"]') : notice.current
    focusAfterRender.current = null
    target?.focus()
  }, [saving, errors, feedback])

  // Advanced seçilince saklanan yakın bilgileri yeniden kullanılır ve grup zorunlu olur.
  function update<Field extends PatientDetailsField>(field: Field, value: PatientDetailsDraft[Field]) {
    if (field === 'conditionLevel' && value === 'ADVANCED') setIncludeRelative(true)
    setDraft(current => ({ ...current, [field]: value }))
    fieldsFeedback.clearField(field)
    setFeedback(null)
  }

  function updatePhone(field: PhoneField, value: string, country: PhoneCountry) {
    setDraft(current => ({ ...current, [field]: value, [phoneCountryField[field]]: country }))
    fieldsFeedback.clearField(field)
    setFeedback(null)
  }

  // Başarı yalnızca servis doğru hastayı döndürdüğünde gösterilir ve arama yeniden çalıştırılır.
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!service.canUpdate || !changed || saver.pending()) return
    setFeedback(null)
    fieldsFeedback.submit()
    if ('errors' in validation) {
      focusAfterRender.current = 'field'
      return
    }

    setSaving(true)
    const saved = await saver.save(patient, validation.payload, getAccessToken())
    if (!saved) return
    setSaving(false)
    focusAfterRender.current = 'notice'
    if ('error' in saved) {
      // 400 alan hataları görünürse, global hata yerine ilk hatalı kontrole odaklanırız.
      if (saved.fieldErrors) {
        fieldsFeedback.setServer(saved.fieldErrors)
        focusAfterRender.current = 'field'
      }
      setFeedback({ tone: 'error', message: saved.error })
      return
    }
    fieldsFeedback.reset()
    setPatient(saved.patient)
    setDraft(draftFromPatient(saved.patient))
    setIncludeRelative(Boolean(saved.patient.relativeInformation))
    setFeedback({ tone: 'info', message: 'Patient profile saved.' })
    onSaved(saved.patient)
  }

  const fields = { prefix: 'profile', draft, errors, disabled, onChange: update, onBlur: fieldsFeedback.touch,
    onPhoneChange: updatePhone, savedPhones: { phone: patient.phone, relativePhone: patient.relativeInformation?.phone } }
  return <>
    {feedback && <div ref={notice} tabIndex={-1} className="registration-feedback">
      <Alert tone={feedback.tone}>{feedback.message}</Alert>
    </div>}
    <form ref={form} className="registration-form" autoComplete="off" noValidate onSubmit={submit} aria-busy={saving}>
      <PatientDetailFields {...fields} identity={<dl className="profile-identity">
        <dt>T.C. Kimlik No (read only)</dt>
        <dd>{patient.nationalId}</dd>
      </dl>} />
      {/* Mevcut yakın yalnızca açıkça kaldırma seçilirse güncellemeden çıkarılır. */}
      {!advanced && service.canUpdate && <label className="registration-checkbox">
        <input type="checkbox" disabled={saving} checked={hasRelative ? !includeRelative : includeRelative}
          onChange={event => {
            setIncludeRelative(hasRelative ? !event.target.checked : event.target.checked)
            setFeedback(null)
          }} />
        {hasRelative ? 'Remove relative contact' : 'Add relative contact (optional)'}
      </label>}
      {!advanced && hasRelative && !includeRelative && <p className="muted">Saving will remove this relative contact.</p>}
      {(advanced || includeRelative) && <PatientRelativeFields {...fields} advanced={advanced} />}
      <div className="registration-actions profile-buttons">
        <Button type="submit" disabled={disabled || !changed} loading={saving}>{saving ? 'Saving…' : 'Save changes'}</Button>
        <SearchLink>{feedback?.tone === 'info' || !service.canUpdate ? 'Back to search' : 'Cancel'}</SearchLink>
        {historyAction}
        <span className="sr-only" role="status">{saving ? 'Saving patient profile.' : ''}</span>
      </div>
    </form>
  </>
}
