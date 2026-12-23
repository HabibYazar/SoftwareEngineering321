import { t } from '../i18n/language'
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
  const { data, loading, control, notice } = useRangeResource(analytics.staffActivity, t('Doctors'), registerHeader)
  return <WorkflowPage path={doctorsPath} demo={false} screen actions={control}>
    {notice}
    {data && <DoctorBoard data={data} busy={loading} control={control} />}
  </WorkflowPage>
}

export function AvailabilityLabel({ value }: { value: Availability }) {
  return <span className="state-label" style={{ '--swatch': availabilityColors[value] } as CSSProperties}>{t(availabilityLabels[value])}</span>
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
    <SelectField label={t('Department')} value={filters.department} onChange={event => set({ department: event.target.value })}>
      <option value="">{t('All departments')}</option>{departments.map(name => <option key={name} value={name}>{name === noDepartment ? t(name) : name}</option>)}</SelectField>
    <SelectField label={t('Specialty')} value={filters.specialty} onChange={event => set({ specialty: event.target.value })}>
      <option value="">{t('All specialties')}</option>{specialties.map(name => <option key={name} value={name}>{name === noSpecialty ? t(name) : name}</option>)}</SelectField>
    <SelectField label={t('Availability')} value={filters.availability} onChange={event => set({ availability: event.target.value as Availability | '' })}>
      <option value="">{t('Any availability')}</option>{availabilityKeys.map(key => <option key={key} value={key}>{t(availabilityLabels[key])}</option>)}</SelectField>
    <SelectField label={t('Shift')} value={filters.shift} onChange={event => set({ shift: event.target.value as ShiftFilter })}>
      <option value="">{t('Any shift status')}</option>{Object.entries(shiftFilterLabels).map(([key, label]) => <option key={key} value={key}>{t(label)}</option>)}</SelectField>
  </>
  const search = <div className="field"><label htmlFor="doctor-search">{t('Doctor name')}</label><span className="search-field"><Icon name="search" />
    <input id="doctor-search" className="text-field" type="search" placeholder={t('Search by name')} value={filters.text} onChange={event => set({ text: event.target.value })} /></span></div>
  const clear = active && <Button variant="tertiary" onClick={() => setFilters(noDoctorFilters)}>{t('Clear filters')}</Button>
  return { rows, active, selects, bar: <div className="filter-row" role="search" aria-label={t('Filter doctors')}>{search}{selects}{clear}</div> }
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
        <div className="table-toolbar"><h2 id="doctor-list">{t('Doctors')}</h2><span className="muted" role="status">{t('{0} of {1}', rows.length, data.doctors.length)}</span></div>
        {listed.length ? <ul>{listed.map(doctor => <li key={doctor.id}>
          <button type="button" aria-haspopup="dialog" onClick={() => setSelectedId(doctor.id)}>
            <strong>{doctor.displayName}</strong><AvailabilityLabel value={doctor.availability} />
            <span className="muted">{[doctor.specialty, doctor.department].filter((value, index, all) => value && all.indexOf(value) === index).join(' · ') || t(noDepartment)}</span>
          </button></li>)}</ul> : <p className="table-empty">{t('No doctors match these filters.')}</p>}
      </section>
      <DoctorCharts doctors={rows} data={data} busy={busy} filters={<>{selects}{control}</>} />
    </div>
    {selected && <DoctorDialog doctor={selected} data={data} onClose={() => setSelectedId('')} />}
  </>
}

const availabilityParts = availabilityKeys.map(key => ({ key, label: availabilityLabels[key], color: availabilityColors[key] }))
function DoctorCharts({ doctors, data, busy, filters }: { doctors: DoctorActivity[]; data: StaffActivity; busy: boolean; filters: ReactNode }) {
  const { dates } = data
  const empty = <ChartEmpty>{t('No doctors match these filters.')}</ChartEmpty>
  const specialties = groupDoctors(doctors, doctor => doctor.specialty ?? t(noSpecialty))
  const departments = groupDoctors(doctors, doctor => doctor.department ?? t(noDepartment))
  const count = (members: DoctorActivity[], key: Availability) => members.filter(doctor => doctor.availability === key).length
  const booked = (doctor: DoctorActivity) => doctor.appointments.total - doctor.appointments.cancelled
  const workload = doctors.filter(doctor => booked(doctor) > 0).sort((a, b) => booked(b) - booked(a))
  const hours = byDay(doctors, 'dailyMinutes', dates.length).map(minutes => Math.round(minutes / 6) / 10)
  const appointments = byDay(doctors, 'dailyAppointments', dates.length)
  const coverage = combinedCoverage(doctors)
  const byDate = { categories: dates.map(formatShortDay), titles: dates.map(formatDay) }
  return <div className="chart-grid-layout" aria-busy={busy} style={{ '--columns': 4 } as CSSProperties}>
    <ChartCard title={t('Doctors by Specialty')} description={t('Number of doctors')} filters={filters}
      table={{ head: [t('Specialty'), t('Doctors')], rows: specialties.map(group => [group.label, group.members.length]) }}>
      {({ expanded }) => doctors.length ? <BarList label={t('Doctors by specialty')} expanded={expanded} rows={specialties.map(({ label, members }) => ({ key: label, label,
        parts: [{ key: 'doctors', label: t('Doctors'), color: 'var(--series-1)', value: members.length }] }))} /> : empty}
    </ChartCard>
    <ChartCard title={t('Doctor Availability')} description={t('Right now')} filters={filters}
      table={{ head: [t('Availability'), t('Doctors')], rows: availabilityParts.map(part => [t(part.label), count(doctors, part.key)]) }}>
      {({ hidden, toggle }) => doctors.length ? <DonutChart label={t('Doctors by availability')} unit={t('Doctors')} hidden={hidden} onToggle={toggle}
        slices={availabilityParts.map(part => ({ ...part, value: count(doctors, part.key) }))} /> : empty}
    </ChartCard>
    <ChartCard title={t('Department Coverage')} description={t('Availability by department, right now')} legend={availabilityParts} filters={filters}
      table={{ head: [t('Department'), ...availabilityParts.map(part => part.label), t('Total')],
        rows: departments.map(({ label, members }) => [label, ...availabilityParts.map(part => count(members, part.key)), members.length]) }}>
      {({ expanded, hidden }) => doctors.length ? <BarList label={t('Availability by department')} expanded={expanded} rows={departments.map(({ label, members }) => ({ key: label, label,
        parts: availabilityParts.filter(part => !hidden.has(part.key)).map(part => ({ ...part, value: count(members, part.key) })) }))} /> : empty}
    </ChartCard>
    <ChartCard title={t('Appointment Workload')} description={t('Appointments per doctor, without cancelled')} filters={filters}
      table={{ head: [t('Doctor'), ...appointmentStatuses.map(status => t(status.label))], rows: [...doctors].sort((a, b) => booked(b) - booked(a))
        .map(doctor => [doctor.displayName, ...appointmentStatuses.map(status => doctor.appointments[status.key])]) }}>
      {({ expanded }) => workload.length ? <BarList label={t('Appointments per doctor')} expanded={expanded} rows={workload.map(doctor => ({ key: doctor.id, label: doctor.displayName,
        detail: doctor.department ?? t(noDepartment), parts: [{ key: 'booked', label: t('Appointments'), color: 'var(--series-1)', value: booked(doctor) }] }))} />
        : <ChartEmpty>{t('No appointments in this period.')}</ChartEmpty>}
    </ChartCard>
    <ChartCard title={t('Appointment Trend')} description={t('Appointments by day, without cancelled')} filters={filters}
      table={{ head: [t('Date'), t('Appointments')], rows: dates.map((date, index) => [formatDay(date), appointments[index]]) }}>
      {() => appointments.some(Boolean) ? <LineChart area label={t('Appointments by day')} {...byDate}
        series={[{ key: 'appointments', label: t('Appointments'), color: 'var(--series-1)', values: appointments }]} /> : <ChartEmpty>{t('No appointments in this period.')}</ChartEmpty>}
    </ChartCard>
    <ChartCard title={t('Planned Working Hours')} description={t('Scheduled shift hours by day')} filters={filters}
      table={{ head: [t('Date'), t('Hours')], rows: dates.map((date, index) => [formatDay(date), hours[index]]) }}>
      {() => hours.some(Boolean) ? <ColumnChart label={t('Planned shift hours by day')} {...byDate} format={value => t('{0} h', formatNumber(value))}
        series={[{ key: 'hours', label: t('Planned hours'), color: 'var(--series-3)', values: hours }]} /> : <ChartEmpty>{t('No shifts are planned in this period.')}</ChartEmpty>}
    </ChartCard>
    <ChartCard title={t('Shift Distribution')} description={t('Average doctors on duty by weekday and hour')} className="chart-wide" filters={filters}
      table={{ head: [t('Day|calendar'), ...twoHourBlocks], rows: weekdays.map((day, index) => [t(day), ...coverage.slice(index * 12, index * 12 + 12).map(formatNumber)]) }}
      footer={<RampLegend low={t('None')} high={t('{0} doctors', formatNumber(Math.max(0, ...coverage)))} />}>
      {() => coverage.some(Boolean) ? <Heatmap label={t('Average doctors on duty by weekday and hour')} rows={weekdays.map(day => t(day))} columns={twoHourBlocks} values={coverage}
        describe={() => t('Average on duty')} /> : <ChartEmpty>{t('No shifts are planned in this period.')}</ChartEmpty>}
    </ChartCard>
  </div>
}

function DoctorDialog({ doctor, data, onClose }: { doctor: DoctorActivity; data: StaffActivity; onClose: () => void }) {
  const today = hospitalToday()
  const until = doctor.dutyUntil && (hospitalToday(doctor.dutyUntil) === today ? formatTime(doctor.dutyUntil) : formatDateTime(doctor.dutyUntil))
  const { appointments } = doctor
  return <Dialog className="app-drawer" title={doctor.displayName} description={doctor.specialty ?? undefined} onClose={onClose}>
    <dl className="detail-list">
      <dt>{t('Availability')}</dt><dd><AvailabilityLabel value={doctor.availability} /></dd>
      <dt>{t('Department')}</dt><dd>{doctor.department ?? t(noDepartment)}</dd>
      <dt>{t('Specialty')}</dt><dd>{doctor.specialty ?? t(noSpecialty)}</dd>
      <dt>{t('On duty until')}</dt><dd>{until ?? t('Not on duty')}</dd>
      <dt>{t('Next shift')}</dt><dd>{doctor.nextDutyAt ? formatDateTime(doctor.nextDutyAt) : t('No shift planned')}</dd>
    </dl>
    <h3>{formatDay(data.from)} – {formatDay(data.to)}</h3>
    <dl className="detail-list">
      <dt>{t('Planned hours')}</dt><dd>{formatDuration(doctor.scheduledMinutes)}</dd>
      <dt>{t('Shifts')}</dt><dd>{t('{0} ({1} night, {2} on call)', doctor.shiftCount, doctor.nightShiftCount, doctor.onCallShiftCount)}</dd>
      <dt>{t('Appointments')}</dt><dd>{t('{0} booked, {1} completed, {2} cancelled', appointments.total - appointments.cancelled, appointments.completed, appointments.cancelled)}</dd>
    </dl>
    <h3>{t('Appointments by Day')}</h3>
    <div className="drawer-chart">{doctor.dailyAppointments.some(Boolean) ? <ColumnChart label={t('Appointments of {0} by day', doctor.displayName)} categories={data.dates.map(formatShortDay)}
      titles={data.dates.map(formatDay)} series={[{ key: 'appointments', label: t('Appointments'), color: 'var(--series-1)', values: doctor.dailyAppointments }]} />
      : <ChartEmpty>{t('No appointments in this period.')}</ChartEmpty>}</div>
  </Dialog>
}
