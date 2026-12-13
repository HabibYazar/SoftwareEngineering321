import { useCallback } from 'react'
import { useResource } from '../components/useResource'
import { Alert, Button, Card } from '../components/ui'
import { wardCapacity, type WardService } from '../sprintWorkflows/model'
import { Resource, WorkflowPage } from '../sprintWorkflows/ui'

export function WardOccupancyPage({ service, demo }: { service: WardService | null; demo: boolean }) {
  const load = useCallback((signal: AbortSignal) => service!.list(signal), [service])
  const wards = useResource(service ? load : null)
  return <WorkflowPage title="Ward occupancy" description="Read-only bed availability by ward (local environment uses synthetic demo data)." demo={demo}>
    {!service ? <Alert>Ward occupancy is unavailable. A ward API and approved role permissions are required.</Alert>
      : <>
        <div><Button variant="secondary" onClick={wards.retry}>Refresh occupancy</Button></div>
        <Resource resource={wards} loading="Loading ward occupancy…">{rows => rows.length ? rows.map(ward => {
          const capacity = wardCapacity(ward)
          return <Card key={ward.id}><h2 id={ward.id}>{ward.name}</h2>
            <p>Total <strong>{capacity.total}</strong> · Occupied <strong>{capacity.occupied}</strong> · Available <strong>{capacity.available}</strong></p>
            {ward.beds.length ? <div className="table-scroll" role="region" aria-labelledby={ward.id} tabIndex={0}>
              <table className="data-table"><thead><tr><th scope="col">Bed</th><th scope="col">Status</th></tr></thead>
                <tbody>{ward.beds.map(bed => <tr key={bed.id}><th scope="row">{bed.label}</th>
                  <td><span className="status-chip" data-status={bed.occupied ? undefined : 'Success'}>
                    {bed.occupied ? 'Occupied' : 'Available'}
                  </span></td></tr>)}</tbody></table>
            </div> : <p role="status">No beds allocated to this ward.</p>}
          </Card>
        }) : <p role="status">No wards to display.</p>}</Resource>
      </>}
  </WorkflowPage>
}
