// Türkiye'deki resmî tatiller (2429 sayılı Kanun). Tarihler saat diliminden bağımsız "YYYY-MM-DD" metinleridir.
export interface TurkishHoliday {
  date: string
  name: string
  /** Arife günleri saat 13.00'ten sonra tatildir. */
  halfDay: boolean
}

const fixedHolidays: Array<[monthDay: string, name: string, halfDay?: boolean, since?: number]> = [
  ['01-01', 'Yılbaşı'],
  ['04-23', 'Ulusal Egemenlik ve Çocuk Bayramı'],
  ['05-01', 'Emek ve Dayanışma Günü', false, 2009],
  ['05-19', 'Atatürk’ü Anma, Gençlik ve Spor Bayramı'],
  ['07-15', 'Demokrasi ve Millî Birlik Günü', false, 2017],
  ['08-30', 'Zafer Bayramı'],
  ['10-28', 'Cumhuriyet Bayramı Arifesi', true],
  ['10-29', 'Cumhuriyet Bayramı'],
]

/** Tatilin sözlükteki İngilizce adı; ekranda t() ile gösterilir. */
export const holidayNames: Record<string, string> = {
  'Yılbaşı': 'New Year’s Day', 'Ulusal Egemenlik ve Çocuk Bayramı': 'National Sovereignty and Children’s Day',
  'Emek ve Dayanışma Günü': 'Labour and Solidarity Day', 'Atatürk’ü Anma, Gençlik ve Spor Bayramı': 'Commemoration of Atatürk, Youth and Sports Day',
  'Demokrasi ve Millî Birlik Günü': 'Democracy and National Unity Day', 'Zafer Bayramı': 'Victory Day', 'Cumhuriyet Bayramı': 'Republic Day',
  'Ramazan Bayramı': 'Ramadan Feast', 'Kurban Bayramı': 'Feast of the Sacrifice',
}

const pad = (value: number) => String(value).padStart(2, '0')
const isoDay = (date: Date) => date.getUTCFullYear() + '-' + pad(date.getUTCMonth() + 1) + '-' + pad(date.getUTCDate())
const dayMs = 86_400_000

// Dini bayramlar Hicri takvime göre her yıl kayar. Tarayıcının yerleşik Umm al-Qura takvimi kullanılır;
// 2024-2026 için Diyanet'in ilan ettiği Ramazan ve Kurban Bayramı tarihleriyle birebir aynıdır.
// Takvimi desteklemeyen ortamlarda yalnızca sabit tatiller gösterilir.
function hijriFormatter() {
  try {
    const formatter = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', {
      timeZone: 'UTC', month: 'numeric', day: 'numeric',
    })
    return formatter.resolvedOptions().calendar === 'islamic-umalqura' ? formatter : undefined
  } catch {
    return undefined
  }
}

function religiousHolidays(year: number, formatter: Intl.DateTimeFormat): TurkishHoliday[] {
  const holidays: TurkishHoliday[] = []
  const add = (start: number, name: string, days: number) => {
    holidays.push({ date: isoDay(new Date(start - dayMs)), name: name + ' Arifesi', halfDay: true })
    for (let index = 0; index < days; index += 1) {
      holidays.push({ date: isoDay(new Date(start + index * dayMs)), name: name + ' (' + (index + 1) + '. gün)', halfDay: false })
    }
  }
  // Yıl sınırındaki bayramlar da yakalanır: önceki yılın son haftası ile sonraki yılın ilk haftası taranır.
  const first = Date.UTC(year, 0, 1) - 7 * dayMs
  const last = Date.UTC(year, 11, 31) + 7 * dayMs
  for (let time = first; time <= last; time += dayMs) {
    const parts = formatter.formatToParts(new Date(time))
    const month = parts.find(part => part.type === 'month')?.value
    const day = parts.find(part => part.type === 'day')?.value
    if (month === '10' && day === '1') add(time, 'Ramazan Bayramı', 3)
    if (month === '12' && day === '10') add(time, 'Kurban Bayramı', 4)
  }
  return holidays.filter(holiday => holiday.date.startsWith(String(year).padStart(4, '0') + '-'))
}

const cache = new Map<number, TurkishHoliday[]>()

export function turkishHolidays(year: number): TurkishHoliday[] {
  const cached = cache.get(year)
  if (cached) return cached
  const fixed = fixedHolidays
    .filter(([, , , since]) => !since || year >= since)
    .map(([monthDay, name, halfDay]) => ({ date: String(year).padStart(4, '0') + '-' + monthDay, name, halfDay: halfDay ?? false }))
  const formatter = year >= 1938 && year <= 2076 ? hijriFormatter() : undefined
  const holidays = [...fixed, ...(formatter ? religiousHolidays(year, formatter) : [])]
    .sort((a, b) => a.date.localeCompare(b.date) || Number(a.halfDay) - Number(b.halfDay))
  cache.set(year, holidays)
  return holidays
}

/** Aynı güne denk gelen tatiller (ör. bayram ile 1 Mayıs) tek satırda birleştirilir. */
export function turkishHolidaysInMonth(year: number, month: number): TurkishHoliday[] {
  const prefix = String(year).padStart(4, '0') + '-' + pad(month) + '-'
  const merged = new Map<string, TurkishHoliday>()
  for (const holiday of turkishHolidays(year)) {
    if (!holiday.date.startsWith(prefix)) continue
    const existing = merged.get(holiday.date)
    merged.set(holiday.date, existing
      ? { date: holiday.date, name: existing.name + ' · ' + holiday.name, halfDay: existing.halfDay && holiday.halfDay }
      : holiday)
  }
  return [...merged.values()]
}

export function turkishHoliday(date: string): TurkishHoliday | undefined {
  const year = Number(date.slice(0, 4))
  return Number.isInteger(year) ? turkishHolidaysInMonth(year, Number(date.slice(5, 7))).find(holiday => holiday.date === date) : undefined
}
