import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import react from '@vitejs/plugin-react'
import { createServer } from 'vite'
import { filterPhoneCountries, foldSearchText, phoneCountryOption, phoneCountryOptions } from '../src/patients/phoneCountryOptions.ts'
import { displayPhone, phoneCountries } from '../src/patients/phoneNumbers.ts'
import { turkishHoliday, turkishHolidays, turkishHolidaysInMonth } from '../src/components/turkishHolidays.ts'
import { formatDateOnly } from '../src/components/dateOnly.ts'
import { formatHospitalDate } from '../src/appointments/model.ts'

const vite = await createServer({
  cacheDir: 'node_modules/.vite-turkish-calendar-phone',
  configFile: false, envFile: false, plugins: [react()],
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
})
after(() => vite.close())

test('fixed Turkish public holidays follow the official list and half-day eves', () => {
  const holidays = turkishHolidays(2026)
  for (const [date, name] of [
    ['2026-01-01', 'Yılbaşı'], ['2026-04-23', 'Ulusal Egemenlik ve Çocuk Bayramı'], ['2026-05-01', 'Emek ve Dayanışma Günü'],
    ['2026-05-19', 'Atatürk’ü Anma, Gençlik ve Spor Bayramı'], ['2026-07-15', 'Demokrasi ve Millî Birlik Günü'],
    ['2026-08-30', 'Zafer Bayramı'], ['2026-10-29', 'Cumhuriyet Bayramı'],
  ]) assert.ok(holidays.some(holiday => holiday.date === date && holiday.name === name && !holiday.halfDay), date)
  assert.deepEqual(turkishHoliday('2026-10-28'), { date: '2026-10-28', name: 'Cumhuriyet Bayramı Arifesi', halfDay: true })
  assert.equal(turkishHoliday('2026-10-30'), undefined)
  assert.equal(turkishHolidays(2016).some(holiday => holiday.date === '2016-07-15'), false)
})

test('religious holidays match the Diyanet calendar for recent years', () => {
  const religious = year => turkishHolidays(year).filter(holiday => /Ramazan|Kurban/.test(holiday.name))
    .map(holiday => holiday.date + (holiday.halfDay ? '½' : ''))
  assert.deepEqual(religious(2025), [
    '2025-03-29½', '2025-03-30', '2025-03-31', '2025-04-01',
    '2025-06-05½', '2025-06-06', '2025-06-07', '2025-06-08', '2025-06-09',
  ])
  assert.deepEqual(religious(2026), [
    '2026-03-19½', '2026-03-20', '2026-03-21', '2026-03-22',
    '2026-05-26½', '2026-05-27', '2026-05-28', '2026-05-29', '2026-05-30',
  ])
})

test('overlapping holidays are merged into one calendar day', () => {
  const day = turkishHolidaysInMonth(2027, 5).find(holiday => holiday.date === '2027-05-19')
  assert.equal(day.halfDay, false)
  assert.match(day.name, /Atatürk’ü Anma.*Kurban Bayramı \(4\. gün\)/)
})

test('the country picker keeps every library country, starts with international and Türkiye and searches in English, Turkish and codes', () => {
  assert.equal(phoneCountryOptions.length, phoneCountries.length + 1)
  assert.deepEqual(phoneCountryOptions.slice(0, 2).map(option => option.code), ['', 'TR'])
  assert.equal(phoneCountryOption('TR').callingCode, '90')
  assert.equal(phoneCountryOption('').label, 'International number')
  assert.equal(foldSearchText('TÜRKİYE'), 'turkiye')
  assert.deepEqual(filterPhoneCountries('türkiye').map(option => option.code), ['TR'])
  assert.deepEqual(filterPhoneCountries('TURKIYE').map(option => option.code), ['TR'])
  assert.ok(filterPhoneCountries('Almanya').some(option => option.code === 'DE'))
  assert.ok(filterPhoneCountries('germany').some(option => option.code === 'DE'))
  assert.deepEqual(filterPhoneCountries('+90').map(option => option.code), ['TR'])
  assert.deepEqual(filterPhoneCountries('44').map(option => option.code).sort(), ['GB', 'GG', 'IM', 'JE'])
  assert.ok(filterPhoneCountries('+1').length > 10)
  assert.deepEqual(filterPhoneCountries('zzzz'), [])
  assert.equal(filterPhoneCountries('  ').length, phoneCountryOptions.length)
})

test('the calendar uses the Turkish locale, a Monday start and marks holidays with names for assistive technology', async () => {
  const { DateCalendar } = await vite.ssrLoadModule('/src/components/DateCalendar.tsx')
  const markup = renderToStaticMarkup(createElement(DateCalendar, {
    value: '2026-10-29', today: '2026-10-01', min: '2026-01-01', max: '2026-12-31', select() {},
  }))
  assert.match(markup, /<th aria-label="Pazartesi"[^>]*>/)
  assert.ok(markup.indexOf('aria-label="Pazartesi"') < markup.indexOf('aria-label="Pazar"'))
  assert.match(markup, /29 Ekim 2026 Perşembe/)
  assert.match(markup, /data-day="2026-10-29"[^>]*>[^<]*<button[^>]*aria-label="[^"]*29 Ekim 2026[^"]*Cumhuriyet Bayramı, resmî tatil" title="Cumhuriyet Bayramı"/)
  assert.match(markup, /class="[^"]*hms-day--holiday[^"]*"[^>]*data-day="2026-10-29"/)
  assert.match(markup, /class="[^"]*hms-day--half-holiday[^"]*"[^>]*data-day="2026-10-28"/)
  assert.match(markup, /class="[^"]*hms-day--weekend[^"]*"[^>]*data-day="2026-10-31"/)
  assert.match(markup, /<ul class="hms-calendar-holidays" aria-label="Bu aydaki resmî tatiller">/)
  assert.match(markup, /<time dateTime="2026-10-29">29 Ekim<\/time><span>Cumhuriyet Bayramı<\/span>/)
  assert.match(markup, /<button type="button" class="hms-calendar-today">Bugün<\/button>/)

  const bounded = renderToStaticMarkup(createElement(DateCalendar, {
    value: '', today: '2026-12-12', min: '2026-12-13', select() {},
  }))
  assert.match(bounded, /<button type="button" class="hms-calendar-today" disabled="">Bugün<\/button>/)
  assert.match(bounded, /Tarih seçilmedi/)
})

test('visible dates use the Turkish day.month.year format in hospital time', () => {
  assert.equal(formatDateOnly('2026-12-14'), '14.12.2026')
  assert.equal(formatDateOnly('2000-02-29'), '29.02.2000')
  assert.equal(formatDateOnly('2026-02-30'), '2026-02-30')
  assert.equal(formatHospitalDate('2026-12-14T10:00:00+03:00'), '14.12.2026')
  // UTC gece yarısından önceki an İstanbul'da ertesi gündür.
  assert.equal(formatHospitalDate('2026-12-13T22:30:00Z'), '14.12.2026')
})

test('read-only phones are shown internationally formatted with their country flag', () => {
  assert.deepEqual(displayPhone('+905321234567'), { text: '+90 532 123 45 67', country: 'TR' })
  assert.deepEqual(displayPhone('+442079460958'), { text: '+44 20 7946 0958', country: 'GB' })
  assert.deepEqual(displayPhone('0532 legacy'), { text: '0532 legacy', country: '' })
})
