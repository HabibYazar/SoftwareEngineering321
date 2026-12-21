import { t } from '../i18n'
import { Comparison } from '../analytics/Charts'
import { listWorkflowRoutes } from '../auth/routing'
import { useCallback } from 'react'
import { hospitalDate, statusLabel } from '../appointments/model'
import { isPhysicianRole, type Role } from '../auth/types'
import { MetricChart, type Metric } from '../components/MetricChart'
import type { RegisterHeaderRefresh } from '../components/refresh'
import { RefreshControl, useRefreshableResource } from '../components/refreshFeedback'
import { Alert, Card } from '../components/ui'
import type { DirectoryServices } from '../staff/service'
import { wardStatusCounts, type SprintServices } from '../sprintWorkflows/model'
import { bedStatusLabels, type BedStatus } from '../wards/inventory'
import { Resource } from '../sprintWorkflows/ui'
import { DetailsDialog } from '../components/DetailsDialog'

type Overview = { title: string; total: number; metrics: Metric[]; capacity?: {name:string;used:number;total:number}[] }

export function WorkspaceOverview({ directoryAccess, role, sprint, directory, registerHeader }: {
  directoryAccess?: boolean
  role: Role; sprint: SprintServices | null; directory?: DirectoryServices; registerHeader?: RegisterHeaderRefresh
}) {
  const area = sprint?.mode !== 'http' ? null
    : isPhysicianRole(role) && sprint.appointments ? 'schedule'
    : (role === 'Administrator' || role === 'Nurse') && sprint.wards ? 'wards'
    : role === 'Receptionist' && directory?.modes.staff === 'http' ? 'directory'
    : role === 'CleaningStaff' && sprint.wardInventory ? 'cleaning' : 'health'
  const load = useCallback(async (signal: AbortSignal): Promise<Overview> => {
    if (area === 'health') {
      const response = await fetch('/api/v1/health', { signal, cache: 'no-store' })
      if (!response.ok || (await response.json()).status !== 'UP') throw new Error('Service unavailable')
      return { title: 'Hospital service online · Available tools', total: listWorkflowRoutes(role, directoryAccess).length, metrics: [] }
    }
    if (area === 'cleaning') {
      const rows = await sprint!.wardInventory!.cleaning(signal)
      const wards = new Set(rows.map(row => row.wardName))
      return { title: 'Beds waiting for cleaning', total: rows.length,
        metrics: [...wards].map(label => ({ label, value: rows.filter(row => row.wardName === label).length })) }
    }
    if (area === 'schedule') {
      const date = hospitalDate()
      const rows = await sprint!.appointments!.schedule({ date }, signal)
      const counts = new Map<string, number>()
      for (const row of rows) counts.set(statusLabel[row.status], (counts.get(statusLabel[row.status]) ?? 0) + 1)
      return { title: 'My appointments · ' + date, total: rows.length,
        metrics: [...counts].map(([label, value]) => ({ label, value })) }
    }
    if (area === 'wards') {
      const wards = await sprint!.wards!.list(signal)
      const counts = wards.map(wardStatusCounts)
      const metrics = (Object.keys(bedStatusLabels) as BedStatus[]).map(status => ({
        label: bedStatusLabels[status], value: counts.reduce((sum, ward) => sum + ward[status], 0),
      }))
      return { capacity:wards.map((ward,i)=>({name:ward.name,used:counts[i].OCCUPIED,total:ward.beds.length})), title: 'Beds in active wards', total: metrics.reduce((sum, item) => sum + item.value, 0), metrics }
    }
    const rows = await directory!.doctors.listClinicians(null, signal)
    const counts = new Map<string, number>()
    for (const row of rows) counts.set(row.department, (counts.get(row.department) ?? 0) + 1)
    return { title: 'Doctors in the directory', total: rows.length,
      metrics: [...counts].map(([label, value]) => ({ label, value })) }
  }, [area, sprint, directory, role, directoryAccess])
  const overview = useRefreshableResource(area ? load : null, 'Workspace overview', false)

  if (!area) return null
  return <Card className="workspace-overview sprint-stack">
    <div className="admin-heading-row"><h2>{t(role === 'Administrator' ? 'Bed capacity overview' : 'Overview')}</h2>
      <RefreshControl label={t("Refresh overview")} pending={overview.state.status === 'loading'} refreshing={overview.refreshing}
        onRefresh={overview.refresh} lastSuccess={overview.lastSuccess} registerHeader={registerHeader} />
    </div>
    {overview.state.status === 'error' && overview.lastSuccess &&
      <Alert tone="error">{t("Could not refresh the overview. Showing the last successful result.")}</Alert>}
    <Resource resource={overview.display} loading="Loading overview…">{data => <div className="overview-summary">
      <span>{t(data.title)} <strong className="workspace-metric-total">{data.total}</strong></span>
      {data.metrics.length > 0 && <>
        <div className="mini-metrics">{data.metrics.slice(0,4).map(item => <span key={item.label}>{t(item.label)} · {item.value}
          <meter aria-label={t(item.label)} value={item.value} max={data.total || 1} /></span>)}</div>
        <DetailsDialog title={t(data.title)} label={t("View breakdown")}><MetricChart title={t("Breakdown")} metrics={data.metrics} distribution /></DetailsDialog>
      </>}
      {data.capacity&&<div className="capacity-strip">
        {data.capacity.map((row,i)=><a key={i} href="#/wards/occupancy" title={row.name+' · '+t('Occupied')+' '+row.used+'/'+row.total}>
          <span>{row.name}</span><strong>{row.used}/{row.total}</strong>
          <i><b style={{width:(row.used/(row.total||1)*100)+'%'}}/></i>
        </a>)}
      </div>}
    </div>}</Resource>
    {(role==='Administrator'||role==='Receptionist') && sprint?.appointments && directory &&
      <Comparison version={overview.attempt} service={sprint.appointments} directory={directory}/>}
  </Card>
}
