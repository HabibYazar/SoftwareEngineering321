import { t } from '../i18n/language'
import { Icon } from '../components/ui'
import { alertText, severityLabels, type AlertSeverity } from './model'

const icons = { CRITICAL: 'warning', WARNING: 'warning', INFO: 'info' } as const

export function AlertPanel({ alerts, empty }: {
  alerts: { code: string; severity: AlertSeverity; subject: string | null; count: number }[]; empty: string
}) {
  return alerts.length ? <ul className="alert-panel" tabIndex={0} aria-label={t('Alerts, most severe first')}>
    {alerts.map(({ code, severity, subject, count }, index) => <li key={code + subject + index} data-severity={severity}>
      <Icon name={icons[severity]} /><span className="alert-panel-text"><span className="sr-only">{t(severityLabels[severity])}: </span>{alertText(code, subject, count)}</span>
      <span className="alert-panel-severity" aria-hidden="true">{t(severityLabels[severity])}</span>
    </li>)}
  </ul> : <p className="chart-empty"><span><Icon name="check" /> {empty}</span></p>
}
