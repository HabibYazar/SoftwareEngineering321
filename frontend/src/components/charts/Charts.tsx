import { language, lower, t } from '../../i18n/language'
import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { arcPath, donutArcs, labelIndexes, niceScale, type FiveNumbers } from './scale'
import './charts.css'

export interface Series { key: string; label: string; color: string; values: (number | null)[] }

const numbers = { en: new Intl.NumberFormat('en', { maximumFractionDigits: 1 }), tr: new Intl.NumberFormat('tr', { maximumFractionDigits: 1 }) }
export const formatNumber = (value: number) => numbers[language()].format(value)
export const formatPercent = (value: number) => t('{0}%', numbers[language()].format(value))
export const formatRate = (value: number | null) => value === null ? '–' : formatPercent(value)
const swatch = (color: string) => ({ '--swatch': color }) as CSSProperties

// Grafik kapsayıcısının gerçek ölçüsü: aynı bileşen küçük kartta ve büyütülmüş görünümde net çizilir.
function useSize() {
  const element = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const target = element.current
    if (!target) return
    const measure = () => setSize(previous => {
      const { clientWidth: width, clientHeight: height } = target
      return previous.width === width && previous.height === height ? previous : { width, height }
    })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(target)
    return () => observer.disconnect()
  }, [])
  return { element, ...size }
}

function Tooltip({ x, y, width, height, title, rows }: {
  x: number; y: number; width: number; height: number; title: string
  rows: { label: string; value: string; color?: string }[]
}) {
  const box = useRef<HTMLDivElement>(null)
  const [offset, setOffset] = useState<{ left: number; top: number } | null>(null)
  // İpucu kapsayıcının dışına taşmaz; imlecin üstüne binmemesi için yana kayar.
  useLayoutEffect(() => {
    const element = box.current
    if (!element) return
    const left = x + 12 + element.offsetWidth <= width ? x + 12 : Math.max(0, x - 12 - element.offsetWidth)
    const top = Math.max(0, Math.min(y - element.offsetHeight / 2, height - element.offsetHeight))
    setOffset({ left, top })
  }, [x, y, width, height, title, rows.length])
  return <div ref={box} className="chart-tooltip" role="status" style={{ transform: `translate(${offset?.left ?? x}px, ${offset?.top ?? y}px)`, visibility: offset ? 'visible' : 'hidden' }}>
    <strong>{title}</strong>
    <dl>{rows.map(row => <div key={row.label}>
      {row.color && <span className="chart-swatch" style={swatch(row.color)} />}<dt>{row.label}</dt><dd>{row.value}</dd>
    </div>)}</dl>
  </div>
}

export function ChartEmpty({ children = t('No data for this period.') }: { children?: ReactNode }) {
  return <p className="chart-empty">{children}</p>
}

// Ok tuşları noktalar arasında gezer; Escape ipucunu kapatır ama büyütülmüş görünümü kapatmaz.
function useCursor(count: number) {
  const [index, setIndex] = useState<number | null>(null)
  const active = index !== null && index < count ? index : null
  function onKeyDown(event: KeyboardEvent) {
    const next = event.key === 'ArrowRight' ? (active ?? -1) + 1 : event.key === 'ArrowLeft' ? (active ?? count) - 1
      : event.key === 'Home' ? 0 : event.key === 'End' ? count - 1 : null
    if (next !== null) {
      event.preventDefault()
      setIndex(Math.max(0, Math.min(count - 1, next)))
    } else if (event.key === 'Escape' && active !== null) {
      event.preventDefault()
      event.stopPropagation()
      setIndex(null)
    }
  }
  return { index: active, setIndex, onKeyDown, clear: () => setIndex(null) }
}

interface AxisProps {
  label: string
  categories: string[]
  titles?: string[]
  series: Series[]
  format?: (value: number) => string
  integer?: boolean
}

function plotArea(width: number, height: number, longestTick: number) {
  const left = Math.max(22, longestTick * 6.2 + 8)
  return { left, right: 10, top: 8, bottom: 20, inner: Math.max(0, width - left - 10), depth: Math.max(0, height - 28) }
}

// Zaman serisi: bir veya birkaç çizgi, isteğe bağlı alan dolgusu.
export function LineChart({ label, categories, titles = categories, series, format = formatNumber, integer = true, area = false, max }: AxisProps & {
  area?: boolean; max?: number
}) {
  const { element, width, height } = useSize()
  const cursor = useCursor(categories.length)
  const largest = max ?? Math.max(0, ...series.flatMap(line => line.values.map(value => value ?? 0)))
  const scale = niceScale(largest, height < 130 ? 2 : height < 260 ? 3 : 5, integer)
  const box = plotArea(width, height, Math.max(...scale.ticks.map(tick => format(tick).length)))
  const x = (index: number) => box.left + (categories.length > 1 ? index / (categories.length - 1) * box.inner : box.inner / 2)
  const y = (value: number) => box.top + box.depth - value / scale.max * box.depth
  const path = (line: Series) => line.values.map((value, index) => value === null ? '' :
    (index > 0 && line.values[index - 1] !== null ? 'L' : 'M') + x(index).toFixed(1) + ' ' + y(value).toFixed(1)).join('')
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const left = event.clientX - event.currentTarget.getBoundingClientRect().left
    cursor.setIndex(Math.max(0, Math.min(categories.length - 1, Math.round((left - box.left) / Math.max(1, box.inner) * (categories.length - 1)))))
  }
  const longest = Math.max(1, ...categories.map(category => category.length))
  const labels = labelIndexes(categories.length, box.inner / (longest * 6.2 + 14))
  const at = cursor.index

  return <div ref={element} className="chart-plot" role="group" tabIndex={0} aria-label={t('{0}. Use the arrow keys to read values.', label)}
    onPointerMove={move} onPointerLeave={cursor.clear} onKeyDown={cursor.onKeyDown} onBlur={cursor.clear}>
    {width > 0 && height > 0 && <svg width={width} height={height} aria-hidden="true">
      {scale.ticks.map(tick => <g key={tick}>
        <line className={tick ? 'chart-grid' : 'chart-axis'} x1={box.left} x2={width - box.right} y1={y(tick)} y2={y(tick)} />
        <text x={box.left - 6} y={y(tick) + 3.5} textAnchor="end">{format(tick)}</text>
      </g>)}
      {labels.map(index => <text key={index} x={x(index)} y={height - 5}
        textAnchor={index === 0 && categories.length > 1 ? 'start' : index === categories.length - 1 && categories.length > 1 ? 'end' : 'middle'}>{categories[index]}</text>)}
      {area && series.map(line => <path key={line.key} d={path(line) + `L${x(categories.length - 1)} ${y(0)}L${x(0)} ${y(0)}Z`} fill={line.color} opacity={0.12} />)}
      {at !== null && <line className="chart-cross" x1={x(at)} x2={x(at)} y1={box.top} y2={box.top + box.depth} />}
      {series.map(line => <path key={line.key} className="chart-line" d={path(line)} stroke={line.color} />)}
      {series.map(line => {
        const index = at ?? line.values.reduce((last: number, value, position) => value === null ? last : position, -1)
        const value = line.values[index]
        return value === null || value === undefined ? null : <circle key={line.key} className="chart-dot" cx={x(index)} cy={y(value)} r={4} fill={line.color} />
      })}
    </svg>}
    {at !== null && <Tooltip x={x(at)} y={height / 2} width={width} height={height} title={titles[at]}
      rows={series.map(line => ({ label: t(line.label), color: line.color, value: line.values[at] === null ? '–' : format(line.values[at]!) }))} />}
  </div>
}

// Dikey çubuklar; birden çok seri üst üste yığılır.
export function ColumnChart({ label, categories, titles = categories, series, format = formatNumber, integer = true }: AxisProps) {
  const { element, width, height } = useSize()
  const cursor = useCursor(categories.length)
  const totals = categories.map((_, index) => series.reduce((sum, item) => sum + (item.values[index] ?? 0), 0))
  const scale = niceScale(Math.max(0, ...totals), height < 130 ? 2 : height < 260 ? 3 : 5, integer)
  const box = plotArea(width, height, Math.max(...scale.ticks.map(tick => format(tick).length)))
  const slot = box.inner / Math.max(1, categories.length)
  const bar = Math.max(2, Math.min(24, slot - Math.max(2, slot * 0.3)))
  const y = (value: number) => box.top + box.depth - value / scale.max * box.depth
  const center = (index: number) => box.left + slot * (index + 0.5)
  const longest = Math.max(1, ...categories.map(category => category.length))
  const labels = labelIndexes(categories.length, box.inner / (longest * 6.2 + 8))
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const left = event.clientX - event.currentTarget.getBoundingClientRect().left
    cursor.setIndex(Math.max(0, Math.min(categories.length - 1, Math.floor((left - box.left) / Math.max(1, slot)))))
  }
  const at = cursor.index
  return <div ref={element} className="chart-plot" role="group" tabIndex={0} aria-label={t('{0}. Use the arrow keys to read values.', label)}
    onPointerMove={move} onPointerLeave={cursor.clear} onKeyDown={cursor.onKeyDown} onBlur={cursor.clear}>
    {width > 0 && height > 0 && <svg width={width} height={height} aria-hidden="true">
      {at !== null && <rect x={box.left + slot * at} y={box.top} width={slot} height={box.depth} fill="var(--surface-hover)" />}
      {scale.ticks.map(tick => <g key={tick}>
        <line className={tick ? 'chart-grid' : 'chart-axis'} x1={box.left} x2={width - box.right} y1={y(tick)} y2={y(tick)} />
        <text x={box.left - 6} y={y(tick) + 3.5} textAnchor="end">{format(tick)}</text>
      </g>)}
      {labels.map(index => <text key={index} x={center(index)} y={height - 5} textAnchor="middle">{categories[index]}</text>)}
      {categories.map((category, index) => {
        let base = 0
        const visible = series.filter(item => (item.values[index] ?? 0) > 0)
        return <g key={category + index}>{visible.map((item, position) => {
          const value = item.values[index]!
          const bottom = y(base) - (position ? 2 : 0)
          base += value
          const top = Math.min(bottom - 1, y(base))
          const radius = position === visible.length - 1 ? Math.min(4, bar / 2, bottom - top) : 0
          const left = center(index) - bar / 2
          return <path key={item.key} fill={item.color}
            d={`M${left} ${bottom}V${top + radius}q0 ${-radius} ${radius} ${-radius}h${bar - 2 * radius}q${radius} 0 ${radius} ${radius}V${bottom}Z`} />
        })}</g>
      })}
    </svg>}
    {at !== null && <Tooltip x={center(at)} y={height / 2} width={width} height={height} title={titles[at]}
      rows={series.map(item => ({ label: t(item.label), color: item.color, value: format(item.values[at] ?? 0) }))} />}
  </div>
}

export interface BarRow { key: string; label: string; parts: { key: string; label: string; color: string; value: number }[]; detail?: string }

// Sıralı yatay çubuklar. Küçük kartta yalnızca sığan satırlar çizilir ve kalan sayı yazılır; büyütülünce tamamı görünür.
export function BarList({ label, rows, expanded, format = formatNumber, max, total: showTotal = true }: {
  label: string; rows: BarRow[]; expanded: boolean; format?: (value: number) => string; max?: number; total?: boolean
}) {
  const { element, width, height } = useSize()
  const [active, setActive] = useState<string | null>(null)
  const rowHeight = expanded ? 36 : 26
  const fits = Math.max(1, Math.floor((height + 4) / rowHeight))
  const visible = expanded || rows.length <= fits ? rows : rows.slice(0, Math.max(1, Math.floor((height - 16) / rowHeight)))
  const sum = (row: BarRow) => row.parts.reduce((total, part) => total + part.value, 0)
  const largest = max ?? Math.max(1, ...rows.map(sum))
  const index = visible.findIndex(row => row.key === active)
  const row = visible[index]
  return <div ref={element} className="chart-plot">
    <div className="chart-bars" data-expanded={expanded} style={{ blockSize: height || undefined }}>
      <ul aria-label={label}>
        {visible.map(item => <li key={item.key} className="chart-bar-row" tabIndex={0}
          aria-label={item.label + ': ' + item.parts.map(part => t(part.label) + ' ' + format(part.value)).join(', ')}
          onPointerEnter={() => setActive(item.key)} onPointerLeave={() => setActive(null)}
          onFocus={() => setActive(item.key)} onBlur={() => setActive(null)}>
          <span>{item.label}</span>
          <span className="chart-bar-track">{item.parts.filter(part => part.value > 0).map(part =>
            <span key={part.key} style={{ ...swatch(part.color), inlineSize: `calc(${100 * part.value / largest}% - 2px)` }} />)}</span>
          <strong>{showTotal ? format(sum(item)) : ''}</strong>
        </li>)}
      </ul>
      {visible.length < rows.length && <p className="chart-more">{t('+{0} more in the expanded view', rows.length - visible.length)}</p>}
    </div>
    {row && <Tooltip x={width * 0.45} y={index * rowHeight + rowHeight / 2} width={width} height={height} title={row.label}
      rows={[...row.parts.map(part => ({ label: t(part.label), color: part.color, value: format(part.value) })),
        ...(row.detail ? [{ label: row.detail, value: '' }] : [])]} />}
  </div>
}

export interface Slice { key: string; label: string; color: string; value: number }

// Halka grafiğin açıklaması aynı zamanda filtredir: gizlenen durum toplamdan ve yüzdeden çıkar.
export function DonutChart({ label, slices, hidden, onToggle, unit = t('Total') }: {
  label: string; slices: Slice[]; hidden: ReadonlySet<string>; onToggle: (key: string) => void; unit?: string
}) {
  const [active, setActive] = useState<string | null>(null)
  const visible = slices.filter(slice => !hidden.has(slice.key))
  const total = visible.reduce((sum, slice) => sum + slice.value, 0)
  const arcs = donutArcs(visible.map(slice => slice.value))
  const focus = visible.find(slice => slice.key === active)
  // Dış kap kendi yüksekliğini bilen bir boyut kabıdır; halka bu yüksekliğe sığacak kadar büyür, açıklama yanında durur.
  return <div className="chart-donut" role="group" aria-label={label}><div className="chart-donut-layout">
    <div className="chart-donut-figure" aria-hidden="true">
      <svg viewBox="-52 -52 104 104">
        {total > 0 ? visible.map((slice, index) => slice.value > 0 && <path key={slice.key} d={arcPath(50, 34, arcs[index])} fill={slice.color}
          data-dimmed={focus && focus !== slice ? true : undefined}
          onPointerEnter={() => setActive(slice.key)} onPointerLeave={() => setActive(null)} />)
          : <path d={arcPath(50, 34, { start: 0, end: 1 })} fill="var(--chart-grid)" />}
      </svg>
      <div className="chart-donut-total"><strong>{formatNumber(focus ? focus.value : total)}</strong><span>{focus ? t(focus.label) : unit}</span></div>
    </div>
    <ul className="chart-donut-legend">
      {slices.map(slice => <li key={slice.key}>
        <button type="button" aria-pressed={!hidden.has(slice.key)} style={swatch(slice.color)}
          title={(hidden.has(slice.key) ? t('Show {0}', lower(t(slice.label))) : t('Hide {0}', lower(t(slice.label))))} onClick={() => onToggle(slice.key)}
          onPointerEnter={() => setActive(slice.key)} onPointerLeave={() => setActive(null)}
          onFocus={() => setActive(slice.key)} onBlur={() => setActive(null)}>
          <span className="chart-swatch" /><span className="chart-donut-name">{t(slice.label)}</span><strong>{formatNumber(slice.value)}</strong>
          <small>{hidden.has(slice.key) || !total ? '–' : t('{0}%', Math.round(100 * slice.value / total))}</small>
        </button>
      </li>)}
    </ul>
  </div></div>
}

// Satır × sütun yoğunluğu, tek renkli rampa. Açık renk sıfıra yakındır.
export function Heatmap({ label, rows, columns, values, format = formatNumber, max, describe, title, details }: {
  label: string; rows: string[]; columns: string[]; values: number[]; format?: (value: number) => string; max?: number
  describe?: (row: number, column: number) => string
  /** Hücre ipucunun başlığı; verilmezse "satır, sütun". */
  title?: (row: number, column: number) => string
  /** İpucuna eklenecek ek satırlar (ör. haftanın en yoğun saatine göre oran). */
  details?: (row: number, column: number) => { label: string; value: string }[]
}) {
  const { element, width, height } = useSize()
  const cursor = useCursor(values.length)
  const largest = max ?? Math.max(0, ...values)
  const left = Math.max(...rows.map(row => row.length)) * 6.4 + 8
  const cell = { width: Math.max(1, (width - left - 2) / columns.length), height: Math.max(1, (height - 18) / rows.length) }
  const labels = labelIndexes(columns.length, (width - left) / (Math.max(...columns.map(column => column.length)) * 6.2 + 8))
  const at = cursor.index
  const row = at === null ? 0 : Math.floor(at / columns.length)
  const column = at === null ? 0 : at % columns.length
  function onKeyDown(event: KeyboardEvent) {
    const step = event.key === 'ArrowDown' ? columns.length : event.key === 'ArrowUp' ? -columns.length : 0
    if (step && at !== null && at + step >= 0 && at + step < values.length) { event.preventDefault(); cursor.setIndex(at + step) }
    else cursor.onKeyDown(event)
  }
  return <div ref={element} className="chart-plot" role="group" tabIndex={0} aria-label={t('{0}. Use the arrow keys to read values.', label)}
    onPointerMove={event => {
      const area = event.currentTarget.getBoundingClientRect()
      const c = Math.floor((event.clientX - area.left - left) / cell.width)
      const r = Math.floor((event.clientY - area.top) / cell.height)
      cursor.setIndex(c >= 0 && c < columns.length && r >= 0 && r < rows.length ? r * columns.length + c : null)
    }} onPointerLeave={cursor.clear} onKeyDown={onKeyDown} onBlur={cursor.clear}>
    {width > 0 && height > 0 && <svg width={width} height={height} aria-hidden="true">
      {rows.map((name, index) => <text key={name} x={left - 6} y={cell.height * (index + 0.5) + 4} textAnchor="end">{name}</text>)}
      {labels.map(index => {
        // Etiket yazısı çizim alanının dışına taşmasın: ilk ve son etiket kenara yaslanır.
        const half = columns[index].length * 3.2
        const x = Math.min(width - half - 1, Math.max(left + half, left + cell.width * (index + 0.5)))
        return <text key={index} x={x} y={height - 4} textAnchor="middle">{columns[index]}</text>
      })}
      {values.map((value, index) => <rect key={index} x={left + cell.width * (index % columns.length)} y={cell.height * Math.floor(index / columns.length)}
        width={Math.max(1, cell.width - 2)} height={Math.max(1, cell.height - 2)} rx={2}
        fill={`color-mix(in srgb, var(--chart-ramp) ${largest ? (6 + 94 * value / largest).toFixed(1) : 6}%, var(--surface))`}
        stroke={at === index ? 'var(--text)' : 'none'} strokeWidth={1.5} />)}
    </svg>}
    {at !== null && <Tooltip x={left + cell.width * (column + 0.5)} y={cell.height * (row + 0.5)} width={width} height={height}
      title={title?.(row, column) ?? rows[row] + ', ' + columns[column]}
      rows={[{ label: describe?.(row, column) ?? t('Value'), value: format(values[at]) }, ...(details?.(row, column) ?? [])]} />}
  </div>
}

/** Isı haritasının renk açıklaması: aynı rampanın beş kademesi, iki uçtaki değerler ve isteğe bağlı başlık. */
export function RampLegend({ low, high, caption, steps = 5 }: { low: string; high: string; caption?: string; steps?: number }) {
  return <div className="chart-ramp" aria-hidden="true">
    {caption && <span className="chart-ramp-caption">{caption}</span>}
    <span>{low}</span>
    <span className="chart-ramp-scale">{Array.from({ length: steps }, (_, index) =>
      <span key={index} style={{ background: `color-mix(in srgb, var(--chart-ramp) ${(6 + 94 * index / (steps - 1)).toFixed(1)}%, var(--surface))` }} />)}</span>
    <span>{high}</span>
  </div>
}

export interface BoxRow { key: string; label: string; stats: FiveNumbers; count: number }

// Kutu grafiği: en az, çeyrekler, ortanca ve en çok.
export function BoxPlot({ label, rows, format = formatNumber }: { label: string; rows: BoxRow[]; format?: (value: number) => string }) {
  const { element, width, height } = useSize()
  const cursor = useCursor(rows.length)
  const scale = niceScale(Math.max(0, ...rows.map(row => row.stats.max)), width < 360 ? 3 : 6)
  const left = Math.min(width * 0.36, Math.max(...rows.map(row => row.label.length)) * 6.2 + 10)
  const inner = Math.max(1, width - left - 16)
  const x = (value: number) => left + value / scale.max * inner
  const slot = Math.max(1, (height - 20) / Math.max(1, rows.length))
  const box = Math.min(20, slot * 0.55)
  const at = cursor.index
  return <div ref={element} className="chart-plot" role="group" tabIndex={0} aria-label={t('{0}. Use the arrow keys to read values.', label)}
    onPointerMove={event => {
      const row = Math.floor((event.clientY - event.currentTarget.getBoundingClientRect().top) / slot)
      cursor.setIndex(row >= 0 && row < rows.length ? row : null)
    }} onPointerLeave={cursor.clear} onKeyDown={cursor.onKeyDown} onBlur={cursor.clear}>
    {width > 0 && height > 0 && <svg width={width} height={height} aria-hidden="true">
      {scale.ticks.map(tick => <g key={tick}>
        <line className={tick ? 'chart-grid' : 'chart-axis'} x1={x(tick)} x2={x(tick)} y1={0} y2={height - 18} />
        <text x={x(tick)} y={height - 4} textAnchor="middle">{format(tick)}</text>
      </g>)}
      {rows.map(({ key, label: name, stats }, index) => {
        const middle = slot * (index + 0.5)
        const visible = Math.floor((left - 10) / 6.2)
        return <g key={key}>
          <text x={left - 8} y={middle + 4} textAnchor="end">{name.length > visible ? name.slice(0, Math.max(1, visible - 1)) + '…' : name}</text>
          <path d={`M${x(stats.min)} ${middle}H${x(stats.max)}M${x(stats.min)} ${middle - 5}v10M${x(stats.max)} ${middle - 5}v10`} stroke="var(--muted)" strokeWidth={1.5} fill="none" />
          <rect x={x(stats.q1)} y={middle - box / 2} width={Math.max(2, x(stats.q3) - x(stats.q1))} height={box} rx={3} fill="var(--series-1)" opacity={at === null || at === index ? 1 : 0.5} />
          <line x1={x(stats.median)} x2={x(stats.median)} y1={middle - box / 2} y2={middle + box / 2} stroke="var(--surface)" strokeWidth={2.5} />
        </g>
      })}
    </svg>}
    {at !== null && rows[at] && <Tooltip x={x(rows[at].stats.median)} y={slot * (at + 0.5)} width={width} height={height} title={rows[at].label}
      rows={[{ label: t('Maximum'), value: format(rows[at].stats.max) }, { label: t('Upper quartile'), value: format(rows[at].stats.q3) },
        { label: t('Median'), value: format(rows[at].stats.median) }, { label: t('Lower quartile'), value: format(rows[at].stats.q1) },
        { label: t('Minimum'), value: format(rows[at].stats.min) }, { label: t('Doctors'), value: String(rows[at].count) }]} />}
  </div>
}

export function Sparkline({ values, label }: { values: number[]; label: string }) {
  const id = useId()
  if (values.length < 2) return null
  const largest = Math.max(1, ...values)
  const point = (value: number, index: number) => (index / (values.length - 1) * 96).toFixed(1) + ' ' + (30 - value / largest * 26).toFixed(1)
  const line = 'M' + values.map(point).join('L')
  const [x, y] = point(values[values.length - 1], values.length - 1).split(' ')
  return <svg className="sparkline" viewBox="0 0 96 32" role="img" aria-labelledby={id}>
    <title id={id}>{label}</title>
    <path d={line + 'L96 31L0 31Z'} fill="var(--series-1)" opacity={0.12} />
    <path d={line} fill="none" stroke="var(--series-1)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
    <circle cx={x} cy={y} r={3} fill="var(--series-1)" stroke="var(--surface)" strokeWidth={1.5} />
  </svg>
}
