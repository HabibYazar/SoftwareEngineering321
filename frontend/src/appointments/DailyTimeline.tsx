import { t } from '../i18n/language'
import type { ReactNode } from 'react'
import { chronological, slotTime, statusLabel, type ScheduleItem } from './model'

export function DailyTimeline({ rows, labelledBy, selectedId, actions }: {
  rows: ScheduleItem[]; labelledBy: string; selectedId?: string; actions: (row: ScheduleItem) => ReactNode
}) {
  return <ol className="daily-timeline" aria-labelledby={labelledBy}>
    {[...rows].sort(chronological).map(row => <li key={row.id} data-selected={row.id === selectedId || undefined}
      className={row.status === 'CANCELLED' ? 'physician-schedule-cancelled' : undefined}>
      <time dateTime={row.startsAt}>{slotTime(row)}</time>
      <div className="timeline-person"><strong>{row.patientName}</strong>
        <span className={row.status === 'CANCELLED' || row.status === 'NO_SHOW' ? 'status-chip' : 'muted'}>{t(statusLabel[row.status])}</span>
      </div>
      {actions(row)}
    </li>)}
  </ol>
}
