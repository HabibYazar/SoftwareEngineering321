import { useCallback, useState } from 'react'
import type { AnalyticsService } from '../../analytics/model'
import { useRangeResource } from '../../analytics/useRangeResource'
import { workingHoursPath } from '../../auth/routing'
import { useFeedback } from '../../components/FeedbackProvider'
import type { RegisterHeaderRefresh } from '../../components/refresh'
import type { RefreshReport } from '../../components/refreshFeedback'
import { Alert } from '../../components/ui'
import type { WorkingHoursService } from '../../sprintWorkflows/model'
import { WorkflowPage } from '../../sprintWorkflows/ui'
import { useDoctorFilters } from '../../staff/FindDoctorPage'
import type { ShiftService } from '../shifts/model'
import { DoctorComparison, HoursOverview } from './HoursOverview'
import { IndividualDoctor } from './IndividualDoctor'
import { WeeklyScheduleEditor } from './WeeklyScheduleEditor'
import './workingHours.css'

type View = 'overview' | 'comparison' | 'doctor' | 'schedule'
const views: Record<View, string> = { overview: 'All Doctors', comparison: 'Doctor Comparison', doctor: 'Individual Doctor', schedule: 'Weekly Schedules' }

interface HoursPageProps {
  demo: boolean; refreshVersion?: number; reportRefresh?: RefreshReport; onDirtyChange?: (dirty: boolean) => void
  analytics?: AnalyticsService; shifts?: ShiftService; registerHeader?: RegisterHeaderRefresh
}

export function WorkingHoursPage({ service, analytics, ...props }: HoursPageProps & { service: WorkingHoursService | null }) {
  if (analytics && service) return <HoursWorkspace service={service} analytics={analytics} {...props} />
  return <WorkflowPage path={workingHoursPath} demo={props.demo}>
    {service ? <WeeklyScheduleEditor service={service} {...props} />
      : <Alert>Working-hours administration is unavailable in this release. Booking uses the backend’s seeded schedules.</Alert>}
  </WorkflowPage>
}

function HoursWorkspace({ service, analytics, shifts, onDirtyChange, registerHeader, ...props }: HoursPageProps & { service: WorkingHoursService; analytics: AnalyticsService }) {
  const [view, setView] = useState<View>('overview')
  const [dirty, setDirty] = useState(false)
  const [doctorId, setDoctorId] = useState('')
  const { confirm } = useFeedback()
  const { data, loading, control, notice, today } = useRangeResource(analytics.staffActivity, 'Working hours', registerHeader, 30)
  const { rows, bar, selects } = useDoctorFilters(data?.doctors ?? [])
  const reportDirty = useCallback((value: boolean) => { setDirty(value); onDirtyChange?.(value) }, [onDirtyChange])

  function open(next: View) {
    if (next === view) return
    if (view === 'schedule' && dirty) confirm({ title: 'Leave the weekly schedule?', description: 'Unsaved weekly hours will be discarded.',
      action: 'Discard changes', danger: true }, () => { reportDirty(false); setView(next) })
    else setView(next)
  }

  return <WorkflowPage path={workingHoursPath} demo={false} actions={view === 'schedule' ? undefined : control}>
    <div className="segmented" role="group" aria-label="View">{(Object.keys(views) as View[]).map(key =>
      <button key={key} type="button" aria-pressed={view === key} onClick={() => open(key)}>{views[key]}</button>)}</div>
    {view === 'schedule' ? <WeeklyScheduleEditor service={service} {...props} onDirtyChange={reportDirty} /> : <>
      {notice}
      {data && (view === 'doctor'
        ? <IndividualDoctor data={data} today={today} busy={loading} hours={service} shifts={shifts} doctorId={doctorId} onSelect={setDoctorId} />
        : <>{bar}{view === 'overview' ? <HoursOverview doctors={rows} data={data} busy={loading} filters={<>{selects}{control}</>} />
          : <DoctorComparison doctors={rows} total={data.doctors.length} onOpen={id => { setDoctorId(id); setView('doctor') }} />}</>)}
    </>}
  </WorkflowPage>
}
