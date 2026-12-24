import { t } from '../i18n/language'
import { useCallback, type CSSProperties, type ReactNode } from 'react'
import { bedStates } from '../analytics/model'
import { formatRate } from '../components/charts/Charts'
import { formatDateTime } from '../components/time'
import { useResource } from '../components/useResource'
import { Resource } from '../sprintWorkflows/ui'
import { bedStatusLabels, type BedStatus } from '../wards/inventory'
import { roomsInZone } from './mapLayout'
import { categoryLabel, floorTitle, type BedDetails, type FacilityService, type Floor, type MapElement } from './model'

export function BedStatusLabel({ status }: { status: BedStatus }) {
  return <span className="state-label" style={{ '--swatch': bedStates.find(state => state.status === status)!.color } as CSSProperties}>{t(bedStatusLabels[status])}</span>
}

const Row = ({ label, children }: { label: string; children: ReactNode }) => children ? <><dt>{label}</dt><dd>{children}</dd></> : null

export function RoomDetailsPanel({ room, floor }: { room: MapElement; floor: Floor }) {
  const { beds } = room
  const status = !beds?.total ? t('No beds') : beds.available ? t('Beds available') : beds.cleaning ? t('Waiting for cleaning') : beds.occupied ? t('Full') : t('Under maintenance')
  return <>
    <h3>{t('Room')} {room.label}</h3>
    <dl className="detail-list">
      <Row label={t('Status')}>{beds && status}</Row>
      <Row label={t('Ward')}>{room.wardName}</Row>
      <Row label={t('Department')}>{room.departmentName}</Row>
      <Row label={t('Floor')}>{floorTitle(floor)}</Row>
      {beds && <>
        <Row label={t('Total beds')}>{String(beds.total)}</Row>
        {bedStates.map(({ key, label }) => <Row key={key} label={t(label)}>{String(beds[key])}</Row>)}
        <Row label={t('Occupancy')}>{beds.occupancyRate !== null && formatRate(beds.occupancyRate)}</Row>
      </>}
    </dl>
  </>
}

// Hasta bilgisi yalnızca sunucu izin verdiğinde gelir; izin yoksa bunu açıkça söyler.
export function BedDetailsPanel({ element, room, service, revision, actions, admissionActions }: {
  element: MapElement; room?: MapElement; service: FacilityService | null; revision: number; actions?: ReactNode
  admissionActions?: (bed: BedDetails) => ReactNode
}) {
  const load = useCallback((signal: AbortSignal) => service!.bed(element.bedId!, signal), [service, element.bedId])
  const details = useResource(service && element.bedId ? load : null, revision)
  return <>
    <h3>{t('Bed')} {element.label}</h3>
    {service ? <Resource resource={details} loading={t('Loading bed details…')}>{bed => <><dl className="detail-list">
      <Row label={t('Status')}><BedStatusLabel status={bed.status} /></Row>
      <Row label={t('Since')}><time dateTime={bed.statusChangedAt}>{formatDateTime(bed.statusChangedAt)}</time></Row>
      <Row label={t('Room')}>{bed.roomNumber ?? t('Not assigned')}</Row>
      <Row label={t('Ward')}>{bed.wardName}</Row>
      <Row label={t('Department')}>{bed.department}</Row>
      {bed.status === 'OUT_OF_SERVICE' && <Row label={t('Reason')}>{bed.statusReason}</Row>}
      {bed.status === 'OCCUPIED' && !bed.admissionVisible && <Row label={t('Patient')}>{t('Hidden for your role')}</Row>}
      {bed.admission && <>
        <Row label={t('Patient')}>{bed.admission.patientName}</Row>
        <Row label={t('Admitted')}><time dateTime={bed.admission.admittedAt}>{formatDateTime(bed.admission.admittedAt)}</time></Row>
      </>}
      <Row label={t('Last cleaned')}>{bed.lastCleanedAt && formatDateTime(bed.lastCleanedAt)}</Row>
      <Row label={t('Last maintenance')}>{bed.lastMaintenanceAt && formatDateTime(bed.lastMaintenanceAt)}</Row>
    </dl>{bed.admission && admissionActions?.(bed)}</>}</Resource> : <dl className="detail-list">
      <Row label={t('Status')}>{element.bed?.status ? <BedStatusLabel status={element.bed.status} /> : t('Not waiting for cleaning')}</Row>
      <Row label={t('Since')}>{element.bed?.statusChangedAt && formatDateTime(element.bed.statusChangedAt)}</Row>
      <Row label={t('Room')}>{room?.label}</Row>
      <Row label={t('Ward')}>{element.wardName}</Row>
    </dl>}
    {actions}
  </>
}

/** Bölge mantıksal bir alandır: içindeki odaların yatak sayıları toplanarak gösterilir. */
export function ZoneDetailsPanel({ zone, elements }: { zone: MapElement; elements: MapElement[] }) {
  const rooms = roomsInZone(elements, zone)
  const total = rooms.reduce((sum, room) => sum + (room.beds?.total ?? 0), 0)
  const sum = (key: 'available' | 'occupied' | 'cleaning' | 'outOfService') => rooms.reduce((value, room) => value + (room.beds?.[key] ?? 0), 0)
  return <>
    <h3>{zone.label ?? zone.wardName ?? zone.departmentName ?? t('Zone')}<small>{categoryLabel('ZONE', zone.category)} {t('zone')}</small></h3>
    <dl className="detail-list">
      <Row label={t('Ward')}>{zone.wardName}</Row>
      <Row label={t('Department')}>{zone.departmentName}</Row>
      <Row label={t('Rooms')}>{String(rooms.length)}</Row>
      {total > 0 && <>
        <Row label={t('Total beds')}>{String(total)}</Row>
        {bedStates.map(({ key, label }) => <Row key={key} label={t(label)}>{String(sum(key))}</Row>)}
      </>}
    </dl>
    {rooms.length > 0 && <p className="muted">{t('Rooms: {0}', rooms.map(room => room.label ?? '?').join(', '))}</p>}
  </>
}
