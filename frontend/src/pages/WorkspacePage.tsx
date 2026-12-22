import type { CSSProperties, ReactNode } from 'react'
import type { AnalyticsService, Dashboard } from '../analytics/model'
import { useRangeResource } from '../analytics/useRangeResource'
import { hasPermission, type GrantedCodes } from '../auth/permissions'
import { appointmentsPath, bedCapacityPath, doctorsPath, laboratoryPath, physicianSchedulePath, wardOccupancyPath } from '../auth/routing'
import type { Role } from '../auth/types'
import { Kpi } from '../components/charts/ChartCard'
import { formatNumber, formatRate, Sparkline } from '../components/charts/Charts'
import { HeadingText } from '../components/PageHeading'
import type { RegisterHeaderRefresh } from '../components/refresh'
import { formatTimestamp } from '../components/time'
import { Card } from '../components/ui'
import { countOf, overviewCards } from './HospitalOverviewCards'

// Tek ekranlık gösterge paneli. Bütün kartlar tek istekten beslenir.
export function WorkspacePage({ role, granted, analytics, registerHeader }: {
  role: Role; granted?: GrantedCodes; analytics?: AnalyticsService; registerHeader?: RegisterHeaderRefresh
}) {
  const { data, loading, control, notice } = useRangeResource(analytics?.dashboard, 'Hospital overview', registerHeader)
  const empty = data && !data.patients && !data.appointments && !data.admissions && !data.beds && !data.staff && !data.laboratory
  return <section className="screen-page" aria-labelledby="page-title">
    <div className="page-heading">
      <HeadingText icon="home" title="Hospital Overview"
        description={data ? 'Updated ' + formatTimestamp(data.generatedAt) : 'Key figures across patient care, beds, staff and laboratory.'} />
      {analytics && !empty && <div className="page-actions">{control}</div>}
    </div>
    {notice}
    {empty && <Card className="workspace-empty">
      <div><h2>No Figures for Your Role</h2><p className="muted">Use the menu to open the pages assigned to you.</p></div>
    </Card>}
    {data && !empty && <Overview data={data} role={role} granted={granted} busy={loading} filters={control} />}
  </section>
}

function Overview({ data, role, granted, busy, filters }: { data: Dashboard; role: Role; granted?: GrantedCodes; busy: boolean; filters: ReactNode }) {
  const { patients, appointments, admissions, beds, staff, laboratory } = data
  const link = (permission: Parameters<typeof hasPermission>[1], path: string) => hasPermission(role, permission, granted) ? path : undefined
  const own = appointments?.scope === 'OWN'
  const cards = overviewCards(data, filters)
  const columns = cards.length > 6 ? 4 : cards.length > 4 ? 3 : Math.min(2, cards.length)
  const rest = cards.length % columns
  return <>
    <div className="kpi-grid" aria-busy={busy}>
      {patients && <Kpi label="Total Patients" value={formatNumber(patients.total)} detail={formatNumber(patients.registered) + ' registered in the period'} icon="users" />}
      {appointments && <Kpi label={own ? 'My Appointments Today' : 'Today’s Appointments'} value={formatNumber(appointments.today.total)}
        detail={formatNumber(appointments.today.completed) + ' completed, ' + formatNumber(appointments.today.scheduled) + ' waiting'}
        href={own ? link('viewOwnSchedule', physicianSchedulePath) : link('manageAppointments', appointmentsPath)}
        aside={<Sparkline values={appointments.daily.map(day => day.total)} label="Appointments per day in the period" />} />}
      {staff && <Kpi label="Active Doctors" value={formatNumber(staff.activeDoctors)} detail={formatNumber(staff.onDuty) + ' on duty now'} icon="stethoscope"
        href={link('viewDoctors', doctorsPath)} />}
      {admissions && <Kpi label="Current Inpatients" value={formatNumber(admissions.current)} href={link('viewWardDemo', wardOccupancyPath)}
        detail={formatNumber(admissions.admitted) + ' admitted in the period'} icon="bedGrid" />}
      {beds && <Kpi label="Bed Occupancy" value={formatRate(beds.occupancyRate)} href={link('viewBedCapacity', bedCapacityPath)}
        detail={countOf(beds.available, 'bed') + ' available of ' + formatNumber(beds.total)} icon="bed" />}
      {laboratory && !staff && <Kpi label="Pending Tests" value={formatNumber(laboratory.pending)} detail={formatNumber(laboratory.completed) + ' completed in the period'}
        icon="testTube" href={link('enterLabResults', laboratoryPath)} />}
    </div>
    <div className="chart-grid-layout" aria-busy={busy} style={{ '--columns': columns, '--last-span': rest ? columns - rest + 1 : 1 } as CSSProperties}>{cards}</div>
  </>
}
