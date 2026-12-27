import { language, locale, t } from '../i18n/language'
import { useState } from 'react'
import { DayButton, DayPicker, type DayButtonProps, type Matcher } from 'react-day-picker'
import { enGB, tr } from 'react-day-picker/locale'
import calendarStyles from 'react-day-picker/style.module.css'
import { calendarDateValue, calendarView, isWithinDateBounds, selectedDateValue, type DateBounds } from './dateOnly'
import { holidayNames, turkishHoliday, turkishHolidaysInMonth } from './turkishHolidays'

const classNames = {
  ...calendarStyles,
  root: calendarStyles.root + ' hms-date-calendar',
  day_button: calendarStyles.day_button + ' hms-date-calendar-day',
  dropdowns: calendarStyles.dropdowns + ' hms-date-calendar-controls',
  dropdown_root: calendarStyles.dropdown_root + ' hms-date-calendar-select',
  chevron: calendarStyles.chevron + ' hms-date-calendar-arrow',
  weekday: calendarStyles.weekday + ' hms-date-calendar-weekday',
}

const modifiersClassNames = {
  holiday: 'hms-day--holiday',
  halfHoliday: 'hms-day--half-holiday',
  weekend: 'hms-day--weekend',
}

// Takvim günleri UTC öğlen olarak taşınır; tatil ve hafta sonu kontrolü aynı tarih metniyle yapılır.
const isHoliday = (date: Date) => turkishHoliday(calendarDateValue(date))?.halfDay === false
const isHalfHoliday = (date: Date) => turkishHoliday(calendarDateValue(date))?.halfDay === true
const isWeekend = (date: Date) => date.getUTCDay() === 0 || date.getUTCDay() === 6

const longDate = (date: Date) => new Intl.DateTimeFormat(locale(), { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(date)
const shortDay = (date: Date) => new Intl.DateTimeFormat(locale(), { timeZone: 'UTC', day: 'numeric', month: 'long' }).format(date)

// Hafta iki dilde de pazartesi başlar; resmî tatil adları da seçili dilde yazılır.
function holidayName(names: string) {
  return names.split(' · ').map(name => {
    const [, base, eve, day] = /^(.+?)(?:( Arifesi)| \((\d)\. gün\))?$/.exec(name)!
    const shown = t(holidayNames[base] ?? base)
    return eve ? t('{0} Eve', shown) : day ? t('{0} (day {1})', shown, day) : shown
  }).join(' · ')
}

// Gün düğmesi tatil adını hem ipucu olarak hem de ekran okuyucu etiketinde taşır.
function HolidayDayButton({ day, modifiers, ...props }: DayButtonProps) {
  const holiday = turkishHoliday(calendarDateValue(day.date))
  const label = holiday ? (holiday.halfDay ? t('{0}, {1} (holiday from 13:00)', props['aria-label'], holidayName(holiday.name)) : t('{0}, {1}, public holiday', props['aria-label'], holidayName(holiday.name))) : props['aria-label']
  return <DayButton {...props} day={day} modifiers={modifiers} aria-label={label} title={holiday && holidayName(holiday.name)} />
}

export function DateCalendar({ value, today, min, max, select }: DateBounds & {
  value: string; today: string; select: (value: string) => void
}) {
  const view = calendarView(value, today, { min, max })
  const [month, setMonth] = useState(view.month)
  const unavailableDays: Matcher[] = []
  if (view.disabled.before) unavailableDays.push({ before: view.disabled.before })
  if (view.disabled.after) unavailableDays.push({ after: view.disabled.after })
  const holidays = turkishHolidaysInMonth(month.getUTCFullYear(), month.getUTCMonth() + 1)
  const todaySelectable = isWithinDateBounds(today, { min, max })

  return <div className="hms-calendar">
    <p className="hms-calendar-summary" aria-live="polite">
      {view.selected ? longDate(view.selected) : t('No date selected')}
    </p>
    <DayPicker mode="single" required locale={language() === 'tr' ? tr : enGB} month={month} onMonthChange={setMonth} selected={view.selected} today={view.today}
      startMonth={view.startMonth} endMonth={view.endMonth} disabled={unavailableDays}
      modifiers={{ holiday: isHoliday, halfHoliday: isHalfHoliday, weekend: isWeekend }} modifiersClassNames={modifiersClassNames}
      components={{ DayButton: HolidayDayButton }}
      timeZone="UTC" captionLayout="dropdown" navLayout="after" reverseYears autoFocus classNames={classNames}
      onSelect={date => {
        const next = selectedDateValue(date, { min, max })
        if (next !== undefined) select(next)
      }} />
    <div className="hms-calendar-footer">
      <button type="button" className="hms-calendar-today" disabled={!todaySelectable} onClick={() => select(today)}>
        {t('Today')}
      </button>
      <span className="hms-calendar-legend" aria-hidden="true">
        <span className="hms-calendar-legend-item hms-calendar-legend-item--holiday">{t('Public holiday')}</span>
        <span className="hms-calendar-legend-item hms-calendar-legend-item--half">{t('Half-day holiday')}</span>
      </span>
    </div>
    {holidays.length > 0 && <ul className="hms-calendar-holidays" aria-label={t('Public holidays this month')}>
      {holidays.map(holiday => <li key={holiday.date} data-half={holiday.halfDay ? 'true' : undefined}>
        <time dateTime={holiday.date}>{shortDay(new Date(holiday.date + 'T12:00:00Z'))}</time>
        <span>{holidayName(holiday.name)}{holiday.halfDay ? ' ' + t('· from 13:00') : ''}</span>
      </li>)}
    </ul>}
  </div>
}
