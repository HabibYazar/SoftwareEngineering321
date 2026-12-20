import { isPatientId } from '../patients/validation.ts'
import { assertResponse, httpJson, httpResponse, jsonBody, listOf, object, pathId, WorkflowError } from '../sprintWorkflows/http.ts'
import { allergyTypes, compareMedications, compareReports, reportTypes, type ClinicalNote, type ClinicalRecordsService,
  type DiagnosisCode, type History, type Medication, type Report } from './model.ts'

const optionalText = (value: unknown) => value === undefined || typeof value === 'string'
const textList = (value: unknown) => Array.isArray(value) && value.every(item => typeof item === 'string')
const version = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
const patient = (id: string) => '/patients/' + pathId(id)
function notePath(encounterId: string, patientId: string) {
  pathId(patientId)
  const id = pathId(encounterId)
  if (id.toLowerCase() === patientId.toLowerCase()) throw new WorkflowError('Select a valid examination record.')
  return '/encounters/' + id + '/clinical-note'
}

function isNote(value: unknown): value is ClinicalNote {
  return object(value) && isPatientId(value.encounterId) && isPatientId(value.patientId)
    && typeof value.complaint === 'string' && typeof value.findings === 'string' && typeof value.diagnosis === 'string'
    && optionalText(value.icd10Code) && typeof value.editable === 'boolean' && typeof value.updatedAt === 'string'
}

function isCode(value: unknown): value is DiagnosisCode {
  return object(value) && typeof value.code === 'string' && typeof value.title === 'string'
}

function isHistory(value: unknown): value is History {
  return object(value) && isPatientId(value.patientId) && textList(value.chronicConditions)
    && textList(value.previousIllnesses) && textList(value.surgeries) && version(value.version)
    && typeof value.hasAllergies === 'boolean' && typeof value.hasDrugAllergies === 'boolean'
    && (value.lastUpdatedAt === null || typeof value.lastUpdatedAt === 'string') && Array.isArray(value.allergies)
    && value.allergies.every(item => object(item) && allergyTypes.some(type => type === item.type)
      && typeof item.substance === 'string' && optionalText(item.notes))
}

function isMedication(value: unknown): value is Medication {
  return object(value) && isPatientId(value.id) && typeof value.name === 'string' && typeof value.startDate === 'string'
    && optionalText(value.dosage) && optionalText(value.endDate) && optionalText(value.notes) && version(value.version)
    && (value.status === 'CURRENT' || value.status === 'PAST')
}

function isReport(value: unknown): value is Report {
  return object(value) && isPatientId(value.id) && isPatientId(value.authorId) && typeof value.authorName === 'string'
    && reportTypes.some(type => type === value.type) && typeof value.title === 'string' && typeof value.reportDate === 'string'
    && typeof value.createdAt === 'string' && optionalText(value.content)
    && (value.attachment === undefined || (object(value.attachment) && typeof value.attachment.fileName === 'string'
      && typeof value.attachment.sha256 === 'string' && typeof value.attachment.size === 'number'))
}

export function createHttpClinicalRecordsService(request: typeof fetch, noteRead = request, noteWrite = request,
  recordWrite = request): ClinicalRecordsService {
  return {
    async codes(signal) {
      return listOf(await httpJson(request, '/icd10-codes', { signal }), isCode)
    },
    async note(encounterId, patientId, signal) {
      try {
        const data = await httpJson(noteRead, notePath(encounterId, patientId), { signal })
        assertResponse(isNote(data) && data.encounterId === encounterId && data.patientId === patientId)
        return data
      } catch (error) {
        // Muayenenin bulunamadığı 404 ile henüz not oluşturulmadığı 404 farklı anlam taşır.
        if (error instanceof WorkflowError && error.code === 'CLINICAL_NOTE_NOT_FOUND') return null
        throw error
      }
    },
    async saveNote(encounterId, patientId, input, signal) {
      const data = await httpJson(noteWrite, notePath(encounterId, patientId), { method: 'PUT', signal, ...jsonBody(input) })
      assertResponse(isNote(data) && data.encounterId === encounterId && data.patientId === patientId)
      return data
    },
    async history(patientId, signal) {
      const data = await httpJson(request, patient(patientId) + '/medical-history', { signal })
      assertResponse(isHistory(data) && data.patientId === patientId)
      return data
    },
    async saveHistory(patientId, input, signal) {
      const data = await httpJson(recordWrite, patient(patientId) + '/medical-history', { method: 'PUT', signal, ...jsonBody(input) })
      assertResponse(isHistory(data) && data.patientId === patientId)
      return data
    },
    async medications(patientId, signal) {
      return listOf(await httpJson(request, patient(patientId) + '/medications', { signal }), isMedication).sort(compareMedications)
    },
    async saveMedication(patientId, input, previous, signal) {
      const path = patient(patientId) + '/medications' + (previous ? '/' + pathId(previous.id) : '')
      const data = await httpJson(recordWrite, path, {
        method: previous ? 'PUT' : 'POST', signal, ...jsonBody(previous ? { ...input, version: previous.version } : input),
      })
      assertResponse(isMedication(data) && (!previous || previous.id === data.id))
      return data
    },
    async reports(patientId, signal) {
      return listOf(await httpJson(request, patient(patientId) + '/reports', { signal }), isReport).sort(compareReports)
    },
    async report(patientId, id, signal) {
      const data = await httpJson(request, patient(patientId) + '/reports/' + pathId(id), { signal })
      assertResponse(isReport(data) && data.id === id)
      return data
    },
    async saveReport(patientId, input, file, signal) {
      const path = patient(patientId) + '/reports'
      if (file) {
        const body = new FormData()
        // Multipart sınırını tarayıcı ekler. JSON parçasının türü controller ile eşleşir.
        body.set('report', new Blob([JSON.stringify(input)], { type: 'application/json' }))
        body.set('file', file)
        const data = await httpJson(recordWrite, path, { method: 'POST', signal, body })
        assertResponse(isReport(data) && data.attachment)
        return data
      }
      const data = await httpJson(recordWrite, path, { method: 'POST', signal, ...jsonBody(input) })
      assertResponse(isReport(data))
      return data
    },
    async download(patientId, id, signal) {
      const response = await httpResponse(request, patient(patientId) + '/reports/' + pathId(id) + '/file', { signal })
      assertResponse(response.headers.get('Content-Type')?.split(';')[0] === 'application/pdf')
      return response.blob()
    },
  }
}
