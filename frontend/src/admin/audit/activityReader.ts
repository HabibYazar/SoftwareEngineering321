import { hospitalDate } from '../../appointments/model.ts'
import type { ApiAuditEntry, ApiAuditService } from '../httpAdminService.ts'

export type ActivityEvent = Pick<ApiAuditEntry, 'id' | 'occurredAt' | 'action' | 'category' | 'result'>
/** Events with the same hour and result; `occurredAt` is the start of the hour. */
export type ActivityCount = Pick<ActivityEvent, 'occurredAt' | 'result'> & { count: number }
/** `since` is null when the whole period was read. Otherwise only events after that time are complete. */
export type Activity = { events: (ActivityEvent | ActivityCount)[]; since: number | null }

const DAY = 86_400_000
type Events = { events: ActivityEvent[]; since: number | null }
export const activityLimits = { page: 500, overlap: 20, lanes: 4, requests: 60, settle: 10_000 }

type Row = ActivityEvent & { at: number }
type Known = { from: string; rank: number; id: number; rows: Row[]; since: number | null }
// Audit records never change, so one session reads each of them once. Names and targets are not kept.
const known = new WeakMap<ApiAuditService, Known>()

class Moved extends Error {
  constructor() { super('Activity changed. Refresh to retry.') }
}

/**
 * The last 24 hours for the chart. The server counts them in one read, so opening the page leaves one audit record
 * for the chart (#152). Reading the events page by page left one record per 500 events; it remains only for a
 * service that offers no counts.
 */
export async function readActivity(service: ApiAuditService, signal: AbortSignal): Promise<Activity & { now: number }> {
  if (!service.activity) {
    const now = Date.now()
    return { ...await activityEvents(service, signal, now), now }
  }
  const { to, counts } = await service.activity(signal)
  return { events: counts.map(({ hour, result, count }) => ({ occurredAt: hour, result, count })), since: null, now: Date.parse(to) }
}

/**
 * Events of the last 24 hours, newest first.
 *
 * The API offers day filters and offset pages but no totals per hour or result. Offsets count from the newest
 * record and every read adds one, so a row is identified by its rank from the oldest end, which new records do
 * not change. Neighbouring pages overlap and must agree on the shared rows; a record that was committed late
 * shifts the ranks and is caught there.
 */
export async function activityEvents(service: ApiAuditService, signal: AbortSignal, now = Date.now()): Promise<Events> {
  try {
    try {
      return await scan(service, signal, now, known.get(service))
    } catch (error) {
      if (!(error instanceof Moved)) throw error
      return await scan(service, signal, now)
    }
  } catch (error) {
    if (!signal.aborted) known.delete(service)
    throw error
  }
}

async function scan(service: ApiAuditService, signal: AbortSignal, now: number, cache?: Known): Promise<Events> {
  const { page: limit, overlap, lanes, requests } = activityLimits
  const start = now - DAY, from = hospitalDate(new Date(start))
  const earlier = cache?.from === from ? cache : undefined
  const rows = new Map<number, Row>()
  let total = 0, used = 0

  async function read(offset: number) {
    signal.throwIfAborted()
    used++
    const page = await service.search({ from, limit, offset }, signal)
    if (page.offset !== offset || (!page.items.length && offset < page.total)) throw new Error('Incomplete activity data')
    total = Math.max(total, page.total)
    return page
  }
  function add(page: Awaited<ReturnType<typeof read>>) {
    page.items.forEach(({ id, occurredAt, action, category, result }, index) => {
      const rank = page.total - page.offset - 1 - index, at = Date.parse(occurredAt)
      if (!Number.isFinite(at)) throw new Error('Invalid timestamp')
      const seen = rows.get(rank)
      if (seen ? seen.id !== id : rank < 0) throw new Moved()
      rows.set(rank, { id, occurredAt, action, category, result, at })
    })
  }

  const first = await read(0)
  add(first)
  const top = first.total - 1
  let low = first.total - first.items.length
  const joins = () => {
    const row = earlier && rows.get(earlier.rank)
    if (row && row.id !== earlier!.id) throw new Moved()
    return !!row && earlier!.rank >= low
  }
  let joined = joins(), stalled = 0
  const finished = () => joined || low <= 0 || rows.get(low)!.at <= start
  while (!finished() && used < requests) {
    // Ask only for ranks that can still matter: down to the known rows, or to the oldest record.
    const floor = earlier ? earlier.rank : 0
    const offsets: number[] = []
    for (let high = low - 1 + overlap; offsets.length < Math.min(lanes, requests - used) && high - overlap >= floor; high -= limit - overlap)
      offsets.push(Math.max(0, total - 1 - high))
    if (!offsets.length) throw new Moved()
    const before = low
    for (const page of await Promise.all(offsets.map(read))) {
      // Records written meanwhile push a page towards newer rows. A page that no longer touches its neighbour is read again.
      if (page.total - page.offset - 1 < low) break
      add(page)
      while (rows.has(low - 1)) low--
    }
    joined = joins()
    stalled = low < before ? 0 : stalled + 1
    if (stalled > 1) throw new Moved()
  }

  const fresh: Row[] = []
  for (let rank = top; rank >= Math.max(low, joined ? earlier!.rank + 1 : 0); rank--) fresh.push(rows.get(rank)!)
  let since = joined ? earlier!.since : finished() ? null : rows.get(low)!.at
  if (since !== null && since <= start) since = null
  const all = joined ? [...fresh, ...earlier!.rows] : fresh
  const inside = (row: Row) => row.at > (since ?? start)
  if (top >= 0) {
    // Records that are being written right now can still appear between the newest ones, so the last seconds are read again.
    const settled = rows.get(top)!.at - activityLimits.settle
    let rank = top
    while (rank > Math.max(low, joined ? earlier!.rank : 0) && rows.get(rank)!.at > settled) rank--
    known.set(service, { from, rank, id: rows.get(rank)!.id, rows: all.slice(top - rank).filter(inside), since })
  }
  return { events: all.filter(row => inside(row) && row.at <= now), since }
}
