import { dateLocale } from '../../i18n'
import { workingDays } from '../../sprintWorkflows/model'

/** Locale-aware short weekday. Cutting the Turkish names would make Pazartesi and Pazar identical. */
export const shortDay = (day: typeof workingDays[number]) => new Intl.DateTimeFormat(dateLocale(), { weekday: 'short', timeZone: 'UTC' })
  .format(new Date(Date.UTC(2024, 0, 1 + workingDays.indexOf(day))))
