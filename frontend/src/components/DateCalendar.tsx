import { useState } from 'react'
import { useDayPicker, DayButton, DayPicker, type DayButtonProps, type Matcher } from 'react-day-picker'
import { enUS, tr } from 'react-day-picker/locale'
import calendarStyles from 'react-day-picker/style.module.css'
import { calendarDateValue, calendarView, isWithinDateBounds, selectedDateValue, type DateBounds } from './dateOnly'
import { turkishHoliday, turkishHolidaysInMonth } from './turkishHolidays'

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

// Gün düğmesi tatil adını hem ipucu olarak hem de ekran okuyucu etiketinde taşır.
function HolidayDayButton({ day, modifiers, ...props }: DayButtonProps) {
  const holiday = turkishHoliday(calendarDateValue(day.date))
  const english = useDayPicker().dayPickerProps.locale === enUS
  const label = holiday && english ? props['aria-label'] + (holiday.halfDay?', public holiday from 13:00':', public holiday')
    : holiday ? props['aria-label'] + ', ' + holiday.name + (holiday.halfDay ? ' (13.00’ten sonra tatil)' : ', resmî tatil') : props['aria-label']
  return <DayButton {...props} day={day} modifiers={modifiers} aria-label={label} title={english && holiday ? (holiday.halfDay?'Half holiday':'Public holiday') : holiday?.name} />
}

export function DateCalendar({ value, today, min, max, select, locale = 'tr', unavailableDates = [] }: DateBounds & {
  locale?: string
  unavailableDates?: readonly string[]
  value: string; today: string; select: (value: string) => void
}) {
  const longDate = new Intl.DateTimeFormat(locale==='tr'?'tr-TR':'en-GB', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  const shortDay = new Intl.DateTimeFormat(locale==='tr'?'tr-TR':'en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long' })
  const english = locale==='en'
  const view = calendarView(value, today, { min, max })
  const [month, setMonth] = useState(view.month)
  const unavailableDays: Matcher[] = [date => unavailableDates.includes(calendarDateValue(date))]
  if (view.disabled.before) unavailableDays.push({ before: view.disabled.before })
  if (view.disabled.after) unavailableDays.push({ after: view.disabled.after })
  const holidays = turkishHolidaysInMonth(month.getUTCFullYear(), month.getUTCMonth() + 1)
  const todaySelectable = !unavailableDates.includes(today) && isWithinDateBounds(today, { min, max })

  return <div className="hms-calendar" lang={locale}>
    <p className="hms-calendar-summary" aria-live="polite">
      {view.selected ? longDate.format(view.selected) : english?'No date selected':'Tarih seçilmedi'}
    </p>
    <DayPicker mode="single" required locale={english?enUS:tr} lang={locale} month={month} onMonthChange={setMonth} selected={view.selected} today={view.today}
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
        {english?'Today':'Bugün'}
      </button>
      <span className="hms-calendar-legend" aria-hidden="true">
        <span className="hms-calendar-legend-item hms-calendar-legend-item--holiday">{english?'Public holiday':'Resmî tatil'}</span>
        <span className="hms-calendar-legend-item hms-calendar-legend-item--half">{english?'Holiday eve (half day)':'Arife (yarım gün)'}</span>
      </span>
    </div>
    {holidays.length > 0 && <ul className="hms-calendar-holidays" aria-label={english?'Public holidays this month':'Bu aydaki resmî tatiller'}>
      {holidays.map(holiday => <li key={holiday.date} data-half={holiday.halfDay ? 'true' : undefined}>
        <time dateTime={holiday.date}>{shortDay.format(new Date(holiday.date + 'T12:00:00Z'))}</time>
        <span>{english ? (holiday.halfDay?'Public holiday from 13:00':'Public holiday') : holiday.name+(holiday.halfDay ? ' · 13.00’ten sonra' : '')}</span>
      </li>)}
    </ul>}
  </div>
}
