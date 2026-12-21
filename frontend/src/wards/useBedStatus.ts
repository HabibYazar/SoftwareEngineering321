import { t } from '../i18n'
import { useFeedback } from '../components/FeedbackProvider'
import { useAction } from '../sprintWorkflows/ui'
import { bedStatusLabels, type InventoryBed, type ManualBedStatus, type WardInventoryService } from './inventory'

/** One confirmed bed status change, shared by every screen that shows the floor plan. */
export function useBedStatus(service: WardInventoryService | undefined, onSaved: () => void, demo: boolean) {
  const action = useAction()
  const { confirm } = useFeedback()
  function change(bed: InventoryBed, status: ManualBedStatus, reason: string) {
    if (!service || bed.status === 'OCCUPIED') return
    confirm({ title: 'Change bed status?', description: bed.label + ' → ' + t(bedStatusLabels[status]) + (reason ? ' · ' + reason : ''),
      action: 'Change status' }, () => void action.run(signal => service.setStatus(bed.id, status, reason, signal), () => {
      onSaved(); return (demo ? 'Demo: ' : '') + 'Bed status updated.'
    }))
  }
  return { busy: action.busy, change }
}
