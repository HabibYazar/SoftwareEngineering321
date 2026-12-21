import { useCallback, useId } from 'react'
import { isDateOnly } from '../components/dateOnly'
import { useResource } from '../components/useResource'
import { Resource } from '../sprintWorkflows/ui'
import { chronological, hospitalDate, slotStatusLabel, slotTime, type AppointmentService, type DaySlot } from './model'
import './appointments.css'

export function useDaySlots(service: AppointmentService, clinicianId: string, date: string, revision: number) {
  const load = useCallback((signal: AbortSignal) => service.slots(clinicianId, date, signal), [service, clinicianId, date])
  return useResource(clinicianId && isDateOnly(date) && date >= hospitalDate() ? load : null, revision)
}

/** Seçilen saat son yüklemede hâlâ boşsa döner; dolan saat seçili kalamaz. */
export function bookableSlot(slots: ReturnType<typeof useDaySlots>, selected: DaySlot | null) {
  return slots.state.status === 'success'
    ? slots.state.data.find(slot => slot.status === 'AVAILABLE' && slot.startsAt === selected?.startsAt) ?? null : null
}

// Dolu ve kapalı saatler gerçek `disabled` düğmelerdir: tıklama, klavye ve form gönderimiyle seçilemez.
export function SlotPicker({ slots, selected, disabled, onChange }: {
  slots: ReturnType<typeof useDaySlots>; selected: DaySlot | null; disabled: boolean; onChange: (slot: DaySlot) => void
}) {
  const group = useId()
  return <div className="slot-picker"><Resource resource={slots} loading="Loading time slots…">{rows => {
    if (!rows.length) return <p role="status">The doctor has no working hours on this date.</p>
    const free = rows.filter(slot => slot.status === 'AVAILABLE').length
    return <fieldset className="slot-timeline">
      <legend>Time slot</legend>
      <div className="slot-legend" aria-hidden="true">
        <span data-status="AVAILABLE">Available</span><span data-status="BOOKED">Booked</span>
        <span data-status="UNAVAILABLE">Unavailable</span><span data-status="SELECTED">Selected</span>
      </div>
      <p className="slot-summary" role="status">{free ? free + ' of ' + rows.length + ' slots available' : 'No available slots for this date.'}</p>
      <div className="slot-blocks">{[...rows].sort(chronological).map(slot => {
        const blocked = slot.status !== 'AVAILABLE'
        return <label key={slot.startsAt} data-status={slot.status}
          title={slotTime(slot) + (slot.status === 'BOOKED' ? ' is already booked' : slot.status === 'UNAVAILABLE' ? ' has passed or is outside working hours' : ' is available')}>
          <input type="radio" className="sr-only" name={group} disabled={disabled || blocked}
            checked={!blocked && slot.startsAt === selected?.startsAt} onChange={() => onChange(slot)} />
          <time dateTime={slot.startsAt}>{slot.startsAt.slice(11, 16)}</time>
          <small>{slotStatusLabel[slot.status]}</small>
        </label>
      })}</div>
    </fieldset>
  }}</Resource></div>
}
