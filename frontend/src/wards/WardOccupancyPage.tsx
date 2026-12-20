import { useCallback } from 'react'
import type { RegisterHeaderRefresh } from '../components/refresh'
import { RefreshControl, useRefreshableResource } from '../components/refreshFeedback'
import { Alert, Card } from '../components/ui'
import { wardCapacity, wardStatusCounts, type WardService } from '../sprintWorkflows/model'
import { Resource, WorkflowPage } from '../sprintWorkflows/ui'
import { WardPlan } from './WardPlan'
import { bedStatusLabels } from './inventory'

export function WardOccupancyPage({ service, demo, registerHeader }: {
  service: WardService | null; demo: boolean; registerHeader?: RegisterHeaderRefresh
}) {
  const load = useCallback((signal: AbortSignal) => service!.list(signal), [service])
  const wards = useRefreshableResource(service ? load : null, 'Ward occupancy', demo)
  return <WorkflowPage title="Ward occupancy" description="Review available and occupied beds by ward." demo={demo}>
    {!service ? <Alert>Ward occupancy is unavailable. A ward API and approved role permissions are required.</Alert>
      : <>
        <RefreshControl label="Refresh occupancy" pending={wards.state.status === 'loading'} refreshing={wards.refreshing}
          lastSuccess={wards.lastSuccess} onRefresh={wards.refresh} registerHeader={registerHeader} />
        <Resource resource={wards.display} loading="Loading ward occupancy…">{rows => rows.length ? rows.map(ward => {
          const capacity = wardCapacity(ward)
          const counts = wardStatusCounts(ward)
          return <Card key={ward.id}><h2 id={ward.id}>{ward.name}</h2>
            <p>Total <strong>{capacity.total}</strong> · Occupied <strong>{capacity.occupied}</strong> · Available <strong>{capacity.available}</strong></p>
            <p>Cleaning <strong>{counts.CLEANING}</strong>{' · '}Out of service <strong>{counts.OUT_OF_SERVICE}</strong></p>
            {!demo && <WardPlan ward={ward} />}
            {ward.beds.length ? <div className="table-scroll" role="region" aria-labelledby={ward.id} tabIndex={0}>
              <table className="data-table"><thead><tr><th scope="col">Bed</th><th scope="col">Status</th></tr></thead>
                <tbody>{ward.beds.map(bed => <tr key={bed.id}><th scope="row">{bed.label}</th>
                  <td><span className="status-chip" data-status={bed.status === 'AVAILABLE' ? 'Success' : undefined}>
                    {bedStatusLabels[bed.status]}
                  </span>{bed.reason && <p>{bed.reason}</p>}</td></tr>)}</tbody></table>
            </div> : <p role="status">No beds allocated to this ward.</p>}
          </Card>
        }) : <p role="status">No wards to display.</p>}</Resource>
      </>}
  </WorkflowPage>
}
