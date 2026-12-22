import { TextField } from '../../components/ui'
import { timeProblem } from './hoursDraft'

type Times = { start: string; end: string }

// Eksik veya geçersiz saat yalnızca bu alanlarda kalır; taslak son geçerli değerini korur.
export function TimeFields({ value, pending, onChange, onDone }: {
  value: Times; pending?: Times; onChange: (field: keyof Times, next: Times) => void; onDone: () => void
}) {
  const shown = pending ?? value
  const problem = pending && timeProblem(pending)
  return <>{(['start', 'end'] as const).map(field => <TextField key={field} label={field === 'start' ? 'Start time' : 'End time'} type="time" step={900} required
    value={shown[field]} error={problem?.field === field ? problem.message : undefined}
    onChange={event => onChange(field, { ...shown, [field]: event.target.value })} onBlur={onDone} />)}</>
}
