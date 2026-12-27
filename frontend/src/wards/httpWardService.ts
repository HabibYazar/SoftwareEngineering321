import { t } from '../i18n/language.ts'
import { isPatientId } from '../patients/validation.ts'
import { assertResponse, httpJson, httpResponse, jsonBody, listOf, object, pathId, WorkflowError } from '../sprintWorkflows/http.ts'
import type { Ward, WardService } from '../sprintWorkflows/model.ts'
import { bedStatusLabels, type BedStatus, type MaintenanceBed, type MaintenancePlan, type MaintenanceStaff, type WardInventoryService } from './inventory.ts'

const statusKeys = Object.keys(bedStatusLabels) as BedStatus[]
const validStatus = (value: unknown): value is BedStatus =>
  typeof value === 'string' && Object.hasOwn(bedStatusLabels, value)
const text = (value: unknown): value is string => typeof value === 'string' && Boolean(value.trim())
const optionalText = (value: unknown) => value === undefined || text(value)
const version = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

type BedDto = { id: string; label: string; occupied: boolean; status: BedStatus; statusReason?: string | null; version: number; room?: string }
type WardDto = { id: string; name: string; active: boolean; departmentId?: string; department?: string; beds: BedDto[]; statusCounts: Record<BedStatus, number>; total: number }

const validBed = (value: unknown): value is BedDto =>
  object(value) && isPatientId(value.id) && text(value.label) && validStatus(value.status)
  && value.occupied === (value.status === 'OCCUPIED') && version(value.version)
  && (value.status === 'OUT_OF_SERVICE' ? text(value.statusReason) : value.statusReason == null || text(value.statusReason))
  && optionalText(value.room) && typeof value.statusChangedAt === 'string' && Number.isFinite(Date.parse(value.statusChangedAt))

function validWard(value: unknown): value is WardDto {
  if (!object(value) || !isPatientId(value.id) || !text(value.name) || typeof value.active !== 'boolean'
    || !optionalText(value.department) || (value.departmentId !== undefined && !isPatientId(value.departmentId))
    || !Array.isArray(value.beds) || !value.beds.every(validBed) || value.total !== value.beds.length) return false
  const counts = value.statusCounts
  const beds: BedDto[] = value.beds
  return object(counts) && statusKeys.every(status => counts[status] === beds.filter(bed => bed.status === status).length)
}

async function loadWards(request: typeof fetch, signal: AbortSignal, includeClosed = false): Promise<Ward[]> {
  const wards = listOf(await httpJson(request, includeClosed ? '/wards?includeClosed=true' : '/wards', { signal }), validWard)
  const seenWards = new Set<string>()
  const seenBeds = new Set<string>()
  for (const ward of wards) {
    assertResponse(!seenWards.has(ward.id) && (includeClosed || ward.active))
    seenWards.add(ward.id)
    for (const bed of ward.beds) {
      assertResponse(!seenBeds.has(bed.id))
      seenBeds.add(bed.id)
    }
  }
  return wards.map(({ id, name, active, departmentId, department, statusCounts, beds }) => ({
    id, name, active, statusCounts, ...(departmentId ? { departmentId, department } : {}),
    beds: beds.map(({ statusReason, ...bed }) => ({ ...bed, ...(statusReason ? { reason: statusReason } : {}) })),
  }))
}

type MaintenanceDto = {
  bedId: string; label: string; wardId: string; wardName: string; statusReason?: string | null; since: string
  responsibleId?: string | null; responsibleName?: string | null; responsibleRole?: string | null; dueOn?: string | null; overdue: boolean
}
const dateOnly = (value: unknown) => value == null || (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value))
const validMaintenance = (value: unknown): value is MaintenanceDto =>
  object(value) && isPatientId(value.bedId) && isPatientId(value.wardId) && text(value.label) && text(value.wardName)
  && typeof value.since === 'string' && Number.isFinite(Date.parse(value.since)) && typeof value.overdue === 'boolean'
  && (value.responsibleId == null || isPatientId(value.responsibleId)) && dateOnly(value.dueOn)
  && (value.responsibleId == null) === (value.responsibleName == null)

export function createHttpWardService(request: typeof fetch): WardService {
  return { list: signal => loadWards(request, signal) }
}

export function createHttpWardInventory({ read, manage, status, cleaning, includeClosed }: {
  read: typeof fetch; manage: typeof fetch; status: typeof fetch; cleaning: typeof fetch; includeClosed: () => boolean
}): WardInventoryService {
  async function saveWard(path: string, method: string, body: { name?: string; active?: boolean }, signal: AbortSignal, id?: string) {
    const row = await httpJson(manage, path, { method, signal, ...jsonBody(body) })
    assertResponse(object(row) && isPatientId(row.id) && (!id || id === row.id) && text(row.name) && typeof row.active === 'boolean')
  }
  async function changeStatus(request: typeof fetch, id: string, status: string, reason: string, signal: AbortSignal,
    plan?: MaintenancePlan) {
    // #361: the plan travels only with OUT_OF_SERVICE; leaving that status removes it on the server.
    const maintenance = status === 'OUT_OF_SERVICE' && plan
      ? { maintenanceResponsibleId: plan.responsibleId ? pathId(plan.responsibleId) : null, maintenanceDueOn: plan.dueOn || null } : {}
    const row = await httpJson(request, '/beds/' + pathId(id) + '/status', {
      method: 'PUT', signal, ...jsonBody({ status, statusReason: reason || null, ...maintenance }),
    })
    assertResponse(validBed(row) && row.id === id && row.status === status)
  }
  async function cleaningList(signal: AbortSignal) {
    return listOf(await httpJson(cleaning, '/beds/cleaning', { signal }),
      (row): row is { bedId: string; label: string; wardName: string; waitingSince: string } =>
        object(row) && isPatientId(row.bedId) && isPatientId(row.wardId) && text(row.label) && text(row.wardName)
        && typeof row.waitingSince === 'string' && Number.isFinite(Date.parse(row.waitingSince)))
      .map(({ bedId, label, wardName, waitingSince }) => ({ id: bedId, label, wardName, waitingSince }))
  }
  // Sunucu, durumu değişmiş yatakta da yetki eksikliğinde de 403 döner. Temizlik listesi aynı yetkiyi ister:
  // liste okunabiliyor ve yatak artık içinde değilse durum değişmiştir. Her başka sonuçta ilk hata korunur.
  async function leftCleaning(id: string, failure: unknown, signal: AbortSignal) {
    if (!(failure instanceof WorkflowError)) return false
    if (failure.code !== 'ACCESS_DENIED') return failure.code === 'BED_STATUS_CONFLICT'
    try { return !(await cleaningList(signal)).some(bed => bed.id === id) }
    catch { return false }
  }
  return {
    async list(signal) {
      return (await loadWards(read, signal, includeClosed())).map(({ statusCounts: _, active, ...ward }) => ({ ...ward, active: active === true }))
    },
    cleaning: cleaningList,
    saveWard({ id, name, active }, signal) {
      if (id && typeof active !== 'boolean') throw new WorkflowError('Refresh the ward inventory before editing this ward.')
      return saveWard(id ? '/wards/' + pathId(id) : '/wards', id ? 'PUT' : 'POST', id ? { name, active } : { name }, signal, id)
    },
    setWardActive(id, active, signal, name) {
      if (!name) throw new WorkflowError('Refresh the ward inventory before changing this ward.')
      return saveWard('/wards/' + pathId(id), 'PUT', { name, active }, signal, id)
    },
    async saveBed({ id, wardId, label, version: savedVersion }, signal) {
      if (id && !version(savedVersion)) throw new WorkflowError('Refresh the ward inventory before editing this bed.')
      const row = await httpJson(manage, id ? '/beds/' + pathId(id) : '/wards/' + pathId(wardId) + '/beds', {
        method: id ? 'PUT' : 'POST', signal,
        ...jsonBody(id ? { wardId: pathId(wardId), label, version: savedVersion } : { label }),
      })
      assertResponse(validBed(row) && (!id || row.id === id))
    },
    async removeBed(id, signal) {
      await httpResponse(manage, '/beds/' + pathId(id), { method: 'DELETE', signal })
    },
    setStatus(id, next, reason, signal, plan) { return changeStatus(status, id, next, reason, signal, plan) },
    async maintenance(signal) {
      return listOf(await httpJson(status, '/beds/maintenance', { signal }), validMaintenance).map(row => ({
        id: row.bedId, label: row.label, wardName: row.wardName, overdue: row.overdue, since: row.since,
        ...(row.statusReason ? { reason: row.statusReason } : {}), ...(row.responsibleId ? { responsibleId: row.responsibleId } : {}),
        ...(row.responsibleName ? { responsibleName: row.responsibleName } : {}), ...(row.responsibleRole ? { responsibleRole: row.responsibleRole } : {}),
        ...(row.dueOn ? { dueOn: row.dueOn } : {}),
      }) satisfies MaintenanceBed)
    },
    async maintenanceStaff(signal) {
      return listOf(await httpJson(status, '/beds/maintenance/staff', { signal }), (row): row is MaintenanceStaff =>
        object(row) && isPatientId(row.id) && text(row.displayName) && text(row.role))
        .map(({ id, displayName, role }) => ({ id, displayName, role }))
    },
    async finishCleaning(id, signal) {
      try { await changeStatus(cleaning, id, 'AVAILABLE', '', signal) }
      catch (failure) {
        if (!await leftCleaning(id, failure, signal)) throw failure
        throw new WorkflowError(t('The bed status has changed. Refresh the cleaning list.'), 'BED_STATUS_CONFLICT')
      }
    },
  }
}
