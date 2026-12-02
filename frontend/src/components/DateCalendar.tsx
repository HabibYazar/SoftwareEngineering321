import { DayPicker, type Matcher } from 'react-day-picker'
import calendarStyles from 'react-day-picker/style.module.css'
import { calendarView, selectedDateValue, type DateBounds } from './dateOnly'

const classNames = {
  ...calendarStyles,
  root: calendarStyles.root + ' hms-date-calendar',
  day_button: calendarStyles.day_button + ' hms-date-calendar-day',
  dropdowns: calendarStyles.dropdowns + ' hms-date-calendar-controls',
  dropdown_root: calendarStyles.dropdown_root + ' hms-date-calendar-select',
  chevron: calendarStyles.chevron + ' hms-date-calendar-arrow',
}

export function DateCalendar({ value, today, min, max, select }: DateBounds & {
  value: string; today: string; select: (value: string) => void
}) {
  const view = calendarView(value, today, { min, max })
  const unavailableDays: Matcher[] = []
  if (view.disabled.before) unavailableDays.push({ before: view.disabled.before })
  if (view.disabled.after) unavailableDays.push({ after: view.disabled.after })
  return <DayPicker mode="single" required defaultMonth={view.month} selected={view.selected} today={view.today}
    startMonth={view.startMonth} endMonth={view.endMonth} disabled={unavailableDays}
    timeZone="UTC" captionLayout="dropdown" navLayout="after" reverseYears autoFocus classNames={classNames}
    onSelect={date => {
      const next = selectedDateValue(date, { min, max })
      if (next !== undefined) select(next)
    }} />
}
