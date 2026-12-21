import { t } from '../i18n'
import { useCallback, useEffect, useState } from 'react'
import type { RegisterHeaderRefresh } from '../components/refresh'
import { RefreshControl, useRefreshableResource } from '../components/refreshFeedback'
import { Alert } from '../components/ui'
import type { WardService } from '../sprintWorkflows/model'
import { Resource, WorkflowPage } from '../sprintWorkflows/ui'
import type { WardInventoryService } from './inventory'
import { useBedStatus } from './useBedStatus'
import { requestBed, requestedBed } from './focusBed'
import { WardPlan, WardTabs } from './WardPlan'

export function WardOccupancyPage({ service, inventory, demo, registerHeader }: {
  service: WardService | null; demo: boolean; registerHeader?: RegisterHeaderRefresh
  /** Supplied only to roles that may change bed status. The server checks the permission again. */
  inventory?: WardInventoryService
}) {
  const [wardId, setWardId] = useState('')
  const [focusBed, setFocusBed] = useState(requestedBed)
  useEffect(() => requestBed(''), [])
  const load = useCallback((signal: AbortSignal) => service!.list(signal), [service])
  const wards = useRefreshableResource(service ? load : null, 'Ward occupancy', demo)
  const status = useBedStatus(inventory, wards.retry, demo)
  return <WorkflowPage title={t("Ward occupancy")} description={t("Review available and occupied beds by ward.")} demo={demo}>
    {!service ? <Alert>{t("Ward occupancy is unavailable. A ward API and approved role permissions are required.")}</Alert>
      : <>
        <RefreshControl label={t("Refresh occupancy")} pending={wards.state.status === 'loading'} refreshing={wards.refreshing}
          lastSuccess={wards.lastSuccess} onRefresh={wards.refresh} registerHeader={registerHeader} />
        <Resource resource={wards.display} loading="Loading ward occupancy…">{rows => {
          const ward = rows.find(w => w.id === wardId) ?? rows.find(w => w.beds.some(bed => bed.id === focusBed)) ?? rows[0]
          if (!ward) return <p role="status">{t("No wards to display.")}</p>
          return <>
            <WardTabs wards={rows} value={ward.id} onChange={id => { setWardId(id); setFocusBed('') }} />
            <WardPlan key={ward.id + ward.beds.length} ward={ward} focusBed={focusBed} disabled={status.busy || wards.state.status !== 'success'}
              onStatus={inventory ? status.change : undefined} />
          </>
        }}</Resource>
      </>}
  </WorkflowPage>
}
