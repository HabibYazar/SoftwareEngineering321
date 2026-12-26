import { t } from '../i18n/language.ts'
import type { DateRange } from '../components/dateRange.ts'

export interface BedCounts {
  total: number; available: number; occupied: number; cleaning: number; outOfService: number; occupancyRate: number | null
}
/** US-16 (#361): Waiting and No-Show are counted on their own and are part of the total. */
export interface StatusTotals { total: number; scheduled: number; waiting: number; inExamination: number; completed: number; cancelled: number; noShow: number }
export type AlertSeverity = 'CRITICAL' | 'WARNING' | 'INFO'
export type Coverage = number[]

export interface Dashboard {
  from: string; to: string; today: string; generatedAt: string
  patients: { total: number; registered: number } | null
  appointments: {
    scope: 'ALL' | 'OWN'; today: StatusTotals; range: StatusTotals; daily: (StatusTotals & { date: string })[]
    departments: (StatusTotals & { departmentId: string | null; department: string | null })[]
  } | null
  admissions: {
    current: number; admitted: number; discharged: number
    daily: { date: string; admissions: number; discharges: number; inpatients: number }[]
  } | null
  beds: BedCounts | null
  staff: {
    activeDoctors: number; onDuty: number; available: number; busy: number; onCall: number; offDuty: number
    departments: { departmentId: string | null; department: string | null; available: number; busy: number; onCall: number; offDuty: number }[]
    coverage: Coverage
  } | null
  laboratory: {
    pending: number; completed: number; flags: { low: number; normal: number; high: number }
    daily: { date: string; pending: number; completed: number }[]
  } | null
  alerts: { code: string; severity: AlertSeverity; subject: string | null; count: number }[]
}

export type Availability = 'AVAILABLE' | 'BUSY' | 'ON_CALL' | 'OFF_DUTY'
export interface DoctorActivity {
  id: string; displayName: string; departmentId: string | null; department: string | null; specialty: string | null
  availability: Availability; dutyUntil: string | null; nextDutyAt: string | null
  scheduledMinutes: number; weeklyAverageMinutes: number
  shiftCount: number; dayShiftCount: number; nightShiftCount: number; onCallShiftCount: number
  shiftMinutes: number[]; averageShiftMinutes: number | null
  appointments: StatusTotals; dailyMinutes: number[]; dailyAppointments: number[]; coverage: Coverage
}
export interface StaffActivity { from: string; to: string; generatedAt: string; dates: string[]; doctors: DoctorActivity[] }

export interface BedCapacity {
  from: string; to: string; generatedAt: string; totals: BedCounts
  wards: { id: string; name: string; departmentId: string | null; department: string | null; floors: string[]; beds: BedCounts }[]
  departments: { id: string | null; name: string | null; beds: BedCounts }[]
  floors: { id: string | null; building: string | null; name: string | null; level: number | null; beds: BedCounts }[]
  rooms: { id: string; number: string; wardId: string; floorId: string; beds: BedCounts }[]
  trend: { date: string; occupied: number; beds: number; occupancyRate: number | null; admissions: number; discharges: number
    wards: { wardId: string; occupied: number; beds: number }[] }[]
  alerts: { code: string; severity: AlertSeverity; wardId: string; wardName: string; count: number }[]
}

export interface AnalyticsService {
  dashboard(range: DateRange, signal: AbortSignal): Promise<Dashboard>
  staffActivity(range: DateRange, signal: AbortSignal): Promise<StaffActivity>
  bedCapacity(range: DateRange, signal: AbortSignal): Promise<BedCapacity>
}

export const noDepartment = 'No department'

export const availabilityLabels: Record<Availability, string> = {
  AVAILABLE: 'Available', BUSY: 'In Examination', ON_CALL: 'On Call', OFF_DUTY: 'Off Duty',
}
export const availabilityColors: Record<Availability, string> = {
  AVAILABLE: 'var(--status-available)', BUSY: 'var(--status-active)', ON_CALL: 'var(--status-scheduled)', OFF_DUTY: 'var(--status-cancelled)',
}
export const availabilityKeys = Object.keys(availabilityLabels) as Availability[]

export const appointmentStatuses = [
  { key: 'completed', label: 'Completed', color: 'var(--status-completed)' },
  { key: 'inExamination', label: 'In Examination', color: 'var(--status-active)' },
  { key: 'waiting', label: 'Waiting', color: 'var(--status-cleaning)' },
  { key: 'scheduled', label: 'Scheduled', color: 'var(--status-scheduled)' },
  { key: 'noShow', label: 'No-show', color: 'var(--status-occupied)' },
  { key: 'cancelled', label: 'Cancelled', color: 'var(--status-cancelled)' },
] as const satisfies readonly { key: keyof StatusTotals; label: string; color: string }[]

// Kırmızı ve yeşil dilimler arasında sarı durur; renk körlüğünde de ayrılır.
export const bedStates = [
  { key: 'occupied', status: 'OCCUPIED', label: 'Occupied', color: 'var(--status-occupied)' },
  { key: 'cleaning', status: 'CLEANING', label: 'Cleaning', color: 'var(--status-cleaning)' },
  { key: 'available', status: 'AVAILABLE', label: 'Available|bed', color: 'var(--status-available)' },
  { key: 'outOfService', status: 'OUT_OF_SERVICE', label: 'Out of Service', color: 'var(--status-maintenance)' },
] as const satisfies readonly { key: keyof BedCounts; status: string; label: string; color: string }[]

/** Ekranda t() ile gösterilir. */
export const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
export const twoHourBlocks = Array.from({ length: 12 }, (_, index) => String(index * 2).padStart(2, '0') + ':00')

const beds = (count: number) => count === 1 ? t('1 bed') : t('{0} beds', count)
export function alertText(code: string, subject: string | null, count: number) {
  const place = subject ?? t('Hospital')
  switch (code) {
    case 'WARD_FULL': return t('{0} has no available bed', place)
    case 'WARD_NEARLY_FULL': return t('{0} has only {1} left', place, beds(count))
    case 'CLEANING_DELAYED': return t('{0}: {1} waiting over 2 hours for cleaning', place, beds(count))
    case 'BEDS_OUT_OF_SERVICE': return t('{0}: {1} out of service', place, beds(count))
    case 'LAB_RESULTS_DELAYED': return (count === 1 ? t('{0} laboratory request waiting over 24 hours', count) : t('{0} laboratory requests waiting over 24 hours', count))
    case 'NO_DOCTOR_ON_DUTY': return subject ? t('{0} has no doctor on duty', subject) : t('No doctor is on duty')
    case 'APPOINTMENTS_NOT_STARTED': return (count === 1 ? t('{0} appointment past the start time and not started', count) : t('{0} appointments past the start time and not started', count))
    default: return `${place}: ${count}`
  }
}
export const severityLabels: Record<AlertSeverity, string> = { CRITICAL: 'Critical', WARNING: 'Warning', INFO: 'Information' }

/** Görevde olma payı (0–100) ile hekim sayısını, iki saatlik dilim başına ortalama hekim sayısına çevirir. */
export function combinedCoverage(doctors: Pick<DoctorActivity, 'coverage'>[]): Coverage {
  return Array.from({ length: 84 }, (_, index) => doctors.reduce((sum, doctor) => sum + doctor.coverage[index], 0) / 100)
}

/** Seçilen servislerin toplamı. Oran sunucudakiyle aynı tanımdır: dolu yatak ÷ hizmet dışı olanlar dahil tüm yataklar. */
export function sumBeds(items: BedCounts[]): BedCounts {
  const sum = { total: 0, available: 0, occupied: 0, cleaning: 0, outOfService: 0 }
  for (const item of items) for (const key of Object.keys(sum) as (keyof typeof sum)[]) sum[key] += item[key]
  return { ...sum, occupancyRate: sum.total ? Math.round(1000 * sum.occupied / sum.total) / 10 : null }
}

export interface OccupancyDay { date: string; occupied: number; beds: number; rate: number | null }

/** Servis seçilmediyse hastane toplamı, seçildiyse yalnızca o servislerin gün gün doluluğu. */
export function occupancyTrend(capacity: Pick<BedCapacity, 'trend'>, wardIds: ReadonlySet<string> | null): OccupancyDay[] {
  return capacity.trend.map(day => {
    const wards = wardIds && day.wards.filter(ward => wardIds.has(ward.wardId))
    const occupied = wards ? wards.reduce((sum, ward) => sum + ward.occupied, 0) : day.occupied
    const beds = wards ? wards.reduce((sum, ward) => sum + ward.beds, 0) : day.beds
    return { date: day.date, occupied, beds, rate: beds ? Math.round(1000 * occupied / beds) / 10 : null }
  })
}

export type ShiftFilter = '' | 'NOW' | 'UPCOMING' | 'NONE'
export const shiftFilterLabels: Record<Exclude<ShiftFilter, ''>, string> = { NOW: 'On shift now', UPCOMING: 'Next shift planned', NONE: 'No shift planned' }
export interface DoctorFilters { text: string; department: string; specialty: string; availability: Availability | ''; shift: ShiftFilter }
export const noDoctorFilters: DoctorFilters = { text: '', department: '', specialty: '', availability: '', shift: '' }
export const noSpecialty = 'Not specified'

const matchesShift = (doctor: DoctorActivity, shift: ShiftFilter) => !shift || (shift === 'NOW' ? doctor.dutyUntil !== null
  : shift === 'UPCOMING' ? doctor.nextDutyAt !== null : doctor.dutyUntil === null && doctor.nextDutyAt === null)

/** Liste ve bütün grafikler aynı süzülmüş hekim kümesini kullanır. */
export function filterDoctors(doctors: DoctorActivity[], filters: DoctorFilters) {
  const words = filters.text.trim().toLocaleLowerCase('tr-TR').split(/\s+/).filter(Boolean)
  return doctors.filter(doctor => (!filters.department || (doctor.department ?? noDepartment) === filters.department)
    && (!filters.specialty || (doctor.specialty ?? noSpecialty) === filters.specialty)
    && (!filters.availability || doctor.availability === filters.availability) && matchesShift(doctor, filters.shift)
    && words.every(word => doctor.displayName.toLocaleLowerCase('tr-TR').includes(word)))
}

/** The chart shows every appointment, but the server orders departments without the cancelled ones. Equal totals go by name. */
export const byWorkload = <T extends { departmentId: string | null; department: string | null; total: number }>(departments: readonly T[]) =>
  [...departments].sort((a, b) => b.total - a.total || (a.department ?? '').localeCompare(b.department ?? '', 'tr')
    || (a.departmentId ?? '').localeCompare(b.departmentId ?? ''))

/** Gruplar ada göre toplanır; en büyük grup başta gelir. */
export function groupDoctors(doctors: DoctorActivity[], name: (doctor: DoctorActivity) => string) {
  const groups = new Map<string, DoctorActivity[]>()
  for (const doctor of doctors) groups.set(name(doctor), [...groups.get(name(doctor)) ?? [], doctor])
  return [...groups].map(([label, members]) => ({ label, members })).sort((a, b) => b.members.length - a.members.length || a.label.localeCompare(b.label, 'tr'))
}

export const byDay = (doctors: DoctorActivity[], key: 'dailyMinutes' | 'dailyAppointments', days: number) =>
  Array.from({ length: days }, (_, index) => doctors.reduce((sum, doctor) => sum + doctor[key][index], 0))
