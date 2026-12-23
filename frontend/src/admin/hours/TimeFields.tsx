import { t } from '../../i18n/language'
import { TimeField } from '../../components/TimeField'
import { timeProblem } from './hoursDraft'

type Times = { start: string; end: string }

// Eksik veya geçersiz saat yalnızca bu alanlarda kalır; taslak son geçerli değerini korur.
export function TimeFields({ value, pending, onChange, onDone }: {
  value: Times; pending?: Times; onChange: (field: keyof Times, next: Times) => void; onDone: () => void
}) {
  const shown = pending ?? value
  const problem = pending && timeProblem(pending)
  return <>{(['start', 'end'] as const).map(field => <TimeField key={field} label={field === 'start' ? t('Start time') : t('End time')} step={15} required
    value={shown[field]} error={problem?.field === field ? t(problem.message) : undefined}
    onValueChange={next => onChange(field, { ...shown, [field]: next })} onDone={onDone} />)}</>
}
