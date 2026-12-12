import { hospitalDate } from '../appointments/model.ts'
import { isDateOnly } from '../components/dateOnly.ts'
import { allergyTypes, reportTypes, type HistoryInput, type MedicationInput, type NoteInput, type ReportInput } from './model.ts'

export type FieldErrors = Record<string, string>
export const earliestClinicalDate = '1900-01-01'
export const maxReportBytes = 5 * 1024 * 1024

function textError(value: string | undefined, limit: number, required = false) {
  const clean = value?.trim() ?? ''
  if (required && !clean) return 'This field is required.'
  if (clean.length > limit) return 'Use ' + limit + ' characters or fewer.'
  return ''
}

export function validateNote(input: NoteInput, codes: readonly string[]): FieldErrors {
  return {
    complaint: textError(input.complaint, 2000, true),
    findings: textError(input.findings, 4000, true),
    diagnosis: textError(input.diagnosis, 1000) || (!input.diagnosis?.trim() && !input.icd10Code ? 'Enter a diagnosis or select an ICD-10 code.' : ''),
    icd10Code: input.icd10Code && !codes.includes(input.icd10Code) ? 'Select a code from the catalog.' : '',
  }
}

export function validateHistory(input: HistoryInput): FieldErrors {
  const fields: FieldErrors = {}
  for (const key of ['chronicConditions', 'previousIllnesses', 'surgeries'] as const) {
    const entries = input[key].map(value => value.toLocaleLowerCase('tr-TR'))
    if (entries.length > 200) fields[key] = 'Enter up to 200 entries.'
    else if (entries.some(value => value.length > 500)) fields[key] = 'Use 500 characters or fewer per entry.'
    else if (new Set(entries).size !== entries.length) fields[key] = 'Remove repeated entries.'
  }
  if (input.allergies.length > 200) fields.allergies = 'Enter up to 200 allergies.'
  const seen = new Set<string>()
  input.allergies.forEach((allergy, index) => {
    const key = 'allergies[' + index + ']'
    const identity = allergy.type + '|' + allergy.substance.trim().toLocaleLowerCase('tr-TR')
    fields[key + '.type'] = allergyTypes.includes(allergy.type) ? '' : 'Choose an allergy type.'
    fields[key + '.substance'] = textError(allergy.substance, 200, true) || (seen.has(identity) ? 'Remove this duplicate allergy.' : '')
    fields[key + '.notes'] = textError(allergy.notes, 1000)
    seen.add(identity)
  })
  return fields
}

function dateError(value: string, today: string) {
  if (!value) return 'Enter a date.'
  if (!isDateOnly(value)) return 'Enter a valid date.'
  if (value < earliestClinicalDate) return 'Enter a date on or after January 1, 1900.'
  if (value > today) return 'Choose today or an earlier date.'
  return ''
}

export function medicationEndLimit(today: string) {
  const cutoffYear = Number(today.slice(0, 4)) + 10
  // Java LocalDate.plusYears ile aynı şekilde, hedef yılda olmayan 29 Şubat son güne çekilir.
  return cutoffYear + (today.slice(4) === '-02-29' ? '-02-28' : today.slice(4))
}

export function validateMedication(input: MedicationInput, today = hospitalDate()): FieldErrors {
  let endDate = ''
  if (input.endDate && !isDateOnly(input.endDate)) endDate = 'Enter a valid date.'
  else if (input.endDate && input.startDate && input.endDate < input.startDate) endDate = 'Choose a date on or after the start date.'
  else if (input.endDate && input.endDate > medicationEndLimit(today)) endDate = 'Choose an end date within 10 years.'
  return {
    name: textError(input.name, 200, true), dosage: textError(input.dosage, 200), notes: textError(input.notes, 1000),
    startDate: dateError(input.startDate, today), endDate,
  }
}

export function validateReport(input: ReportInput, file?: File, today = hospitalDate()): FieldErrors {
  let fileError = ''
  // İçerik güvenliği sunucuda doğrulanır. Burada yalnızca dosya türü ve boyutu kontrol edilir.
  if (file && (file.type !== 'application/pdf' || !/\.pdf$/i.test(file.name))) fileError = 'Select a PDF file.'
  else if (file && (file.size === 0 || file.size > maxReportBytes)) fileError = 'Select a nonempty PDF of up to 5 MiB.'
  return {
    type: reportTypes.includes(input.type) ? '' : 'Choose a report type.',
    title: textError(input.title, 200, true), reportDate: dateError(input.reportDate, today),
    content: textError(input.content, 10000, !file), file: fileError,
  }
}
