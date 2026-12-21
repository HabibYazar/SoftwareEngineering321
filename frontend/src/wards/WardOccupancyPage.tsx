import { t } from '../i18n'
import { useCallback } from 'react'
import type { RegisterHeaderRefresh } from '../components/refresh'
import { RefreshControl, useRefreshableResource } from '../components/refreshFeedback'
import { Alert, Card } from '../components/ui'
import { wardCapacity, wardStatusCounts, type WardService } from '../sprintWorkflows/model'
import { Resource, WorkflowPage } from '../sprintWorkflows/ui'
import { WardAnalytics } from '../pages/WardAnalytics'
import { WardPlan } from './WardPlan'
import { bedStatusLabels } from './inventory'

export function WardOccupancyPage({ service, demo, registerHeader }: {
  service: WardService | null; demo: boolean; registerHeader?: RegisterHeaderRefresh
}) {
  const load = useCallback((signal: AbortSignal) => service!.list(signal), [service])
  const wards = useRefreshableResource(service ? load : null, 'Ward occupancy', demo)
  return <WorkflowPage title={t("Ward occupancy")} description={t("Review available and occupied beds by ward.")} demo={demo}>
    {!service ? <Alert>{t("Ward occupancy is unavailable. A ward API and approved role permissions are required.")}</Alert>
      : <>
        <RefreshControl label={t("Refresh occupancy")} pending={wards.state.status === 'loading'} refreshing={wards.refreshing}
          lastSuccess={wards.lastSuccess} onRefresh={wards.refresh} registerHeader={registerHeader} />
        <Resource resource={wards.display} loading="Loading ward occupancy…">{rows => rows.length ? <><WardAnalytics wards={rows} />{rows.map(ward => {
          const capacity = wardCapacity(ward)
          const counts = wardStatusCounts(ward)
          return <Card key={ward.id}><h2 id={ward.id}>{ward.name}</h2>
            <p>{t("Total")} <strong>{capacity.total}</strong> {t("· Occupied")} <strong>{capacity.occupied}</strong> {t("· Available")} <strong>{capacity.available}</strong></p>
            <p>{t("Cleaning")} <strong>{counts.CLEANING}</strong>{' · '}{t("Out of service")} <strong>{counts.OUT_OF_SERVICE}</strong></p>
            {!demo && <WardPlan key={ward.id} ward={ward} />}
            {ward.beds.length ? <div className="table-scroll" role="region" aria-labelledby={ward.id} tabIndex={0}>
              <table className="data-table"><thead><tr><th scope="col">{t("Bed")}</th><th scope="col">{t("Status")}</th></tr></thead>
                <tbody>{ward.beds.map(bed => <tr key={bed.id}><th scope="row">{bed.label}</th>
                  <td><span className="status-chip" data-status={bed.status === 'AVAILABLE' ? 'Success' : undefined}>
                    {t(bedStatusLabels[bed.status])}
                  </span>{bed.reason && <p>{bed.reason}</p>}</td></tr>)}</tbody></table>
            </div> : <p role="status">{t("No beds allocated to this ward.")}</p>}
          </Card>
        })}</> : <p role="status">{t("No wards to display.")}</p>}</Resource>
      </>}
  </WorkflowPage>
}
