import { t } from '../i18n'
import { useRef, useState, type ReactNode } from 'react'
import { DateField } from '../components/DateField'
import { localDateValue } from '../components/dateOnly'
import { TextField } from '../components/ui'
import { genderOptions, isSupportedGender } from './formOptions'
import { PhoneCountryPicker } from './PhoneCountryPicker'
import { defaultPhoneCountry, editPhone, phoneCountryField, savedPhoneNotice, type PhoneCountry, type PhoneField } from './phoneNumbers'
import { earliestPatientBirthDate, fieldLimits, type PatientDetailsDraft, type PatientDetailsErrors, type PatientDetailsField } from './validation'
import './registration.css'

interface FieldsProps {
  prefix: string
  draft: PatientDetailsDraft
  errors: PatientDetailsErrors
  disabled: boolean
  savedPhones?: Partial<Record<PhoneField, string>>
  onBlur(field: PatientDetailsField): void
  onChange<Field extends PatientDetailsField>(field: Field, value: PatientDetailsDraft[Field]): void
  onPhoneChange(field: PhoneField, value: string, country: PhoneCountry): void
}

type TextInput = Exclude<PatientDetailsField, 'conditionLevel' | 'address' | 'gender' | 'dateOfBirth' | PhoneField>

// İki form aynı telefon girişini ve erişilebilir hata sunumunu paylaşır.
function PatientPhoneField({ prefix, draft, errors, savedPhones, onPhoneChange, onBlur, field, label }:
  FieldsProps & { field: PhoneField; label: string }) {
  const [inputError, setInputError] = useState<string>()
  const numberInput = useRef<HTMLInputElement>(null)
  const previous = draft[field]
  const country = draft[phoneCountryField[field]] ?? defaultPhoneCountry
  const countryId = prefix + '-' + phoneCountryField[field]
  const inputId = prefix + '-' + field
  const error = inputError ?? errors[field]
  const hint = (country === 'TR' ? 'Use 0500 000 00 00 or +90 500 000 00 00.' : 'Use a local number or paste a number with its calling code.')
  const savedNotice = savedPhoneNotice(previous, country, savedPhones?.[field])

  function applyEdit(input: HTMLInputElement, raw: string, caret: number, inputType?: string) {
    const edit = editPhone(previous, raw, caret, country, inputType)
    if (input.value !== edit.value) input.value = edit.value
    if (input.selectionStart !== edit.caret || input.selectionEnd !== edit.caret) {
      input.setSelectionRange(edit.caret, edit.caret)
    }
    setInputError(edit.error)
    onPhoneChange(field, edit.value, edit.country)
  }

  return <div className="field phone-field">
    <label htmlFor={inputId}>{t(label)}</label>
    <div className="phone-input-group">
      <PhoneCountryPicker id={countryId} value={country} invalid={Boolean(error)}
        label={t(field === 'phone' ? 'Phone country or territory' : 'Relative’s phone country or territory')}
        afterSelect={() => numberInput.current?.focus()}
        onChange={next => {
          setInputError(undefined)
          onPhoneChange(field, previous, next)
        }} />
      <input ref={numberInput} id={inputId} name={field} className="text-field phone-number-input" type="tel" inputMode="tel" autoComplete="off"
        placeholder={country === 'TR' ? '0500 000 00 00' : undefined} required value={previous}
        aria-invalid={error ? true : undefined} aria-describedby={inputId + '-hint' + (error ? ' ' + inputId + '-error' : '')}
        onBlur={() => onBlur(field)}
        onPaste={event => {
          event.preventDefault()
          const input = event.currentTarget
          const start = input.selectionStart ?? previous.length
          const end = input.selectionEnd ?? start
          const pasted = event.clipboardData.getData('text')
          applyEdit(input, previous.slice(0, start) + pasted + previous.slice(end), start + pasted.length, 'insertFromPaste')
        }}
        onChange={event => {
          const input = event.currentTarget
          applyEdit(input, input.value, input.selectionStart ?? input.value.length, (event.nativeEvent as InputEvent).inputType)
        }} />
    </div>
    <span id={inputId + '-hint'} className="field-hint">{t(savedNotice ?? hint)}</span>
    {error && <span id={inputId + '-error'} className="field-error">{t(error)}</span>}
  </div>
}

// Ortak girişler, kayıt ve düzenlemede aynı sınırları, etiketleri ve hata bağlantılarını kullanır.
function patientField({ prefix, draft, errors, onChange, onBlur }: FieldsProps, field: TextInput, label: string) {
  return <TextField id={prefix + '-' + field} name={field} label={t(label)}
    maxLength={fieldLimits[field]}
    required value={draft[field]} error={t(errors[field])} onBlur={() => onBlur(field)}
    onChange={event => onChange(field, event.target.value)} />
}

// Kimlik alanını çağıran ekran sağlar. Kayıt düzenlenebilir giriş, profil ise salt okunur metin gösterir.
export function PatientDetailFields(props: FieldsProps & { identity: ReactNode }) {
  const { prefix, draft, errors, disabled, onChange, onBlur, identity } = props
  const addressId = prefix + '-address'
  const conditionId = prefix + '-condition'
  const genderId = prefix + '-gender'
  const condition = <div className="field">
      <label htmlFor={conditionId}>{t("Condition level")}</label>
      <select id={conditionId} name="conditionLevel" className="text-field" required value={draft.conditionLevel}
        aria-invalid={Boolean(errors.conditionLevel)} aria-describedby={errors.conditionLevel ? conditionId + '-error' : undefined}
        onBlur={() => onBlur('conditionLevel')} onChange={event => onChange('conditionLevel', event.target.value as PatientDetailsDraft['conditionLevel'])}>
        <option value="">{t("Choose a condition level")}</option>
        <option value="MILD">{t("Mild")}</option>
        <option value="MODERATE">{t("Moderate")}</option>
        <option value="ADVANCED">{t("Advanced")}</option>
      </select>
      {errors.conditionLevel && <span id={conditionId + '-error'} className="field-error">{t(errors.conditionLevel)}</span>}
    </div>
  return <><fieldset className="registration-details" disabled={disabled}>
    <legend>{t("Patient details")}</legend>
    <div className="registration-fields">
      {t(patientField(props, 'firstName', 'First name'))}
      {t(patientField(props, 'lastName', 'Last name'))}
      {identity}
      <DateField id={prefix + '-dateOfBirth'} name="dateOfBirth" label={t("Date of birth")} required
        min={earliestPatientBirthDate} max={localDateValue()} value={draft.dateOfBirth} error={errors.dateOfBirth}
        onValueChange={value => onChange('dateOfBirth', value)} onBlur={() => onBlur('dateOfBirth')} />
      {/* Eski sunucu değerini gösteririz. Geçerli seçenek, ancak kullanıcı seçerse taslağa yazılır. */}
      <div className="field">
        <label htmlFor={genderId}>{t("Gender")}</label>
        <select id={genderId} name="gender" className="text-field" required value={draft.gender}
          aria-invalid={errors.gender ? true : undefined} aria-describedby={errors.gender ? genderId + '-error' : undefined}
          onBlur={() => onBlur('gender')} onChange={event => onChange('gender', event.target.value)}>
          <option value="">{t("Choose a gender option")}</option>
          {draft.gender && !isSupportedGender(draft.gender) && <option value={draft.gender} disabled>
            {t("Current value:")} {draft.gender} {t("(choose a supported option)")}
          </option>}
          {genderOptions.map(option => <option key={option.value} value={option.value}>{t(option.label)}</option>)}
        </select>
        {errors.gender && <span id={genderId + '-error'} className="field-error">{t(errors.gender)}</span>}
      </div>
      {condition}
    </div>
  </fieldset>
  <fieldset className="registration-contact" disabled={disabled}>
    <legend>{t("Contact information")}</legend>
    <div className="registration-fields">
      <PatientPhoneField {...props} field="phone" label={t("Phone number")} />
      <div className="field registration-wide">
        <label htmlFor={addressId}>{t("Address")}</label>
        <textarea id={addressId} name="address" className="text-field" rows={2}
          maxLength={fieldLimits.address} required value={draft.address}
          aria-invalid={Boolean(errors.address)} aria-describedby={errors.address ? addressId + '-error' : undefined}
          onBlur={() => onBlur('address')} onChange={event => onChange('address', event.target.value)} />
        {errors.address && <span id={addressId + '-error'} className="field-error">{t(errors.address)}</span>}
      </div>
    </div>
  </fieldset></>
}

// Yakın bilgileri gösterildiğinde üç alan da birlikte doldurulur. Kapalıyken yalnızca ekleme seçeneği görünür.
export function PatientRelativeFields({ toggle, open = true, ...props }: FieldsProps & { advanced: boolean; toggle?: ReactNode; open?: boolean }) {
  return <fieldset className="registration-relative" disabled={props.disabled}>
    <legend>{t("Relative contact")}</legend>
    <div className="registration-relative-head">{toggle}
      <p className="muted">{t(!open || props.advanced
        ? 'Required for the Advanced condition level.'
        : 'Complete all three fields to include this contact.')}</p></div>
    {open && <div className="registration-fields">
      {t(patientField(props, 'relativeFullName', 'Relative’s full name'))}
      {t(patientField(props, 'relativeRelationship', 'Relationship'))}
      <PatientPhoneField {...props} field="relativePhone" label={t("Relative’s phone number")} />
    </div>}
  </fieldset>
}
