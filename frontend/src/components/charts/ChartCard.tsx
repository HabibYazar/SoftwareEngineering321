import { lower, t } from '../../i18n/language'
import { useState, type CSSProperties, type ReactNode } from 'react'
import { Dialog } from '../Dialog'
import { Button, Icon, IconButton, type IconName } from '../ui'
import './charts.css'

export interface LegendItem { key: string; label: string; color: string }
export interface ChartTable { head: string[]; rows: (string | number)[][] }
interface View { expanded: boolean; hidden: ReadonlySet<string>; toggle: (key: string) => void }

// Küçük ve büyütülmüş grafik aynı çizim fonksiyonunu, aynı veriyi ve aynı gizli seri kümesini kullanır.
// Tarih aralığı ve filtreler sayfadadır; kart bunları `filters` ile büyütülmüş görünümde de gösterir.
export function ChartCard({ title, description, legend, table, filters, footer, className = '', children }: {
  title: string; description?: string; legend?: LegendItem[]; table?: ChartTable; filters?: ReactNode; footer?: ReactNode
  className?: string; children: (view: View) => ReactNode
}) {
  const [expanded, setExpanded] = useState(false)
  const [asTable, setAsTable] = useState(false)
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set())
  function toggle(key: string) {
    setHidden(previous => {
      const next = new Set(previous)
      if (!next.delete(key)) next.add(key)
      // Son görünen seri gizlenemez; boş grafik bilgi taşımaz.
      return legend && next.size >= legend.length ? previous : next
    })
  }
  const legendView = legend && legend.length > 1 && <ul className="chart-legend" aria-label={t('{0} legend', title)}>
    {legend.map(item => <li key={item.key}>
      <button type="button" aria-pressed={!hidden.has(item.key)} title={(hidden.has(item.key) ? t('Show {0}', lower(t(item.label))) : t('Hide {0}', lower(t(item.label))))}
        onClick={() => toggle(item.key)}>
        <span className="chart-swatch" style={{ '--swatch': item.color } as CSSProperties} />{t(item.label)}
      </button>
    </li>)}
  </ul>

  return <section className={'chart-card ' + className} aria-label={title}>
    <header className="chart-heading">
      <div><h2>{title}</h2>{description && <p>{description}</p>}</div>
      <IconButton icon="expand" label={t('Expand {0}', title)} aria-haspopup="dialog" onClick={() => setExpanded(true)} />
    </header>
    <div className="chart-body">{children({ expanded: false, hidden, toggle })}</div>
    {legendView}
    {footer}
    {expanded && <Dialog title={title} description={description} className="chart-dialog" onClose={() => setExpanded(false)}>
      {(filters || table) && <div className="chart-dialog-tools">
        <div>{filters}</div>
        {table && <Button variant="secondary" className="button--compact" aria-pressed={asTable} onClick={() => setAsTable(previous => !previous)}>
          <Icon name="table" />{asTable ? ' ' + t('View chart') : ' ' + t('View as table')}</Button>}
      </div>}
      {asTable && table ? <div className="chart-table" role="region" aria-label={t('{0} data', title)} tabIndex={0}>
        <table className="data-table"><thead><tr>{table.head.map(cell => <th key={cell} scope="col">{t(cell)}</th>)}</tr></thead>
          <tbody>{table.rows.map((row, index) => <tr key={index}>{row.map((cell, column) => column === 0
            ? <th key={column} scope="row">{cell}</th> : <td key={column}>{cell}</td>)}</tr>)}</tbody></table>
      </div> : <div className="chart-body">{children({ expanded: true, hidden, toggle })}</div>}
      {!asTable && legendView}
      {footer}
    </Dialog>}
  </section>
}

export function Kpi({ label, value, unit, detail, icon, status, href, aside }: {
  label: string; value: ReactNode; unit?: string; detail?: ReactNode; icon?: IconName; status?: string; href?: string; aside?: ReactNode
}) {
  const content = <>
    <span className="kpi-label">{label}</span>
    <span className="kpi-value">{value}{unit && <small> {unit}</small>}</span>
    {detail && <span className="kpi-detail">{detail}</span>}
    {(aside || icon) && <span className="kpi-aside">{aside ?? <Icon name={icon!} />}</span>}
  </>
  const style = status ? { '--swatch': status } as CSSProperties : undefined
  return href ? <a className="kpi" href={'#' + href} data-status={status && true} style={style}>{content}</a>
    : <div className="kpi" data-status={status && true} style={style}>{content}</div>
}
