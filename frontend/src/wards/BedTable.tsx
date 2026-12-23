import { t } from '../i18n/language'
import { useMemo, useState, type ReactNode } from 'react'
import { Pagination, SortHeader, useTable, type Sort } from '../components/DataTable'
import { Icon } from '../components/ui'
import { BedStatusLabel } from '../facility/MapDetails'
import { SelectField } from '../sprintWorkflows/ui'
import { bedStatusLabels, type BedStatus, type InventoryBed } from './inventory'

type Column = 'label' | 'ward' | 'room' | 'status'
export type BedRow = InventoryBed & { wardId: string; wardName: string }
export const bedRows = (wards: { id: string; name: string; beds: InventoryBed[] }[]): BedRow[] =>
  wards.flatMap(ward => ward.beds.map(bed => ({ ...bed, wardId: ward.id, wardName: ward.name })))

const read = (row: BedRow, column: Column) => column === 'label' ? row.label : column === 'ward' ? row.wardName
  : column === 'room' ? row.room ?? null : t(bedStatusLabels[row.status])
const first: Sort<Column> = { column: 'ward', descending: false }

// Haritanın tablo karşılığı: her yatak metin olarak da bulunur, aranır ve sıralanır.
export function BedTable({ beds, title = t('Beds'), toolbar, actions }: {
  beds: BedRow[]; title?: string; toolbar?: ReactNode; actions?: (bed: BedRow) => ReactNode
}) {
  const [text, setText] = useState('')
  const [status, setStatus] = useState<BedStatus | ''>('')
  const rows = useMemo(() => {
    const query = text.trim().toLocaleLowerCase('tr-TR')
    return beds.filter(bed => (!status || bed.status === status)
      && (!query || [bed.label, bed.wardName, bed.room ?? ''].some(value => value.toLocaleLowerCase('tr-TR').includes(query))))
  }, [beds, text, status])
  const table = useTable(rows, first, read)
  return <section className="table-card" aria-labelledby="bed-table">
    <div className="table-toolbar">
      <h2 id="bed-table">{title}</h2>
      <label className="search-field"><span className="sr-only">{t('Search beds')}</span><Icon name="search" />
        <input className="text-field" type="search" placeholder={t('Bed, room or ward')} value={text} onChange={event => setText(event.target.value)} /></label>
      <SelectField label={t('Status')} value={status} onChange={event => setStatus(event.target.value as BedStatus | '')}>
        <option value="">{t('All statuses')}</option>
        {(Object.keys(bedStatusLabels) as BedStatus[]).map(key => <option key={key} value={key}>{t(bedStatusLabels[key])}</option>)}
      </SelectField>
      {toolbar}
    </div>
    <div className="table-scroll" role="region" aria-labelledby="bed-table" tabIndex={0}>
      <table className="data-table"><thead><tr>
        <SortHeader column="label" sort={table.sort} onSort={table.setSort}>{t('Bed')}</SortHeader>
        <SortHeader column="room" sort={table.sort} onSort={table.setSort}>{t('Room')}</SortHeader>
        <SortHeader column="ward" sort={table.sort} onSort={table.setSort}>{t('Ward')}</SortHeader>
        <SortHeader column="status" sort={table.sort} onSort={table.setSort}>{t('Status')}</SortHeader>
        <th scope="col">{t('Reason')}</th>{actions && <th scope="col">{t('Actions')}</th>}
      </tr></thead><tbody>{table.rows.map(bed => <tr key={bed.id}>
        <th scope="row">{bed.label}</th><td>{bed.room ?? '–'}</td><td>{bed.wardName}</td>
        <td><BedStatusLabel status={bed.status} /></td><td>{bed.reason ?? '–'}</td>{actions && <td>{actions(bed)}</td>}
      </tr>)}</tbody></table>
      {!rows.length && <p className="table-empty" role="status">{t('No beds match.')}</p>}
    </div>
    {rows.length > 10 && <Pagination {...table.pagination} />}
  </section>
}
