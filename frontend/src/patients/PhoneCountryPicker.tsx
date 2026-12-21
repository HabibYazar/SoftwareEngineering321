import { language, t } from '../i18n'
import { hasFlag } from 'country-flag-icons'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { filterPhoneCountries, phoneCountryOption, phoneCountryOptions, type PhoneCountryOption } from './phoneCountryOptions'
import type { PhoneCountry } from './phoneNumbers'
import './phoneCountryPicker.css'

let flagStyles: Promise<unknown> | undefined

// Bayraklar (country-flag-icons) ayrı bir CSS parçası olarak ilk telefon alanında yüklenir.
// Yüklenene kadar ülke kodu yazılı yer tutucu görünür; seçim ve doğrulama bundan etkilenmez.
function loadFlagStyles() {
  flagStyles ??= import('country-flag-icons/3x2/flags.css').catch(() => { flagStyles = undefined })
}

export function CountryFlag({ code }: { code: PhoneCountry }) {
  useEffect(() => { loadFlagStyles() }, [])
  if (!code) {
    return <svg className="phone-flag phone-flag--globe" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.75" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
    </svg>
  }
  return hasFlag(code)
    ? <span className={'phone-flag flag:' + code} aria-hidden="true" />
    : <span className="phone-flag phone-flag--text" aria-hidden="true">{code}</span>
}

const regionNames = new Intl.DisplayNames(['tr'], {type:'region'})
const countryLabel = (item: PhoneCountryOption) => language === 'tr' && item.code
  ? regionNames.of(item.code) ?? item.label : t(item.label)

const optionId = (pickerId: string, option: PhoneCountryOption) => pickerId + '-option-' + (option.code || 'international')

interface PickerProps {
  id: string
  label: string
  value: PhoneCountry
  invalid?: boolean
  onChange(country: PhoneCountry): void
  /** Seçimden sonra odağın gideceği yer; verilmezse ülke düğmesine döner. */
  afterSelect?(): void
}

// Açılır liste WAI-ARIA combobox desenini izler: arama kutusu odakta kalır, etkin seçenek aria-activedescendant ile duyurulur.
export function PhoneCountryPicker({ id, label, value, invalid, onChange, afterSelect }: PickerProps) {
  const labelId = id + '-label'
  const valueId = id + '-value'
  const listId = id + '-list'
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const options = useMemo(() => filterPhoneCountries(query), [query])
  const selected = phoneCountryOption(value)
  const activeOption = options[Math.min(active, options.length - 1)]

  useEffect(() => {
    if (!open) return
    const closeOutside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', closeOutside)
    return () => document.removeEventListener('pointerdown', closeOutside)
  }, [open])

  useEffect(() => {
    if (open) list.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [open, active, options])

  function show() {
    setQuery('')
    setActive(Math.max(0, phoneCountryOptions.findIndex(option => option.code === value)))
    setOpen(true)
  }

  function close() {
    setOpen(false)
    trigger.current?.focus()
  }

  // Ülke seçildikten sonra kullanıcı doğrudan numarayı yazabilsin diye odak numara alanına geçer.
  function choose(option: PhoneCountryOption) {
    if (option.code !== value) onChange(option.code)
    setOpen(false)
    if (afterSelect) afterSelect()
    else trigger.current?.focus()
  }

  function onSearchKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    const last = options.length - 1
    if (event.key === 'ArrowDown') setActive(index => Math.min(last, index + 1))
    else if (event.key === 'ArrowUp') setActive(index => Math.max(0, index - 1))
    else if (event.key === 'PageDown') setActive(index => Math.min(last, index + 8))
    else if (event.key === 'PageUp') setActive(index => Math.max(0, index - 8))
    else if (event.key === 'Enter' && activeOption) choose(activeOption)
    else if (event.key === 'Escape') close()
    else {
      if (event.key === 'Tab') setOpen(false)
      return
    }
    event.preventDefault()
  }

  return <div className="phone-country" ref={root}>
    <label id={labelId} htmlFor={id} className="sr-only">{t(label)}</label>
    <button ref={trigger} id={id} type="button" className="phone-country-trigger"
      aria-labelledby={labelId + ' ' + valueId} aria-haspopup="listbox" aria-expanded={open}
      aria-controls={open ? listId : undefined} data-invalid={invalid ? 'true' : undefined}
      onClick={() => open ? close() : show()}
      onKeyDown={event => {
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
        event.preventDefault()
        show()
      }}>
      <CountryFlag code={selected.code} />
      <span id={valueId}>
        <span className="sr-only">{countryLabel(selected)} </span>
        <span className="phone-country-dial" aria-hidden={selected.code ? undefined : 'true'}>
          {selected.callingCode ? '+' + selected.callingCode : '+'}
        </span>
      </span>
      <svg className="phone-country-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
        aria-hidden="true" focusable="false"><path d="m6 9 6 6 6-6" /></svg>
    </button>
    {open && <div className="phone-country-popover">
      <div className="phone-country-search">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true" focusable="false">
          <path d="m16 16 4 4m-2-10a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z" />
        </svg>
        <input className="text-field" type="text" role="combobox" autoFocus autoComplete="off" spellCheck={false}
          aria-label={t("Search countries or calling codes")} aria-autocomplete="list" aria-expanded="true"
          aria-controls={listId} aria-activedescendant={activeOption ? optionId(id, activeOption) : undefined}
          placeholder={t("Search country or +code")} value={query}
          onChange={event => { setQuery(event.currentTarget.value); setActive(0) }} onKeyDown={onSearchKeyDown} />
      </div>
      <ul ref={list} id={listId} role="listbox" aria-label={t(label)} className="phone-country-list">
        {options.map((option, index) => <li key={option.code || 'international'} id={optionId(id, option)} role="option"
          aria-selected={option.code === value} data-active={option === activeOption ? 'true' : undefined}
          onPointerMove={() => setActive(index)} onPointerDown={event => event.preventDefault()} onClick={() => choose(option)}>
          <CountryFlag code={option.code} />
          <span className="phone-country-name">{countryLabel(option)}</span>
          <span className="phone-country-dial">{option.callingCode && '+' + option.callingCode}</span>
        </li>)}
      </ul>
      {!options.length && <p className="phone-country-empty" role="status">{t("No country or calling code matches “")}{query.trim()}”.</p>}
    </div>}
  </div>
}
