import { live } from '../i18n/language'
import { useId, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react'

// Tek simge ailesi: 24 birimlik alan, 1.75 çizgi, yuvarlak uç. Menüdeki her ekranın kendi simgesi vardır.
const person = 'M8.75 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z'
const calendar = 'M5 4.5h14a2 2 0 0 1 2 2V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6.5a2 2 0 0 1 2-2ZM8 2.5v4M16 2.5v4M3 9.5h18'
const icons = {
  home: 'M3 4h8v8H3zM7 6.3v3.4M5.3 8h3.4M14 4h7v4h-7zM14 11h7v9h-7zM3 15h8v5H3z',
  bed: 'M3 19V6M3 15.5h18M21 19v-5.5a3 3 0 0 0-3-3h-8v5M6.6 12.8a1.7 1.7 0 1 0 0-3.4 1.7 1.7 0 0 0 0 3.4Z',
  care: 'M12 20.5 4.2 12.6a4.9 4.9 0 0 1 6.9-6.9l.9.9.9-.9a4.9 4.9 0 0 1 6.9 6.9zM6.5 12H9l1.6-2.7 2.2 4.7 1.4-2h3.3',
  userPlus: 'M15 20v-1.5a4 4 0 0 0-4-4H6.5a4 4 0 0 0-4 4V20' + person + 'M19 8v6M16 11h6',
  userSearch: 'M9.5 14.5h-3a4 4 0 0 0-4 4V20' + person + 'M16 18.8a3.4 3.4 0 1 0 0-6.8 3.4 3.4 0 0 0 0 6.8ZM18.5 18l3 3',
  calendarClock: 'M20 10V6.5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2V18a2 2 0 0 0 2 2h4.5M7.5 2.5v4M15.5 2.5v4M3 9.5h13M16.8 21.5a4.7 4.7 0 1 0 0-9.4 4.7 4.7 0 0 0 0 9.4ZM16.8 14.6v2.3l1.6 1',
  calendarCheck: calendar + 'M8.5 15.2l2.3 2.3 4.7-4.5',
  calendarShift: calendar + 'M7 13h4M13.5 13H17M7 17h2.5M12 17h5',
  flask: 'M9 3h6M10.3 3v6.3L4.9 18.4A1.8 1.8 0 0 0 6.5 21h11a1.8 1.8 0 0 0 1.6-2.6L13.7 9.3V3M7.8 14.5h8.4',
  testTube: 'M7.5 3h9M9 3v14.7a3 3 0 0 0 6 0V3M9 11.5h6M12 15v2.5',
  hospital: 'M5 21V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16M2.5 21h19M12 6.3v5M9.5 8.8h5M10 21v-5h4v5',
  bedGrid: 'M3 4h8v7H3zM13 4h8v7h-8zM3 13h8v7H3zM13 13h8v7h-8zM5.2 6.6h2M15.2 6.6h2M5.2 15.6h2M15.2 15.6h2',
  clipboardCheck: 'M9 3h6v3.5H9zM15 4.7h2.5a2 2 0 0 1 2 2V19a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2V6.7a2 2 0 0 1 2-2H9M8.7 13.8l2.3 2.3 4.3-4.3',
  bedSettings: 'M3 14V4M3 11h18M21 14v-2.2a3 3 0 0 0-3-3h-7V11M3 18.5h6M13.5 18.5H21M11.2 20.7a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4Z',
  broom: 'M14.5 2.5 12 11M8.6 11h6.8l2.4 10H6.2zM10.2 21l.5-4M13.8 21l-.5-4',
  badge: 'M6 4h12a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM10 2.5v3h4v-3M12 13.3a2.3 2.3 0 1 0 0-4.6 2.3 2.3 0 0 0 0 4.6ZM8 18c.5-1.6 2-2.4 4-2.4s3.5.8 4 2.4',
  stethoscope: 'M6.2 3H4.5v5.2a4.5 4.5 0 0 0 9 0V3h-1.7M9 12.7v2.8a5 5 0 0 0 10 0V13M19 13a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z',
  users: 'M15.5 20v-1.5a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4V20' + person + 'M22 20v-1.5a4 4 0 0 0-3-3.9M16 4.2a3.5 3.5 0 0 1 0 6.7',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 7v5.2l3.4 2',
  shield: 'M12 21.5c4.6-1.6 7.5-4.7 7.5-9.5V5.5L12 2.7 4.5 5.5V12c0 4.8 2.9 7.9 7.5 9.5ZM7.8 12.2H10l1.4-3 1.9 5.4 1.4-2.4h1.6',
  medical: 'M9 3h6v6h6v6h-6v6H9v-6H3V9h6z',
  archive: 'M5 8v13h14V8M3 3h18v5H3zM10 12h4',
  signIn: 'M14 4h6v16h-6M3 12h12m-4-4 4 4-4 4',
  signOut: 'M10 4H4v16h6m11-8H9m8-4 4 4-4 4',
  back: 'm11 5-7 7 7 7M4 12h16',
  arrow: 'M4 12h16m-7-7 7 7-7 7',
  refresh: 'M20 11a8 8 0 1 0-2 6m2-12v6h-6',
  check: 'm5 12 4 4L19 6',
  sun: 'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19m0-14-1.5 1.5m-11 11L5 19M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  moon: 'M20.9 14A9 9 0 0 1 10 3.1 9 9 0 1 0 20.9 14Z',
  menu: 'M4 6h16M4 12h16M4 18h16',
  close: 'm6 6 12 12M18 6 6 18',
  chevronDown: 'm6 9.5 6 6 6-6',
  chevronLeft: 'm14.5 6-6 6 6 6',
  chevronRight: 'm9.5 6 6 6-6 6',
  staff: 'M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  search: 'm15.8 15.8 4.7 4.7M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0Z',
  expand: 'M14.5 4H20v5.5M20 4l-6.5 6.5M9.5 20H4v-5.5M4 20l6.5-6.5',
  filter: 'M3 5h18l-7 8.2V20l-4-2v-4.8z',
  download: 'M12 3v12m-5-5 5 5 5-5M4 20.5h16',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  edit: 'M4 20h4L19.5 8.5a2.1 2.1 0 0 0-3-3L5 17zM14.5 7.5l3 3',
  trash: 'M4 6.5h16M9 6.5V4h6v2.5M6 6.5 7 20h10l1-13.5M10 10.5v6M14 10.5v6',
  undo: 'M8.5 5 4 9.5 8.5 14M4 9.5h10a5.5 5.5 0 0 1 0 11h-3',
  redo: 'M15.5 5 20 9.5 15.5 14M20 9.5H10a5.5 5.5 0 0 0 0 11h3',
  cursor: 'm5 3.5 14 7.2-6 1.9-2.7 6z',
  hand: 'M7 12.5V6.8a1.6 1.6 0 0 1 3.2 0V11M10.2 11V4.9a1.6 1.6 0 0 1 3.2 0V11M13.4 11V6.2a1.6 1.6 0 0 1 3.2 0V12M16.6 9.2a1.6 1.6 0 0 1 3.2 0V15a6 6 0 0 1-6 6h-1.6a6 6 0 0 1-5-2.7L3.7 13.7a1.5 1.5 0 0 1 2.4-1.8L7 13',
  grid: 'M3 9h18M3 15h18M9 3v18M15 3v18M3 3h18v18H3z',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 11v5.5M12 7.5v.2',
  warning: 'M12 3.5 2.5 20h19zM12 10v4.5M12 17v.2',
  wrench: 'M14.7 6.3a4.2 4.2 0 0 1 5.4-.9l-2.8 2.8.4 2.1 2.1.4 1-1a4.3 4.3 0 0 1-6.3 4.4L8.3 20.3a2.1 2.1 0 0 1-3-3l6.2-6.2a4.3 4.3 0 0 1 3.2-4.8Z',
  key: 'M14.5 13a5 5 0 1 0-4.6-3L3 17v4h4v-2.5h2.5V16l1.9-1.9M16 8v.1',
  eye: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12ZM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
  save: 'M5 3.5h11L20.5 8v10.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V5a1.5 1.5 0 0 1 1.5-1.5ZM8 3.5V8h7M7.5 20.5V14h9v6.5',
  power: 'M12 3v8M6.8 6.5a7.5 7.5 0 1 0 10.4 0',
  table: 'M3 4.5h18v15H3zM3 9.5h18M9 9.5v10',
  // Kat planı düzenleyicisi
  polygon: 'M12 3.5 20.5 9.7l-3.2 10h-10.6L3.5 9.7ZM12 3.5v.1M20.5 9.7v.1M17.3 19.7v.1M6.7 19.7v.1M3.5 9.7v.1',
  square: 'M4.5 4.5h15v15h-15z',
  rotate: 'M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4v4.5H15',
  layers: 'M12 3.5 2.5 8.5 12 13.5l9.5-5zM2.5 12.5 12 17.5l9.5-5M2.5 16 12 21l9.5-5',
  magnet: 'M6 3.5V11a6 6 0 0 0 12 0V3.5h-3.5V11a2.5 2.5 0 0 1-5 0V3.5zM6 7.5h3.5M14.5 7.5H18',
  copy: 'M8.5 8.5h11v11h-11zM15.5 8.5v-4h-11v11h4',
  building: 'M4 20.5V5.5l8-2.5v17.5M12 9l8 2.5v9M2.5 20.5h19M7 8h2M7 11.5h2M7 15h2M15 14h2M15 17h2',
  tag: 'M3.5 12.2V4.5a1 1 0 0 1 1-1h7.7l8.3 8.3-8.7 8.7zM8 8v.1',
}
export type IconName = keyof typeof icons

/** Haritadaki durum simgeleri aynı simge ailesinden çizilir. */
export const iconPath = (name: IconName) => icons[name]

export function Icon({ name }: { name: IconName }) {
  return <svg className="icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
    <path d={icons[name]} />
  </svg>
}

// Yalnızca simge gösteren düğmenin adı ekran okuyucuya ve ipucuna aynı metni verir.
export function IconButton({ icon, label, className = '', variant = 'tertiary', ...props }:
  Omit<Parameters<typeof Button>[0], 'children'> & { icon: IconName; label: string }) {
  return <Button {...props} variant={variant} className={'icon-button ' + className} aria-label={label} title={label}>
    {!props.loading && <Icon name={icon} />}
  </Button>
}

// Görsel varyantlar ve bekleme göstergesi yerel button davranışını korur.
export function Button({ className = '', variant = 'primary', type = 'button', loading = false, children, ...props }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'tertiary' | 'danger'; loading?: boolean }) {
  return <button {...props} type={type} className={`button button--${variant} ${className}`}>
    {loading && <span className="button-spinner" aria-hidden="true" />}{children}
  </button>
}

export function CloseButton({ label, onClick, lang }: {
  label: string; onClick: () => void; lang?: string
}) {
  return <Button variant="tertiary" className="close-button" aria-label={label} lang={lang} onClick={onClick}>
    <Icon name="close" />
  </Button>
}

// Üretilen kimlik, alanı etiketi ve varsa hata mesajıyla ilişkilendirir.
export function TextField({ label, hint, error, id, className = '', ...props }:
  InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string; error?: string }) {
  const generatedId = useId()
  const fieldId = id ?? generatedId
  const describedBy = [props['aria-describedby'], hint ? `${fieldId}-hint` : '', error ? `${fieldId}-error` : ''].filter(Boolean).join(' ')
  return <div className="field">
    <label htmlFor={fieldId}>{label}</label>
    <input {...props} id={fieldId} className={`text-field ${className}`}
      aria-invalid={error ? true : undefined} aria-describedby={describedBy || undefined} />
    {hint && <span id={`${fieldId}-hint`} className="field-hint">{hint}</span>}
    {error && <span id={`${fieldId}-error`} className="field-error">{live(error)}</span>}
  </div>
}

// Kart ortak yüzeyi sağlar ve çağıran bileşen kendi içeriğini yerleştirir.
export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`card ${className}`}>{typeof children === 'string' ? live(children) : children}</div>
}

// Hatalar hemen duyurulur. Bilgi ve uyarı mesajları konuşmayı kesmeden okunur.
export function Alert({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'error' | 'warning' }) {
  return <div className={`alert alert--${tone}`} role={tone === 'error' ? 'alert' : 'status'}>{typeof children === 'string' ? live(children) : children}</div>
}
