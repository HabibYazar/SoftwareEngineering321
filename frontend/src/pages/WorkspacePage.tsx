import { t } from '../i18n/language'
import { useState, type CSSProperties, type ReactNode } from 'react'
import { DoctorComparison, UpcomingBookings } from '../analytics/BookingViews'
import { canSeeBookings } from '../analytics/bookings'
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

interface WorkspaceProps { role: Role; granted?: GrantedCodes; analytics?: AnalyticsService; registerHeader?: RegisterHeaderRefresh }
type WorkspaceView = 'overview' | 'bookings' | 'compare'
const viewLabels: Record<WorkspaceView, string> = { overview: 'Overview', bookings: 'Upcoming Bookings', compare: 'Compare Doctors' }

// Randevu görünümleri hekim dizini izniyle açılır (GET /staff/activity); izin yoksa sekmeler hiç görünmez.
export function WorkspacePage(props: WorkspaceProps) {
  const { role, granted, analytics, registerHeader } = props
  const [view, setView] = useState<WorkspaceView>('overview')
  if (!analytics || !canSeeBookings(role, granted)) return <OverviewPage {...props} />
  const views = <div className="segmented" role="group" aria-label={t('Dashboard view')}>{(Object.keys(viewLabels) as WorkspaceView[]).map(key =>
    <button key={key} type="button" aria-pressed={view === key} onClick={() => setView(key)}>{t(viewLabels[key])}</button>)}</div>
  return view === 'bookings' ? <UpcomingBookings analytics={analytics} views={views} registerHeader={registerHeader} />
    : view === 'compare' ? <DoctorComparison analytics={analytics} views={views} registerHeader={registerHeader} />
      : <OverviewPage {...props} views={views} />
}

// Tek ekranlık gösterge paneli. Bütün kartlar tek istekten beslenir.
function OverviewPage({ role, granted, analytics, views, registerHeader }: WorkspaceProps & { views?: ReactNode }) {
  const { data, loading, control, notice } = useRangeResource(analytics?.dashboard, t('Hospital overview'), registerHeader)
  const empty = data && !data.patients && !data.appointments && !data.admissions && !data.beds && !data.staff && !data.laboratory
  return <section className="screen-page" aria-labelledby="page-title">
    <div className="page-heading">
      <HeadingText icon="home" title={t('Hospital Overview')}
        description={data ? t('Updated {0}', formatTimestamp(data.generatedAt)) : t('Key figures across patient care, beds, staff and laboratory.')} />
      {(views || analytics && !empty) && <div className="page-actions">{views}{analytics && !empty && control}</div>}
    </div>
    {notice}
    {empty && <Card className="workspace-empty">
      <div><h2>{t('No Figures for Your Role')}</h2><p className="muted">{t('Use the menu to open the pages assigned to you.')}</p></div>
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
      {patients && <Kpi label={t('Total Patients')} value={formatNumber(patients.total)} detail={t('{0} registered in the period', formatNumber(patients.registered))} icon="users" />}
      {appointments && <Kpi label={own ? t('My Appointments Today') : t('Today’s Appointments')} value={formatNumber(appointments.today.total - appointments.today.cancelled)}
        detail={t('{0} completed, {1} scheduled', formatNumber(appointments.today.completed), formatNumber(appointments.today.scheduled))}
        href={own ? link('viewOwnSchedule', physicianSchedulePath) : link('manageAppointments', appointmentsPath)}
        aside={<Sparkline values={appointments.daily.map(day => day.total - day.cancelled)} label={t('Appointments per day in the period')} />} />}
      {staff && <Kpi label={t('Active Doctors')} value={formatNumber(staff.activeDoctors)} detail={t('{0} on duty now', formatNumber(staff.onDuty))} icon="stethoscope"
        href={link('viewDoctors', doctorsPath)} />}
      {admissions && <Kpi label={t('Current Inpatients')} value={formatNumber(admissions.current)} href={link('viewWardDemo', wardOccupancyPath)}
        detail={t('{0} admitted in the period', formatNumber(admissions.admitted))} icon="bedGrid" />}
      {beds && <Kpi label={t('Bed Occupancy')} value={formatRate(beds.occupancyRate)} href={link('viewBedCapacity', bedCapacityPath)}
        detail={t('{0} available of {1}|beds', countOf(beds.available, 'bed'), formatNumber(beds.total))} icon="bed" />}
      {laboratory && !staff && <Kpi label={t('Pending Tests')} value={formatNumber(laboratory.pending)} detail={t('{0} completed in the period', formatNumber(laboratory.completed))}
        icon="testTube" href={link('enterLabResults', laboratoryPath)} />}
    </div>
    <div className="chart-grid-layout" aria-busy={busy} style={{ '--columns': columns, '--last-span': rest ? columns - rest + 1 : 1 } as CSSProperties}>{cards}</div>
  </>
}
