import { t } from '../i18n'

/** Compact elapsed time, for example "3 h 20 min". */
export function elapsed(from?: string, now = Date.now()) {
  if (!from) return ''
  const minutes = Math.max(0, Math.floor((now - Date.parse(from)) / 60000))
  if (!Number.isFinite(minutes)) return ''
  const hours = Math.floor(minutes / 60)
  if (!hours) return minutes + ' ' + t('min')
  if (hours < 24) return hours + ' ' + t('h') + (minutes % 60 ? ' ' + minutes % 60 + ' ' + t('min') : '')
  return Math.floor(hours / 24) + ' ' + t('d') + (hours % 24 ? ' ' + hours % 24 + ' ' + t('h') : '')
}
