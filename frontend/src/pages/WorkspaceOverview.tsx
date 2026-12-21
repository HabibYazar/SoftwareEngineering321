import { useCallback } from 'react'
import { hospitalDate, statusLabel } from '../appointments/model'
import { hasPermission, type GrantedCodes, type Permission } from '../auth/permissions'
import { isPhysicianRole, type Role } from '../auth/types'
import { MetricChart, type Metric } from '../components/MetricChart'
import type { RegisterHeaderRefresh } from '../components/refresh'
import { RefreshControl, useRefreshableResource } from '../components/refreshFeedback'
import { Alert, Card } from '../components/ui'
import type { DirectoryServices } from '../staff/service'
import { wardStatusCounts, type SprintServices, type Ward } from '../sprintWorkflows/model'
import { bedStatusLabels, type BedStatus } from '../wards/inventory'
import { Resource } from '../sprintWorkflows/ui'
import { WardAnalytics } from './WardAnalytics'

type Overview = { kind: 'administrator'; wards: Ward[] }
  | { kind: 'summary'; title: string; total: number; metrics: Metric[] }

export function WorkspaceOverview({ role, granted, sprint, directory, registerHeader }: {
  role: Role; granted?: GrantedCodes; sprint: SprintServices | null; directory?: DirectoryServices; registerHeader?: RegisterHeaderRefresh
}) {
  const can = (permission: Permission) => hasPermission(role, permission, granted)
  const area = sprint?.mode !== 'http' ? null
    : isPhysicianRole(role) && sprint.appointments && can('viewOwnSchedule') ? 'schedule'
    : (role === 'Administrator' || role === 'Nurse') && sprint.wards && can('viewWardDemo') ? 'wards'
    : role === 'Receptionist' && directory?.modes.staff === 'http' && can('viewDoctors') ? 'directory' : null
  const load = useCallback(async (signal: AbortSignal): Promise<Overview> => {
    if (area === 'schedule') {
      const date = hospitalDate()
      const rows = await sprint!.appointments!.schedule({ date }, signal)
      const counts = new Map<string, number>()
      for (const row of rows) counts.set(statusLabel[row.status], (counts.get(statusLabel[row.status]) ?? 0) + 1)
      return { kind: 'summary', title: 'My appointments · ' + date, total: rows.length,
        metrics: [...counts].map(([label, value]) => ({ label, value })) }
    }
    if (area === 'wards') {
      const wards = await sprint!.wards!.list(signal)
      if (role === 'Administrator') return { kind: 'administrator', wards }
      const counts = wards.map(wardStatusCounts)
      const metrics = (Object.keys(bedStatusLabels) as BedStatus[]).map(status => ({
        label: bedStatusLabels[status], value: counts.reduce((sum, ward) => sum + ward[status], 0),
      }))
      return { kind: 'summary', title: 'Beds in active wards', total: metrics.reduce((sum, item) => sum + item.value, 0), metrics }
    }
    const rows = await directory!.doctors.listClinicians(null, signal)
    const counts = new Map<string, number>()
    for (const row of rows) counts.set(row.department, (counts.get(row.department) ?? 0) + 1)
    return { kind: 'summary', title: 'Doctors in the directory', total: rows.length,
      metrics: [...counts].map(([label, value]) => ({ label, value })) }
  }, [area, sprint, directory, role])
  const overview = useRefreshableResource(area ? load : null, 'Workspace overview', false)

  if (!area) return null
  return <Card className="workspace-overview sprint-stack">
    <div className="admin-heading-row"><h2>{role === 'Administrator' ? 'Bed capacity overview' : 'Overview'}</h2>
      <RefreshControl label="Refresh overview" pending={overview.state.status === 'loading'} refreshing={overview.refreshing}
        onRefresh={overview.refresh} lastSuccess={overview.lastSuccess} registerHeader={registerHeader} />
    </div>
    {overview.state.status === 'error' && overview.lastSuccess &&
      <Alert tone="error">Could not refresh the overview. Showing the last successful result.</Alert>}
    <Resource resource={overview.display} loading="Loading overview…">{data => data.kind === 'administrator' ? <WardAnalytics wards={data.wards} /> : <details open>
      <summary>{data.title} <strong className="workspace-metric-total">{data.total}</strong></summary>
      {data.metrics.length > 0 && <MetricChart title="Breakdown" metrics={data.metrics} />}
    </details>}</Resource>
  </Card>
}
