import { locale, t } from '../i18n/language'
import { useEffect, useId, useMemo, useState, type ReactNode } from 'react'
import { Icon, IconButton } from './ui'
import './dataTable.css'

export interface Sort<K extends string = string> { column: K; descending: boolean }
export const pageSizes = [10, 20, 50, 100] as const

export function SortHeader<K extends string>({ column, sort, onSort, align, children }: {
  column: K; sort: Sort<K>; onSort: (sort: Sort<K>) => void; align?: 'end'; children: ReactNode
}) {
  const active = sort.column === column
  return <th scope="col" data-align={align} aria-sort={active ? sort.descending ? 'descending' : 'ascending' : 'none'}>
    <button type="button" className="sort-button" data-active={active || undefined}
      onClick={() => onSort({ column, descending: active ? !sort.descending : false })}>
      {children}<span data-descending={active && sort.descending || undefined}><Icon name="chevronDown" /></span>
    </button>
  </th>
}

export function Pagination({ page, size, total, sizes = pageSizes, busy, onChange }: {
  page: number; size: number; total: number; sizes?: readonly number[]; busy?: boolean; onChange: (page: number, size: number) => void
}) {
  const id = useId()
  const pages = Math.max(1, Math.ceil(total / size))
  const first = total === 0 ? 0 : page * size + 1
  return <nav className="pagination" aria-label={t('Table pages')}>
    <span role="status">{t('{0}–{1} of {2}', first, Math.min(total, (page + 1) * size), total.toLocaleString(locale()))}</span>
    <label htmlFor={id}>{t('Rows per page')}</label>
    <select id={id} className="text-field" value={size} onChange={event => onChange(0, Number(event.target.value))}>
      {sizes.map(option => <option key={option}>{option}</option>)}
    </select>
    <IconButton icon="chevronLeft" label={t('Previous page')} variant="secondary" disabled={busy || page === 0} onClick={() => onChange(page - 1, size)} />
    <span>{t('Page {0} of {1}', page + 1, pages)}</span>
    <IconButton icon="chevronRight" label={t('Next page')} variant="secondary" disabled={busy || page + 1 >= pages} onClick={() => onChange(page + 1, size)} />
  </nav>
}

// Tamamı yüklenmiş liste: sıralama ve sayfalama tarayıcıda yapılır, filtre değişince ilk sayfaya dönülür.
export function useTable<T, K extends string>(rows: T[], initial: Sort<K>, value: (row: T, column: K) => string | number | null, initialSize = 10) {
  const [sort, setSort] = useState(initial)
  const [page, setPage] = useState(0)
  const [size, setSize] = useState(initialSize)
  const sorted = useMemo(() => {
    const direction = sort.descending ? -1 : 1
    return [...rows].sort((a, b) => {
      const first = value(a, sort.column)
      const second = value(b, sort.column)
      if (first === null || second === null) return first === second ? 0 : first === null ? 1 : -1
      return direction * (typeof first === 'number' && typeof second === 'number' ? first - second : String(first).localeCompare(String(second), 'tr'))
    })
  }, [rows, sort, value])
  const last = Math.max(0, Math.ceil(rows.length / size) - 1)
  const current = Math.min(page, last)
  useEffect(() => { setPage(previous => Math.min(previous, last)) }, [last])
  return {
    sort, setSort: (next: Sort<K>) => { setSort(next); setPage(0) },
    rows: sorted.slice(current * size, (current + 1) * size),
    pagination: { page: current, size, total: rows.length, onChange: (next: number, nextSize: number) => { setPage(next); setSize(nextSize) } },
  }
}
