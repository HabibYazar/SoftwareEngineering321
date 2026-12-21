import { useCallback, useState, type ReactNode } from 'react'
import { plainName } from '../admin/hours/doctorName'
import type { ApiAuditService, ApiStaffService } from '../admin/httpAdminService'
import { shiftLabels, type Shift } from '../admin/shifts/model'
import { Comparison } from '../analytics/Charts'
import { activityEvents } from '../analytics/auditActivity'
import { counts, duties } from '../analytics/metrics'
import { auditBuckets, auditGroups, bookingLoad, dayStart, type LoadCell } from '../analytics/operations'
import { hospitalDate } from '../appointments/model'
import { roleLabels, wardOccupancyPath } from '../auth/routing'
import { isPhysicianRole, roles } from '../auth/types'
import { adjacentCalendarDate, formatDateOnly } from '../components/dateOnly'
import type { RegisterHeaderRefresh } from '../components/refresh'
import { RefreshControl, useRefreshableResource } from '../components/refreshFeedback'
import { Alert } from '../components/ui'
import { useResource } from '../components/useResource'
import { dateLocale, t } from '../i18n'
import { Resource } from '../sprintWorkflows/ui'
import type { SprintServices, Ward } from '../sprintWorkflows/model'
import type { DirectoryServices } from '../staff/service'
import { elapsed } from '../wards/elapsed'
import { requestBed } from '../wards/focusBed'
import { bedStatusLabels, type BedStatus } from '../wards/inventory'
import { StatusSymbol } from '../wards/PlanCanvas'

type Loaded<T> = ReturnType<typeof useResource<T>>
const statuses = Object.keys(bedStatusLabels) as BedStatus[]
const clock = (time: number | string) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Istanbul', hour: '2-digit', minute: '2-digit' }).format(new Date(time))
const weekday = (day: string, style: 'short' | 'long' = 'short') => new Intl.DateTimeFormat(dateLocale(), { weekday: style, timeZone: 'UTC' }).format(new Date(day + 'T12:00:00Z'))

/** One failed source never hides the others. Failures are one line, not a card full of text. */
function Panel<T>({ title, href, className, source, extra, children }: {
  title: string; href?: string; className: string; source: Loaded<T>; extra?: ReactNode; children: (data: T) => ReactNode
}) {
  const data = source.lastSuccess?.data
  return <section className={'dash-panel ' + className} aria-label={t(title)}>
    <header><h2>{href ? <a href={'#' + href}>{t(title)}</a> : t(title)}</h2>{extra}</header>
    {source.state.status === 'error' && <p className="dash-note" role="alert">{t(data ? 'Could not refresh. Showing earlier data.' : 'Data unavailable.')}
      {' '}<button type="button" onClick={source.retry}>{t('Retry')}</button></p>}
    {data !== undefined ? children(data) : source.state.status === 'loading' && <p className="dash-note" role="status">{t('Loading…')}</p>}
  </section>
}

function Tile({ label, value, detail, href, tone, children }: {
  label: string; value: ReactNode; detail?: ReactNode; href: string; tone?: string; children?: ReactNode
}) {
  return <a className="dash-tile" href={'#' + href} data-tone={tone}>{children}<span>{t(label)}</span><strong>{value}</strong>{detail && <small>{detail}</small>}</a>
}

export function OperationsDashboard({ staff, audit, sprint, directory, registerHeader }: {
  staff?: ApiStaffService | null; audit?: ApiAuditService | null; sprint: SprintServices; directory?: DirectoryServices
  registerHeader?: RegisterHeaderRefresh
}) {
  const today = hospitalDate()
  const [focus, setFocus] = useState<BedStatus | ''>('')
  const loadWards = useCallback((signal: AbortSignal) => sprint.wards!.list(signal), [sprint])
  const wards = useRefreshableResource(sprint.wards ? loadWards : null, 'Workspace overview', false)
  const version = wards.attempt
  const loadShifts = useCallback((signal: AbortSignal) => sprint.shifts!.list(signal, { from: today, to: adjacentCalendarDate(today, 7)! }), [sprint, today])
  const shifts = useResource(sprint.shifts ? loadShifts : null, version)
  const loadStaff = useCallback((signal: AbortSignal) => staff!.list(signal), [staff])
  const people = useResource(staff ? loadStaff : null, version)
  const loadAudit = useCallback(async (signal: AbortSignal) => {
    const now = Date.now()
    const { events, since } = await activityEvents(audit!, signal, now)
    return auditBuckets(events, now, since)
  }, [audit])
  const events = useResource(audit ? loadAudit : null, version)

  const now = Date.now(), midnight = dayStart(today)
  const beds = wards.lastSuccess?.data.flatMap(ward => ward.beds)
  const count = (status: BedStatus) => beds?.filter(bed => bed.status === status).length ?? 0
  const usable = beds ? beds.length - count('OUT_OF_SERVICE') : 0
  const occupancy = usable ? Math.round(count('OCCUPIED') / usable * 100) : 0
  const waiting = beds?.filter(bed => bed.status === 'CLEANING' && bed.statusChangedAt).map(bed => bed.statusChangedAt!).sort()[0]
  const duty = shifts.lastSuccess?.data.filter(row => Date.parse(row.startsAt) < midnight + 86_400_000 && Date.parse(row.endsAt) > midnight)
  const active = new Set(duty?.filter(row => Date.parse(row.startsAt) <= now && now < Date.parse(row.endsAt)).map(row => row.clinicianId))
  const accounts = people.lastSuccess?.data
  const counted = events.lastSuccess?.data.filter(bin => bin.complete)
  const denied = counted?.length ? counted.reduce((sum, bin) => sum + bin.values[2], 0) : undefined

  return <div className="dashboard">
    <div className="dash-head"><h1 id="page-title" tabIndex={-1}>{t('Hospital operations')}</h1>
      <time dateTime={today}>{weekday(today, 'long')} · {formatDateOnly(today)}</time>
      <RefreshControl label={t("Refresh overview")} pending={wards.state.status === 'loading'} refreshing={wards.refreshing}
        onRefresh={wards.refresh} lastSuccess={wards.lastSuccess} registerHeader={registerHeader} /></div>
    {wards.state.status === 'error' && wards.lastSuccess &&
      <Alert tone="error">{t("Could not refresh the overview. Showing the last successful result.")}</Alert>}
    <Resource resource={wards.display} loading="Loading overview…">{rows => <>
      <div className="dash-tiles">
        <Tile label="Bed occupancy" value={occupancy + '%'} detail={count('OCCUPIED') + ' / ' + usable + ' ' + t('usable beds')} href={wardOccupancyPath}>
          <i className="dash-ring" style={{ backgroundImage: `conic-gradient(var(--bed-used) ${occupancy}%, var(--track) 0)` }} aria-hidden="true" /></Tile>
        <Tile label="Free beds" value={count('AVAILABLE')} detail={t('ready for admission')} href="/wards/admissions" tone={count('AVAILABLE') ? undefined : 'alert'} />
        <Tile label="Waiting for cleaning" value={count('CLEANING')} detail={waiting ? t('longest') + ' ' + elapsed(waiting) : t('none waiting')} href="/wards/cleaning" />
        <Tile label="Out of service" value={count('OUT_OF_SERVICE')} detail={t('beds')} href="/wards/management" />
        {duty && <Tile label="Doctors on duty now" value={active.size} detail={new Set(duty.map(row => row.clinicianId)).size + ' ' + t('scheduled today')} href="/admin/physician-shifts" />}
        {accounts && <Tile label="Active staff accounts" value={accounts.filter(row => row.status === 'ACTIVE').length} detail={'/ ' + accounts.length + ' ' + t('accounts')} href="/admin/staff" />}
        {denied !== undefined && <Tile label="Denied or failed" value={denied} detail={counted!.length === 12 ? t('last 24 hours') : t('since') + ' ' + clock(counted![0].at)} href="/admin/audit-logs" tone={denied ? 'alert' : undefined} />}
      </div>
      <div className="dash-grid">
        <Panel title="Beds by ward" href={wardOccupancyPath} className="dash-beds" source={wards} extra={<div className="dash-key" role="group" aria-label={t('Highlight by status')}>
          {statuses.map(status => <button type="button" key={status} aria-pressed={focus === status} onClick={() => setFocus(focus === status ? '' : status)}>
            <StatusSymbol status={status} />{t(bedStatusLabels[status])}</button>)}</div>}>
          {() => <BedMap wards={rows} focus={focus} />}</Panel>
        {sprint.shifts && <Panel title="Duty today" href="/admin/physician-shifts" className="dash-duty" source={shifts}
          extra={<Key items={Object.values(shiftLabels)} />}>{() => <DutyChart rows={duty ?? []} day={today} midnight={midnight} now={now} />}</Panel>}
        {sprint.hours && sprint.appointments && directory && <BookingPanel sprint={sprint} directory={directory} shifts={shifts} today={today} version={version} />}
        {staff && <Panel title="Staff by role" href="/admin/staff" className="dash-staff" source={people}>{list => {
          const totals = roles.map(role => ({ role, value: list.filter(row => row.role === role && row.status === 'ACTIVE').length })).sort((a, b) => b.value - a.value)
          const top = Math.max(1, totals[0].value), loose = list.filter(row => isPhysicianRole(row.role) && !row.departmentId).length
          return <><ul className="dash-bars">{totals.map(({ role, value }) => <li key={role}><span>{t(roleLabels[role])}</span><i><b style={{ width: value / top * 100 + '%' }} /></i><strong>{value}</strong></li>)}</ul>
            {loose > 0 && <p className="dash-note">{t('Doctors without a department')}: {loose}</p>}</>
        }}</Panel>}
        {audit && <Panel title="System activity · 24 h" href="/admin/audit-logs" className="dash-audit" source={events}>{bins => {
          const full = bins.filter(bin => bin.complete)
          const top = Math.max(1, ...full.map(bin => bin.values.reduce((a, b) => a + b, 0)))
          return <><div className="dash-columns" role="img" aria-label={auditGroups.map((group, i) => t(group) + ' ' + full.reduce((sum, bin) => sum + bin.values[i], 0)).join(', ')}>
            {bins.map((bin, i) => <div key={i} data-missing={!bin.complete || undefined} title={clock(bin.at) + ' – ' + clock(bin.at + 7_200_000) + '\n' + (!bin.complete ? t('Not counted') : auditGroups.map((group, k) => t(group) + ' · ' + bin.values[k]).join('\n'))}>
              <span>{bin.complete && bin.values.map((value, k) => value > 0 && <b key={k} data-series={k} style={{ height: Math.max(2, value / top * 100) + '%' }} />)}</span>
              {i % 3 === 0 && <small>{clock(bin.at)}</small>}</div>)}</div>
            {full.length < bins.length && <p className="dash-note" role="status">{t('There is too much activity to count the whole day. Earlier hours are not shown.')}</p>}
            <Key items={[...auditGroups]} /></>
        }}</Panel>}
      </div>
      {sprint.appointments && directory && <Comparison version={version} service={sprint.appointments} directory={directory} />}
    </>}</Resource>
  </div>
}

function Key({ items }: { items: string[] }) {
  return <div className="dash-key">{items.map((item, i) => <span key={item}><i data-series={i} />{t(item)}</span>)}</div>
}

function BedMap({ wards, focus }: { wards: Ward[]; focus: BedStatus | '' }) {
  if (!wards.length) return <p className="dash-note">{t('No wards to display.')}</p>
  return <ul className="bed-map">{[...wards].sort((a, b) => b.beds.length - a.beds.length).map(ward => {
    const used = ward.beds.filter(bed => bed.status === 'OCCUPIED').length
    const usable = ward.beds.filter(bed => bed.status !== 'OUT_OF_SERVICE').length
    return <li key={ward.id}><div><strong>{ward.name}</strong><small>{used}/{usable} · {usable ? Math.round(used / usable * 100) : 0}%</small></div>
      <div className="bed-cells">{ward.beds.map(bed => <a key={bed.id} href={'#' + wardOccupancyPath} onClick={() => requestBed(bed.id)} data-status={bed.status} data-dim={focus && bed.status !== focus ? true : undefined}
        aria-label={bed.label + ' · ' + t(bedStatusLabels[bed.status])}
        title={bed.label + ' · ' + t(bedStatusLabels[bed.status]) + (bed.statusChangedAt ? ' · ' + elapsed(bed.statusChangedAt) : '')}><StatusSymbol status={bed.status} /></a>)}</div></li>
  })}</ul>
}

function DutyChart({ rows, day, midnight, now }: { rows: Shift[]; day: string; midnight: number; now: number }) {
  if (!rows.length) return <p className="dash-note">{t('No shifts scheduled.')}</p>
  const place = (time: number) => Math.min(100, Math.max(0, (time - midnight) / 864_000))
  const people = [...new Set(rows.map(row => row.clinicianId))]
  const types = Object.keys(shiftLabels)
  const cover = duties(rows, day).coverage, peak = Math.max(1, ...cover), gaps = cover.filter(value => !value).length
  return <div className="duty-chart">
    <div className="duty-cover"><span>{t('Doctors per hour')}</span><div role="img" aria-label={t('Doctors per hour') + ': ' + cover.map((value, hour) => hour + ':00 ' + value).join(', ')}>
      {cover.map((value, hour) => <i key={hour} data-empty={!value || undefined} title={String(hour).padStart(2, '0') + ':00 · ' + value + ' ' + t('doctors')}>
        <b style={{ height: value / peak * 100 + '%' }} /></i>)}</div></div>
    <ul>{people.map(id => {
      const own = rows.filter(row => row.clinicianId === id)
      return <li key={id}><span title={own[0].clinicianName}>{plainName(own[0].clinicianName ?? '—')}</span><div>{own.map(row => {
        const from = place(Date.parse(row.startsAt)), to = place(Date.parse(row.endsAt))
        return <b key={row.id} data-series={types.indexOf(row.type)} style={{ left: from + '%', width: to - from + '%' }}
          title={(row.clinicianName ?? '') + '\n' + t(shiftLabels[row.type]) + ' · ' + clock(row.startsAt) + '–' + clock(row.endsAt)} />
      })}<i className="duty-now" style={{ left: place(now) + '%' }} /></div></li>
    })}</ul>
    <div className="duty-axis" aria-hidden="true">{[0, 6, 12, 18, 24].map(hour => <small key={hour} style={{ left: hour / .24 + '%' }}>{String(hour).padStart(2, '0')}</small>)}</div>
    {gaps > 0 && <p className="dash-note"><i className="gap-mark" /> {gaps} {t('hours without a doctor on shift')}</p>}
  </div>
}

function BookingPanel({ sprint, directory, shifts, today, version }: {
  sprint: SprintServices; directory: DirectoryServices; shifts: Loaded<Shift[]>; today: string; version: number
}) {
  const [picked, setPicked] = useState('')
  const loadDoctors = useCallback((signal: AbortSignal) => directory.doctors.listClinicians(null, signal), [directory])
  const doctors = useResource(loadDoctors, version)
  const list = doctors.lastSuccess?.data
  const departments = counts(list?.map(row => row.department) ?? [])
  const department = picked || departments[0]?.label
  const duty = shifts.lastSuccess?.data
  const load = useCallback((signal: AbortSignal) => bookingLoad({ hours: sprint.hours!, appointments: sprint.appointments! },
    list!.filter(row => row.department === department).map(row => ({ id: row.id, name: row.displayName })), duty ?? [], adjacentCalendarDate(today, 1)!, 7, signal),
  [sprint, list, department, duty, today])
  const chart = useResource(list && department && (duty || !sprint.shifts) ? load : null)
  const source = doctors.state.status === 'error' ? doctors as unknown as typeof chart : shifts.state.status === 'error' && !duty ? shifts as unknown as typeof chart : chart
  return <Panel title="Booking load · next 7 days" href="/appointments" className="dash-load" source={source}
    extra={<select aria-label={t('Department')} value={department ?? ''} onChange={event => setPicked(event.target.value)}>
      {departments.map(item => <option key={item.label} value={item.label}>{item.label} ({item.value})</option>)}</select>}>{rows => {
    const total = (cells: LoadCell[]) => ({ booked: cells.reduce((sum, cell) => sum + cell.booked, 0), capacity: cells.reduce((sum, cell) => sum + cell.capacity, 0) })
    const cell = (value: { booked: number; capacity: number }, label: string) => {
      const share = value.capacity ? value.booked / value.capacity : 0
      return <td key={label} data-empty={!value.capacity || undefined} data-strong={share > .55 || undefined} style={value.capacity ? { '--share': Math.round(share * 100) + '%' } as object : undefined}
        title={label + '\n' + (value.capacity ? value.booked + ' / ' + value.capacity + ' ' + t('slots booked') : t('No working hours'))}>{value.capacity ? Math.round(share * 100) + '%' : '–'}</td>
    }
    const days = rows[0]?.cells.map(item => item.day) ?? []
    return <div className="load-table" tabIndex={0} role="region" aria-label={t('Booking load · next 7 days')}><table><thead><tr><th scope="col">{t('Doctor')}</th>
      {days.map(day => <th scope="col" key={day}>{weekday(day)} <small>{day.slice(8)}</small></th>)}</tr></thead>
      <tbody>{rows.map(row => <tr key={row.id}><th scope="row" title={row.name}>{plainName(row.name)}</th>{row.cells.map(item => cell(item, row.name + ' · ' + weekday(item.day, 'long')))}</tr>)}</tbody>
      {rows.length > 1 && <tfoot><tr><th scope="row">{t('Department total')}</th>{days.map((day, i) => cell(total(rows.map(row => row.cells[i])), weekday(day, 'long')))}</tr></tfoot>}</table></div>
  }}</Panel>
}
