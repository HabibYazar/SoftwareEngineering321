import { useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { appointmentStatuses, availabilityColors, availabilityKeys, availabilityLabels, byDay, combinedCoverage, filterDoctors, groupDoctors, noDepartment,
  noDoctorFilters, noSpecialty, shiftFilterLabels, twoHourBlocks, weekdays, type AnalyticsService, type Availability, type DoctorActivity, type DoctorFilters,
  type ShiftFilter, type StaffActivity } from '../analytics/model'
import { useRangeResource } from '../analytics/useRangeResource'
import { doctorsPath } from '../auth/routing'
import { ChartCard } from '../components/charts/ChartCard'
import { BarList, ChartEmpty, ColumnChart, DonutChart, formatNumber, Heatmap, LineChart, RampLegend } from '../components/charts/Charts'
import { Dialog } from '../components/Dialog'
import type { RegisterHeaderRefresh } from '../components/refresh'
import { formatDateTime, formatDay, formatDuration, formatShortDay, formatTime, hospitalToday } from '../components/time'
import { Button, Icon } from '../components/ui'
import { SelectField, WorkflowPage } from '../sprintWorkflows/ui'
import './findDoctor.css'

export function FindDoctorPage({ analytics, registerHeader }: { analytics: AnalyticsService; registerHeader?: RegisterHeaderRefresh }) {
  const { data, loading, control, notice } = useRangeResource(analytics.staffActivity, 'Doctors', registerHeader)
  return <WorkflowPage path={doctorsPath} demo={false} screen actions={control}>
    {notice}
    {data && <DoctorBoard data={data} busy={loading} control={control} />}
  </WorkflowPage>
}

export function AvailabilityLabel({ value }: { value: Availability }) {
  return <span className="state-label" style={{ '--swatch': availabilityColors[value] } as CSSProperties}>{availabilityLabels[value]}</span>
}

const sorted = (values: string[]) => [...new Set(values)].sort((a, b) => a.localeCompare(b, 'tr'))

export function useDoctorFilters(doctors: DoctorActivity[]) {
  const [filters, setFilters] = useState<DoctorFilters>(noDoctorFilters)
  const rows = useMemo(() => filterDoctors(doctors, filters), [doctors, filters])
  const departments = useMemo(() => sorted(doctors.map(doctor => doctor.department ?? noDepartment)), [doctors])
  const specialties = useMemo(() => sorted(doctors.map(doctor => doctor.specialty ?? noSpecialty)), [doctors])
  const set = (values: Partial<DoctorFilters>) => setFilters(previous => ({ ...previous, ...values }))
  const active = Object.values(filters).some(value => value.trim())
  const selects = <>
    <SelectField label="Department" value={filters.department} onChange={event => set({ department: event.target.value })}>
      <option value="">All departments</option>{departments.map(name => <option key={name}>{name}</option>)}</SelectField>
    <SelectField label="Specialty" value={filters.specialty} onChange={event => set({ specialty: event.target.value })}>
      <option value="">All specialties</option>{specialties.map(name => <option key={name}>{name}</option>)}</SelectField>
    <SelectField label="Availability" value={filters.availability} onChange={event => set({ availability: event.target.value as Availability | '' })}>
      <option value="">Any availability</option>{availabilityKeys.map(key => <option key={key} value={key}>{availabilityLabels[key]}</option>)}</SelectField>
    <SelectField label="Shift" value={filters.shift} onChange={event => set({ shift: event.target.value as ShiftFilter })}>
      <option value="">Any shift status</option>{Object.entries(shiftFilterLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</SelectField>
  </>
  const search = <div className="field"><label htmlFor="doctor-search">Doctor name</label><span className="search-field"><Icon name="search" />
    <input id="doctor-search" className="text-field" type="search" placeholder="Search by name" value={filters.text} onChange={event => set({ text: event.target.value })} /></span></div>
  const clear = active && <Button variant="tertiary" onClick={() => setFilters(noDoctorFilters)}>Clear filters</Button>
  return { rows, active, selects, bar: <div className="filter-row" role="search" aria-label="Filter doctors">{search}{selects}{clear}</div> }
}

const order: Availability[] = ['AVAILABLE', 'BUSY', 'ON_CALL', 'OFF_DUTY']

function DoctorBoard({ data, busy, control }: { data: StaffActivity; busy: boolean; control: ReactNode }) {
  const { rows, selects, bar } = useDoctorFilters(data.doctors)
  const [selectedId, setSelectedId] = useState('')
  const selected = data.doctors.find(doctor => doctor.id === selectedId)
  const listed = useMemo(() => [...rows].sort((a, b) => order.indexOf(a.availability) - order.indexOf(b.availability)
    || a.displayName.localeCompare(b.displayName, 'tr')), [rows])
  return <>
    {bar}
    <div className="doctor-board">
      <section className="table-card doctor-list" aria-labelledby="doctor-list" aria-busy={busy}>
        <div className="table-toolbar"><h2 id="doctor-list">Doctors</h2><span className="muted" role="status">{rows.length} of {data.doctors.length}</span></div>
        {listed.length ? <ul>{listed.map(doctor => <li key={doctor.id}>
          <button type="button" aria-haspopup="dialog" onClick={() => setSelectedId(doctor.id)}>
            <strong>{doctor.displayName}</strong><AvailabilityLabel value={doctor.availability} />
            <span className="muted">{[doctor.specialty, doctor.department].filter((value, index, all) => value && all.indexOf(value) === index).join(' · ') || noDepartment}</span>
          </button></li>)}</ul> : <p className="table-empty">No doctors match these filters.</p>}
      </section>
      <DoctorCharts doctors={rows} data={data} busy={busy} filters={<>{selects}{control}</>} />
    </div>
    {selected && <DoctorDialog doctor={selected} data={data} onClose={() => setSelectedId('')} />}
  </>
}

const availabilityParts = availabilityKeys.map(key => ({ key, label: availabilityLabels[key], color: availabilityColors[key] }))
const empty = <ChartEmpty>No doctors match these filters.</ChartEmpty>

function DoctorCharts({ doctors, data, busy, filters }: { doctors: DoctorActivity[]; data: StaffActivity; busy: boolean; filters: ReactNode }) {
  const { dates } = data
  const specialties = groupDoctors(doctors, doctor => doctor.specialty ?? noSpecialty)
  const departments = groupDoctors(doctors, doctor => doctor.department ?? noDepartment)
  const count = (members: DoctorActivity[], key: Availability) => members.filter(doctor => doctor.availability === key).length
  const booked = (doctor: DoctorActivity) => doctor.appointments.total - doctor.appointments.cancelled
  const workload = doctors.filter(doctor => booked(doctor) > 0).sort((a, b) => booked(b) - booked(a))
  const hours = byDay(doctors, 'dailyMinutes', dates.length).map(minutes => Math.round(minutes / 6) / 10)
  const appointments = byDay(doctors, 'dailyAppointments', dates.length)
  const coverage = combinedCoverage(doctors)
  const byDate = { categories: dates.map(formatShortDay), titles: dates.map(formatDay) }
  return <div className="chart-grid-layout" aria-busy={busy} style={{ '--columns': 4 } as CSSProperties}>
    <ChartCard title="Doctors by Specialty" description="Number of doctors" filters={filters}
      table={{ head: ['Specialty', 'Doctors'], rows: specialties.map(group => [group.label, group.members.length]) }}>
      {({ expanded }) => doctors.length ? <BarList label="Doctors by specialty" expanded={expanded} rows={specialties.map(({ label, members }) => ({ key: label, label,
        parts: [{ key: 'doctors', label: 'Doctors', color: 'var(--series-1)', value: members.length }] }))} /> : empty}
    </ChartCard>
    <ChartCard title="Doctor Availability" description="Right now" filters={filters}
      table={{ head: ['Availability', 'Doctors'], rows: availabilityParts.map(part => [part.label, count(doctors, part.key)]) }}>
      {({ hidden, toggle }) => doctors.length ? <DonutChart label="Doctors by availability" unit="Doctors" hidden={hidden} onToggle={toggle}
        slices={availabilityParts.map(part => ({ ...part, value: count(doctors, part.key) }))} /> : empty}
    </ChartCard>
    <ChartCard title="Department Coverage" description="Availability by department, right now" legend={availabilityParts} filters={filters}
      table={{ head: ['Department', ...availabilityParts.map(part => part.label), 'Total'],
        rows: departments.map(({ label, members }) => [label, ...availabilityParts.map(part => count(members, part.key)), members.length]) }}>
      {({ expanded, hidden }) => doctors.length ? <BarList label="Availability by department" expanded={expanded} rows={departments.map(({ label, members }) => ({ key: label, label,
        parts: availabilityParts.filter(part => !hidden.has(part.key)).map(part => ({ ...part, value: count(members, part.key) })) }))} /> : empty}
    </ChartCard>
    <ChartCard title="Appointment Workload" description="Appointments per doctor, without cancelled" filters={filters}
      table={{ head: ['Doctor', ...appointmentStatuses.map(status => status.label)], rows: [...doctors].sort((a, b) => booked(b) - booked(a))
        .map(doctor => [doctor.displayName, ...appointmentStatuses.map(status => doctor.appointments[status.key])]) }}>
      {({ expanded }) => workload.length ? <BarList label="Appointments per doctor" expanded={expanded} rows={workload.map(doctor => ({ key: doctor.id, label: doctor.displayName,
        detail: doctor.department ?? noDepartment, parts: [{ key: 'booked', label: 'Appointments', color: 'var(--series-1)', value: booked(doctor) }] }))} />
        : <ChartEmpty>No appointments in this period.</ChartEmpty>}
    </ChartCard>
    <ChartCard title="Appointment Trend" description="Appointments by day, without cancelled" filters={filters}
      table={{ head: ['Date', 'Appointments'], rows: dates.map((date, index) => [formatDay(date), appointments[index]]) }}>
      {() => appointments.some(Boolean) ? <LineChart area label="Appointments by day" {...byDate}
        series={[{ key: 'appointments', label: 'Appointments', color: 'var(--series-1)', values: appointments }]} /> : <ChartEmpty>No appointments in this period.</ChartEmpty>}
    </ChartCard>
    <ChartCard title="Planned Working Hours" description="Scheduled shift hours by day" filters={filters}
      table={{ head: ['Date', 'Hours'], rows: dates.map((date, index) => [formatDay(date), hours[index]]) }}>
      {() => hours.some(Boolean) ? <ColumnChart label="Planned shift hours by day" {...byDate} format={value => formatNumber(value) + ' h'}
        series={[{ key: 'hours', label: 'Planned hours', color: 'var(--series-3)', values: hours }]} /> : <ChartEmpty>No shifts are planned in this period.</ChartEmpty>}
    </ChartCard>
    <ChartCard title="Shift Distribution" description="Average doctors on duty by weekday and hour" className="chart-wide" filters={filters}
      table={{ head: ['Day', ...twoHourBlocks], rows: weekdays.map((day, index) => [day, ...coverage.slice(index * 12, index * 12 + 12).map(formatNumber)]) }}
      footer={<RampLegend low="None" high={formatNumber(Math.max(0, ...coverage)) + ' doctors'} />}>
      {() => coverage.some(Boolean) ? <Heatmap label="Average doctors on duty by weekday and hour" rows={weekdays} columns={twoHourBlocks} values={coverage}
        describe={() => 'Average on duty'} /> : <ChartEmpty>No shifts are planned in this period.</ChartEmpty>}
    </ChartCard>
  </div>
}

function DoctorDialog({ doctor, data, onClose }: { doctor: DoctorActivity; data: StaffActivity; onClose: () => void }) {
  const today = hospitalToday()
  const until = doctor.dutyUntil && (hospitalToday(doctor.dutyUntil) === today ? formatTime(doctor.dutyUntil) : formatDateTime(doctor.dutyUntil))
  const { appointments } = doctor
  return <Dialog className="app-drawer" title={doctor.displayName} description={doctor.specialty ?? undefined} onClose={onClose}>
    <dl className="detail-list">
      <dt>Availability</dt><dd><AvailabilityLabel value={doctor.availability} /></dd>
      <dt>Department</dt><dd>{doctor.department ?? noDepartment}</dd>
      <dt>Specialty</dt><dd>{doctor.specialty ?? noSpecialty}</dd>
      <dt>On duty until</dt><dd>{until ?? 'Not on duty'}</dd>
      <dt>Next shift</dt><dd>{doctor.nextDutyAt ? formatDateTime(doctor.nextDutyAt) : 'No shift planned'}</dd>
    </dl>
    <h3>{formatDay(data.from)} – {formatDay(data.to)}</h3>
    <dl className="detail-list">
      <dt>Planned hours</dt><dd>{formatDuration(doctor.scheduledMinutes)}</dd>
      <dt>Shifts</dt><dd>{doctor.shiftCount} ({doctor.nightShiftCount} night, {doctor.onCallShiftCount} on call)</dd>
      <dt>Appointments</dt><dd>{appointments.total - appointments.cancelled} booked, {appointments.completed} completed, {appointments.cancelled} cancelled</dd>
    </dl>
    <h3>Appointments by Day</h3>
    <div className="drawer-chart">{doctor.dailyAppointments.some(Boolean) ? <ColumnChart label={'Appointments of ' + doctor.displayName + ' by day'} categories={data.dates.map(formatShortDay)}
      titles={data.dates.map(formatDay)} series={[{ key: 'appointments', label: 'Appointments', color: 'var(--series-1)', values: doctor.dailyAppointments }]} />
      : <ChartEmpty>No appointments in this period.</ChartEmpty>}</div>
  </Dialog>
}
