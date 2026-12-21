import { t } from '../../i18n'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useAuth } from '../../auth/AuthProvider'
import { hasPermission } from '../../auth/permissions'
import { patientSearchPath } from '../../auth/routing'
import { ClinicalPanels } from '../../clinicalRecords/ClinicalPanels'
import { useClinicalDrafts, type PanelDraft } from '../../clinicalRecords/usePanelDraft'
import { formatDateOnly } from '../../components/dateOnly'
import type { RegisterHeaderRefresh } from '../../components/refresh'
import { useHeaderRefresh, useRefreshableResource } from '../../components/refreshFeedback'
import { Alert, Button, Card, Icon } from '../../components/ui'
import { PatientExaminationHistory } from '../../examinations/PreviousExaminations'
import type { SprintServices } from '../../sprintWorkflows/model'
import { conditionLabels } from '../formOptions'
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

type Feedback = { tone: 'info' | 'error'; message: string }
type ProfileMode = ({ mode: 'edit' } & ProfileProps) | { mode: 'view'; load: PatientProfileService['load'] }

function SearchLink({ children }: { children: string }) {
  return <a href={'#' + patientSearchPath} className="button button--secondary">{children}</a>
}

// Yalnızca URL'de seçilen kayıt yüklenir. Hatalı adresler servis çağrısı yapmaz.
const ignoreDirty = () => {}

export function PatientProfilePage({ patientId, sprint, registerHeader, onClinicalDraft, ...props }: ProfileMode & {
  patientId: string | null; sprint?: SprintServices | null; registerHeader?: RegisterHeaderRefresh; onClinicalDraft?: PanelDraft
}) {
  const load = props.mode === 'edit' ? props.service.load : props.load
  const { getAccessToken, role } = useAuth()
  const read = useCallback((signal: AbortSignal) => load(patientId!, getAccessToken(), signal), [load, patientId, getAccessToken])
  const profile = useRefreshableResource(patientId ? read : null, 'Patient profile', patientProfileMockEnabled)
  const record = profile.state
  const clinicalDraft = useClinicalDrafts()
  useHeaderRefresh(props.mode === 'view' && patientId ? registerHeader : undefined, profile.refresh,
    record.status === 'loading' || profile.refreshing || clinicalDraft.dirty || clinicalDraft.saving, profile.refreshing)
  useUnsavedPatientForm(clinicalDraft.dirty, ignoreDirty)
  useLayoutEffect(() => {
    onClinicalDraft?.(clinicalDraft.dirty, clinicalDraft.saving)
    return () => onClinicalDraft?.(false, false)
  }, [onClinicalDraft, clinicalDraft.dirty, clinicalDraft.saving])
  const [historyOpen, setHistoryOpen] = useState(false)
  const [clinicalOpen, setClinicalOpen] = useState(false)
  const [clinicalOpened, setClinicalOpened] = useState(false)
  const historyService = sprint && (sprint.mode === 'demo') === patientProfileMockEnabled
    && hasPermission(role, 'viewClinicalHistory') ? sprint.encounters ?? sprint.examinations : null
  const historyAction = historyService && sprint?.clinical && <>
    <Button variant="secondary" aria-expanded={historyOpen}
      onClick={() => setHistoryOpen(open => !open)}>{t(historyOpen ? 'Hide previous examinations' : 'Show previous examinations')}</Button>
    {props.mode === 'view' && <Button variant="secondary" aria-expanded={clinicalOpen}
      onClick={() => { setClinicalOpened(true); setClinicalOpen(open => !open) }}>
      {t(clinicalOpen ? 'Hide clinical records' : 'Show clinical records')}
    </Button>}
  </>

  const error = patientId === null ? new PatientProfileError('missing') : record.status === 'error'
    ? (record.error instanceof PatientProfileError ? record.error : new PatientProfileError('server')) : null
  function retry() {
    document.getElementById('page-title')?.focus()
    profile.retry()
  }

  return <section className="intro registration patient-profile" aria-labelledby="page-title">
    <div className="page-heading">
      <h1 id="page-title" tabIndex={-1}>{t(props.mode === 'edit' ? 'Edit patient profile' : 'View patient profile')}</h1>
    </div>
    {patientProfileMockEnabled && <Alert tone="warning">{t(props.mode === 'edit' ? 'Demo profile editing is active.' : 'Demo profile viewing is active.')} {t("Records are synthetic and temporary.")}</Alert>}
    {props.mode === 'edit' && !props.service.canUpdate && <Alert tone="warning">{new PatientProfileError('unavailable').message}</Alert>}
    {record.status === 'success' && !error && <Card className="patient-identity">
      <span className="feature-icon"><Icon name="patient" /></span>
      <div><h2>{record.data.firstName} {record.data.lastName}</h2>
        <p>{t("T.C. Kimlik No")} <bdi>{record.data.nationalId}</bdi></p>
      </div>
      <span className="status-chip">{t(conditionLabels[record.data.conditionLevel])}</span>
    </Card>}
    <Card className={props.mode === 'edit' && record.status === 'success' && !error ? 'form-surface' : undefined}>
      {error ? <div className="profile-actions">
        <Alert tone="error">{t(error.message)}</Alert>
        <div className="profile-buttons">
          {(error.code === 'network' || error.code === 'server') && <Button onClick={retry}>{t("Try again")}</Button>}
          <SearchLink>{t("Back to search")}</SearchLink>
        </div>
      </div> : record.status === 'loading' ? <p className="resource-loading" role="status">{t("Loading patient profile…")}</p>
        : record.status === 'success' && (props.mode === 'edit'
          ? <ProfileForm {...props} initial={record.data} historyAction={historyAction} />
          : <ReadOnlyPatientDetails patient={record.data} historyAction={historyAction} />)}
    </Card>
    {props.mode === 'view' && patientId && !error && record.status === 'success' && clinicalOpened && historyService && sprint?.clinical
      && <div className="sprint-stack" hidden={!clinicalOpen}><ClinicalPanels service={sprint.clinical} patientId={patientId}
        demo={sprint.mode === 'demo'} demoPdf={sprint.demoPdf} reportDraft={clinicalDraft.report} /></div>}
    {patientId && !error && record.status === 'success' && historyOpen && historyService && sprint?.clinical
      && <PatientExaminationHistory service={historyService} clinical={sprint.clinical} patientId={patientId}
        laboratory={hasPermission(role, 'viewLabResults') ? sprint.laboratory : null} demo={sprint.mode === 'demo'} />}
  </section>
}

function PhoneText({ value }: { value: string }) {
  const phone = displayPhone(value)
  return <span className="profile-phone">{phone.country && <CountryFlag code={phone.country} />}<bdi>{phone.text}</bdi></span>
}

function ReadOnlyField({ label, children }: { label: string; children: ReactNode }) {
  return <div><dt>{t(label)}</dt><dd>{children}</dd></div>
}

export function ReadOnlyPatientDetails({ patient, historyAction }: { patient: Patient; historyAction?: ReactNode }) {
  const relative = patient.relativeInformation
  return <div className="profile-actions profile-read-only">
    <Alert>{t("Read-only profile")}</Alert>
    <section aria-labelledby="profile-details-title">
      <h2 id="profile-details-title">{t("Patient details")}</h2>
      <dl className="registration-fields">
        <ReadOnlyField label={t("First name")}>{patient.firstName}</ReadOnlyField>
        <ReadOnlyField label={t("Last name")}>{patient.lastName}</ReadOnlyField>
        <ReadOnlyField label={t("T.C. Kimlik No")}>{patient.nationalId}</ReadOnlyField>
        <ReadOnlyField label={t("Date of birth")}><time dateTime={patient.dateOfBirth}>{formatDateOnly(patient.dateOfBirth)}</time></ReadOnlyField>
        <ReadOnlyField label={t("Gender")}>{t(patient.gender)}</ReadOnlyField>
        <ReadOnlyField label={t("Phone number")}><PhoneText value={patient.phone} /></ReadOnlyField>
        <div className="registration-wide"><dt>{t("Address")}</dt><dd>{patient.address}</dd></div>
        <ReadOnlyField label={t("Condition level")}>{t(conditionLabels[patient.conditionLevel])}</ReadOnlyField>
      </dl>
    </section>
    {relative && <section aria-labelledby="profile-relative-title">
      <h2 id="profile-relative-title">{t("Relative contact")}</h2>
      <dl className="registration-fields">
        <ReadOnlyField label={t("Relative’s full name")}>{relative.fullName}</ReadOnlyField>
        <ReadOnlyField label={t("Relationship")}>{relative.relationship}</ReadOnlyField>
        <ReadOnlyField label={t("Relative’s phone number")}><PhoneText value={relative.phone} /></ReadOnlyField>
      </dl>
    </section>}
    <div className="profile-buttons"><SearchLink>{t("Back to search")}</SearchLink>{historyAction}</div>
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
      <Alert tone={feedback.tone}>{t(feedback.message)}</Alert>
    </div>}
    <form ref={form} className="registration-form" autoComplete="off" noValidate onSubmit={submit} aria-busy={saving}>
      <PatientDetailFields {...fields} identity={<dl className="profile-identity">
        <dt>{t("T.C. Kimlik No (read only)")}</dt>
        <dd>{patient.nationalId}</dd>
      </dl>} />
      {/* Mevcut yakın yalnızca açıkça kaldırma seçilirse güncellemeden çıkarılır. */}
      {!advanced && service.canUpdate && <label className="registration-checkbox">
        <input type="checkbox" disabled={saving} checked={hasRelative ? !includeRelative : includeRelative}
          onChange={event => {
            setIncludeRelative(hasRelative ? !event.target.checked : event.target.checked)
            setFeedback(null)
          }} />
        {t(hasRelative ? 'Remove relative contact' : 'Add relative contact (optional)')}
      </label>}
      {!advanced && hasRelative && !includeRelative && <p className="muted">{t("Saving will remove this relative contact.")}</p>}
      {(advanced || includeRelative) && <PatientRelativeFields {...fields} advanced={advanced} />}
      <div className="registration-actions profile-buttons">
        <Button type="submit" disabled={disabled || !changed} loading={saving}>{t(saving ? 'Saving…' : 'Save changes')}</Button>
        <SearchLink>{t(feedback?.tone === 'info' || !service.canUpdate ? 'Back to search' : 'Cancel')}</SearchLink>
        {historyAction}
        <span className="sr-only" role="status">{t(saving ? 'Saving patient profile.' : '')}</span>
      </div>
    </form>
  </>
}
