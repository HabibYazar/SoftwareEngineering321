import { useEffect, useId, useState } from 'react'
import { formatDay } from './time'
import { lastDays, rangeError, rangePresets, type DateRange } from './dateRange'
import { DateField } from './DateField'
import { Button } from './ui'
import './dateRange.css'

// Sayfanın tek tarih aralığını değiştirir. Aynı bileşen sayfa başlığında ve büyütülmüş grafikte aynı değeri gösterir.
export function DateRangeControl({ value, today, onChange }: { value: DateRange; today: string; onChange: (range: DateRange) => void }) {
  const id = useId()
  const preset = rangePresets.find(days => {
    const range = lastDays(today, days)
    return range.from === value.from && range.to === value.to
  })
  const [custom, setCustom] = useState(preset === undefined)
  const [draft, setDraft] = useState(value)
  useEffect(() => { setDraft(value) }, [value])
  const error = rangeError(draft)

  return <div className="date-range" role="group" aria-label="Date range">
    <div className="segmented">
      {rangePresets.map(days => <button key={days} type="button" aria-pressed={!custom && preset === days}
        onClick={() => { setCustom(false); onChange(lastDays(today, days)) }}>{days} days</button>)}
      <button type="button" aria-pressed={custom} aria-expanded={custom} aria-controls={id}
        onClick={() => setCustom(previous => preset === undefined || !previous)}>Custom</button>
    </div>
    {custom ? <form id={id} className="date-range-custom" onSubmit={event => { event.preventDefault(); if (!error) onChange(draft) }}>
      <DateField label="From" value={draft.from} max={draft.to || undefined} today={today} onValueChange={from => setDraft(previous => ({ ...previous, from }))} />
      <DateField label="To" value={draft.to} min={draft.from || undefined} today={today} onValueChange={to => setDraft(previous => ({ ...previous, to }))} />
      <Button type="submit" variant="secondary" className="button--compact" disabled={!!error}>Apply</Button>
      {error && <span className="field-error" role="status">{error}</span>}
    </form> : <span className="muted date-range-label">{formatDay(value.from)} – {formatDay(value.to)}</span>}
  </div>
}
