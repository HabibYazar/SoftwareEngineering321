import { useCallback, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { DateField } from '../components/DateField'
import type { DateRange } from '../components/dateRange'
import { isDateOnly } from '../components/dateOnly'
import { ChartCard, Kpi } from '../components/charts/ChartCard'
import { BarList, ChartEmpty, ColumnChart, formatNumber } from '../components/charts/Charts'
import type { RegisterHeaderRefresh } from '../components/refresh'
import { useHeaderRefresh, useRefreshableResource } from '../components/refreshFeedback'
import { formatDay, formatDuration, formatShortDay, formatTimestamp, hospitalToday } from '../components/time'
import { Alert, Button, Icon } from '../components/ui'
import { workflowMessage } from '../sprintWorkflows/http'
import { SelectField } from '../sprintWorkflows/ui'
import { bookingRows, comparedDoctors, departmentNames, departmentOf, maxCompared, nextSevenDays, type StatusKey } from './bookings'
import { appointmentStatuses, byDay, type AnalyticsService, type StaffActivity } from './model'
import './analytics.css'
import './bookingViews.css'

interface ViewProps { analytics: AnalyticsService; views: ReactNode; registerHeader?: RegisterHeaderRefresh }
const weekday = new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' })
const weekdayOf = (date: string) => weekday.format(new Date(date + 'T12:00:00Z'))
const sourceNote = 'Doctors with an active account. No patient details are read.'

// Her görünüm tek istek yapar: yanıt bütün hekimlerin sayılarını içerir, filtreler yeniden istek göndermez.
function useActivity(analytics: AnalyticsService, { from, to }: DateRange, label: string, registerHeader?: RegisterHeaderRefresh) {
  const load = useCallback((signal: AbortSignal) => analytics.staffActivity({ from, to }, signal), [analytics, from, to])
  const { state, refresh, refreshing } = useRefreshableResource(load, label, false)
  const loading = state.status === 'loading'
  useHeaderRefresh(registerHeader, refresh, loading, refreshing)
  const [kept, setKept] = useState<StaffActivity>()
  if (state.status === 'success' && kept !== state.data) setKept(state.data)
  // Eski günün sayıları yeni günün altında gösterilmez.
  const data = kept && kept.from === from && kept.to === to ? kept : undefined
  const notice = state.status === 'error' ? <div className="analytics-error">
    <Alert tone="error">{workflowMessage(state.error)}{data && ' The figures below may be out of date.'}</Alert>
    <Button variant="secondary" onClick={refresh}>Try again</Button>
  </div> : !data ? <p className="resource-loading" role="status">Loading {label.toLowerCase()}…</p> : null
  return { data, loading, notice }
}

function Heading({ title, data, text, views }: { title: string; data?: StaffActivity; text: string; views: ReactNode }) {
  return <div className="page-heading">
    <div><h1 id="page-title" tabIndex={-1}>{title}</h1>
      <p className="muted">{data ? 'Updated ' + formatTimestamp(data.generatedAt) : text}</p></div>
    <div className="page-actions">{views}</div>
  </div>
}

export function UpcomingBookings({ analytics, views, registerHeader }: ViewProps) {
  const range = nextSevenDays(hospitalToday())
  const { data, loading, notice } = useActivity(analytics, range, 'Upcoming bookings', registerHeader)
  const [department, setDepartment] = useState('')
  const [doctor, setDoctor] = useState('')
  const doctors = data?.doctors ?? []
  const choices = doctors.filter(item => !department || departmentOf(item) === department)
  const rows = useMemo(() => bookingRows(data?.doctors ?? [], { department, doctor }), [data, department, doctor])
  const dates = data?.dates ?? []
  const totals = byDay(rows.map(row => row.doctor), 'dailyAppointments', dates.length)
  const booked = totals.reduce((sum, count) => sum + count, 0)
  const busiest = totals.indexOf(Math.max(...totals))
  const peak = Math.max(1, ...rows.flatMap(row => row.days))
  return <section className="booking-page" aria-labelledby="page-title">
    <Heading title="Upcoming Bookings" data={data} text="Booked appointment slots of the next seven days." views={views} />
    {notice}
    {data && <div className="booking-view" aria-busy={loading}>
      <div className="filter-row">
        <SelectField label="Department" value={department} onChange={event => { setDepartment(event.target.value); setDoctor('') }}>
          <option value="">All departments</option>{departmentNames(doctors).map(name => <option key={name} value={name}>{name}</option>)}</SelectField>
        <SelectField label="Doctor" value={doctor} onChange={event => setDoctor(event.target.value)}>
          <option value="">All doctors</option>{choices.map(item => <option key={item.id} value={item.id}>{item.displayName}</option>)}</SelectField>
      </div>
      <div className="kpi-grid">
        <Kpi label="Booked Slots" value={formatNumber(booked)} detail={formatDay(data.from) + ' – ' + formatDay(data.to)} icon="calendarClock" />
        <Kpi label="Busiest Day" value={booked ? weekdayOf(dates[busiest]) + ', ' + formatShortDay(dates[busiest]) : '–'}
          detail={booked ? formatNumber(totals[busiest]) + ' booked' : 'No bookings'} icon="calendarShift" />
        <Kpi label="Doctors with Bookings" value={formatNumber(rows.filter(row => row.total).length)} detail={'of ' + formatNumber(rows.length) + ' shown'} icon="stethoscope" />
      </div>
      <ChartCard title="Booked Slots by Day" description="Cancelled appointments are not counted"
        table={{ head: ['Day', 'Booked slots'], rows: dates.map((date, index) => [weekdayOf(date) + ', ' + formatDay(date), totals[index]]) }}>
        {() => booked ? <ColumnChart label="Booked slots by day" categories={dates.map(date => weekdayOf(date) + ' ' + formatShortDay(date))} titles={dates.map(formatDay)}
          series={[{ key: 'booked', label: 'Booked slots', color: 'var(--series-1)', values: totals }]} /> : <ChartEmpty>No booked slots in these seven days.</ChartEmpty>}
      </ChartCard>
      <section className="table-card" aria-labelledby="booked-doctors">
        <div className="table-toolbar"><h2 id="booked-doctors">Booked Slots by Doctor</h2><span className="muted">{sourceNote}</span></div>
        {rows.length ? <div className="table-scroll" role="region" aria-labelledby="booked-doctors" tabIndex={0}><table className="data-table booking-table">
          <thead><tr><th scope="col">Doctor</th>{dates.map(date => <th key={date} scope="col" data-align="end">{weekdayOf(date)}<br /><small>{formatShortDay(date)}</small></th>)}<th scope="col" data-align="end">Total</th></tr></thead>
          <tbody>{rows.map(({ doctor: item, days, total }) => <tr key={item.id}>
            <th scope="row">{item.displayName}<small>{departmentOf(item)}</small></th>
            {days.map((count, index) => <td key={dates[index]} data-align="end" title={'Planned duty: ' + formatDuration(item.dailyMinutes[index])}>
              <span className="booking-cell" data-empty={!count || undefined} style={{ '--load': (count / peak * 45).toFixed(0) + '%' } as CSSProperties}>{formatNumber(count)}</span></td>)}
            <td data-align="end"><strong>{formatNumber(total)}</strong></td></tr>)}</tbody></table></div>
          : <p className="table-empty" role="status">No doctors match these filters.</p>}
      </section>
    </div>}
  </section>
}

export function DoctorComparison({ analytics, views, registerHeader }: ViewProps) {
  const today = hospitalToday()
  const [input, setInput] = useState(today)
  const [day, setDay] = useState(today)
  const { data, loading, notice } = useActivity(analytics, { from: day, to: day }, 'Doctor comparison', registerHeader)
  const [department, setDepartment] = useState('')
  const [status, setStatus] = useState<StatusKey | ''>('')
  const [selected, setSelected] = useState<string[]>([])
  // Gün değişirken filtre seçenekleri ve seçilen adlar kaybolmasın.
  const [known, setKnown] = useState<StaffActivity['doctors']>([])
  if (data && known !== data.doctors) setKnown(data.doctors)
  const full = selected.length >= maxCompared
  const choices = known.filter(item => !selected.includes(item.id) && (!department || departmentOf(item) === department))
  const compared = comparedDoctors(data?.doctors ?? [], selected)
  const statuses = appointmentStatuses.filter(item => !status || item.key === status)
  const missing = data ? selected.length - compared.length : 0
  return <section className="booking-page" aria-labelledby="page-title">
    <Heading title="Compare Doctors" data={data} text="Appointments of up to five doctors on one day." views={views} />
    <div className="filter-row">
      <DateField label="Day" value={input} today={today} required error={input && !isDateOnly(input) ? 'Enter a valid date.' : undefined}
        onValueChange={next => { setInput(next); if (isDateOnly(next) && next >= '1900-01-01' && next <= '2200-12-31') setDay(next) }} />
      <SelectField label="Department" value={department} onChange={event => setDepartment(event.target.value)}>
        <option value="">All departments</option>{departmentNames(known).map(name => <option key={name} value={name}>{name}</option>)}</SelectField>
      <SelectField label={full ? 'Doctor (maximum of five reached)' : 'Add doctor'} value="" disabled={full || !choices.length}
        onChange={event => { const id = event.target.value; if (id) setSelected(previous => previous.length < maxCompared && !previous.includes(id) ? [...previous, id] : previous) }}>
        <option value="">Select a doctor</option>{choices.map(item => <option key={item.id} value={item.id}>{item.displayName} · {departmentOf(item)}</option>)}</SelectField>
      <SelectField label="Appointment status" value={status} onChange={event => setStatus(event.target.value as StatusKey | '')}>
        <option value="">All statuses</option>{appointmentStatuses.map(item => <option key={item.key} value={item.key}>{item.label}</option>)}</SelectField>
    </div>
    {selected.length > 0 && <ul className="compared-doctors" aria-label="Compared doctors">{selected.map(id => {
      const name = known.find(item => item.id === id)?.displayName ?? 'Doctor unavailable'
      return <li key={id}><button type="button" aria-label={'Remove ' + name} onClick={() => setSelected(previous => previous.filter(item => item !== id))}>{name} <Icon name="close" /></button></li>
    })}<li><Button variant="tertiary" className="button--compact" onClick={() => setSelected([])}>Clear all</Button></li></ul>}
    {notice}
    {data && <div className="booking-view" aria-busy={loading}>
      {missing > 0 && <Alert tone="warning">{missing === 1 ? 'One selected doctor is' : missing + ' selected doctors are'} no longer in the directory and cannot be compared.</Alert>}
      {!compared.length ? <p className="table-empty booking-prompt" role="status">Select up to five doctors to compare their appointments on {formatDay(day)}.</p> : <>
        <ChartCard title="Appointments by Doctor" description={formatDay(day) + (status ? ' · ' + statuses[0].label : '')} legend={statuses.map(item => ({ ...item }))}
          table={{ head: ['Doctor', ...statuses.map(item => item.label)], rows: compared.map(item => [item.displayName, ...statuses.map(({ key }) => item.appointments[key])]) }}>
          {({ expanded, hidden }) => compared.some(item => statuses.some(({ key }) => item.appointments[key])) ? <BarList label="Appointments by doctor" expanded={expanded}
            rows={compared.map(item => ({ key: item.id, label: item.displayName, detail: departmentOf(item),
              parts: statuses.filter(({ key }) => !hidden.has(key)).map(part => ({ ...part, value: item.appointments[part.key] })) }))} />
            : <ChartEmpty>No matching appointments on this day.</ChartEmpty>}
        </ChartCard>
        <section className="table-card" aria-labelledby="compared-details">
          <div className="table-toolbar"><h2 id="compared-details">Details</h2><span className="muted">{sourceNote}</span></div>
          <div className="table-scroll" role="region" aria-labelledby="compared-details" tabIndex={0}><table className="data-table booking-table">
            <thead><tr><th scope="col">Doctor</th>{statuses.map(item => <th key={item.key} scope="col" data-align="end">{item.label}</th>)}
              {!status && <th scope="col" data-align="end">Total</th>}<th scope="col" data-align="end">Planned duty</th><th scope="col" data-align="end">Shifts</th></tr></thead>
            <tbody>{compared.map(item => <tr key={item.id}><th scope="row">{item.displayName}<small>{departmentOf(item)}</small></th>
              {statuses.map(({ key }) => <td key={key} data-align="end">{formatNumber(item.appointments[key])}</td>)}
              {!status && <td data-align="end"><strong>{formatNumber(item.appointments.total)}</strong></td>}
              <td data-align="end">{item.scheduledMinutes ? formatDuration(item.scheduledMinutes) : 'Off duty'}</td><td data-align="end">{item.shiftCount}</td></tr>)}</tbody></table></div>
        </section></>}
    </div>}
  </section>
}
