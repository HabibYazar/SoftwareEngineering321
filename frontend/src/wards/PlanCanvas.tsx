import { useId, type SVGProps } from 'react'
import { t } from '../i18n'
import { bedStatusLabels, type BedStatus, type InventoryBed } from './inventory'
import { H, kinds, resizable, roomTags, W, type Element, type Guide } from './spatial'

const kindNames = { room: 'Room', area: 'Area', wall: 'Wall', door: 'Door', bed: 'Bed' }
export function elementName(item: Element, plan: Element[], bed?: InventoryBed) {
  if (bed) return bed.label
  if (item.tag) return t(roomTags[item.tag]) + (item.code ? ' ' + item.code : '')
  return t(kindNames[item.kind]) + ' ' + (item.code ?? plan.filter(a => a.kind === item.kind).indexOf(item) + 1)
}

// Every status has its own symbol, so the plan stays readable without colour.
const symbols: Record<BedStatus, string> = {
  AVAILABLE: 'm-7 0 5 5 9-10',
  OCCUPIED: 'M-8 9v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2M4-5a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  CLEANING: 'M0-9c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11Z',
  OUT_OF_SERVICE: 'm-6-6 12 12m0-12-12 12',
}
export function StatusSymbol({ status }: { status: BedStatus }) {
  return <svg className="status-symbol" data-status={status} viewBox="-12 -12 24 24" aria-hidden="true"><path d={symbols[status]} /></svg>
}

/** The bed as seen from above: frame, pillow and blanket. */
function Bed({ item, bed }: { item: Element; bed: InventoryBed }) {
  const upright = item.h > item.w
  return <>
    <rect className="bed-frame" width={item.w} height={item.h} rx={9} />
    {upright
      ? <><rect className="bed-pillow" x={10} y={7} width={40} height={18} rx={5} /><rect className="bed-cover" x={5} y={31} width={50} height={64} rx={6} /></>
      : <><rect className="bed-pillow" x={7} y={10} width={18} height={40} rx={5} /><rect className="bed-cover" x={31} y={5} width={64} height={50} rx={6} /></>}
    <path className="bed-symbol" d={symbols[bed.status]} transform={upright ? 'translate(30 50)' : 'translate(63 20)'} />
    <text className="bed-label" x={upright ? 30 : 63} y={upright ? 83 : 47} textAnchor="middle">{bed.label.slice(0, 8)}</text>
  </>
}

const corners = ['nw', 'ne', 'sw', 'se'] as const

export function PlanCanvas({ plan, beds, selection = '', dim, pickable, bad, guides = [], ghost, target, editing, ...props }: {
  plan: Element[]; beds: Map<string, InventoryBed>; selection?: string; dim?: BedStatus | ''; pickable?: BedStatus
  bad?: Set<string>; guides?: Guide[]; ghost?: Pick<Element, 'x' | 'y' | 'w' | 'h'>; target?: string; editing?: boolean
} & Omit<SVGProps<SVGSVGElement>, 'children'>) {
  const pattern = useId()
  const active = plan.find(s => s.id === selection)
  return <svg viewBox={`0 0 ${W} ${H}`} role="group" tabIndex={0} {...props}>
    <defs>
      <pattern id={pattern} width="20" height="20" patternUnits="userSpaceOnUse"><path d="M20 0H0V20" fill="none" stroke="var(--border)" /></pattern>
      <pattern id={pattern + 'h'} width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <path d="M0 0V9" stroke="var(--bed-out)" strokeWidth="3" opacity=".45" /></pattern>
    </defs>
    <rect width={W} height={H} fill={editing ? `url(#${pattern})` : 'transparent'} />
    {kinds.flatMap(kind => plan.filter(s => s.kind === kind).map(s => {
      const bed = beds.get(s.id)
      if (kind === 'bed' && !bed) return null
      const name = elementName(s, plan, bed) + (bed ? ' · ' + t(bedStatusLabels[bed.status]) : '')
      // In view mode only beds are controls. Structure is background, so keyboard users are not slowed down.
      const control = editing || kind === 'bed'
      const muted = bed && ((dim && bed.status !== dim) || (pickable && bed.status !== pickable))
      return <g key={s.id} data-id={s.id} data-kind={kind} data-status={bed?.status} data-tag={s.tag} data-active={s.id === selection}
        data-target={s.id === target || undefined} data-dim={muted || undefined} data-bad={bad?.has(s.id) || undefined} transform={`translate(${s.x} ${s.y})`}
        {...(control ? { tabIndex: 0, role: 'button', 'aria-label': name, 'aria-pressed': s.id === selection } : {})}>
        <title>{name}</title>
        {bed ? <Bed item={s} bed={bed} />
          : kind === 'wall' ? <>
            <rect className="plan-hit" y={-12} width={Math.hypot(s.w, s.h)} height={24} transform={`rotate(${Math.atan2(s.h, s.w) * 180 / Math.PI})`} />
            <line x2={s.w} y2={s.h} /></>
          : kind === 'door' ? <>
            <rect className="plan-hit" x={-6} y={-6} width={s.w + 12} height={s.h + 12} />
            <rect className="door-gap" width={s.w} height={s.h} />
            <path className="door-leaf" d={s.w > s.h ? 'M5 5V-35A40 40 0 0 1 45 5' : 'M5 5H45A40 40 0 0 1 5 45'} /></>
          : <><rect className="floor" width={s.w} height={s.h} rx={2} /><text className="floor-label" x={10} y={21}>{elementName(s, plan)}</text></>}
        {bed?.status === 'OUT_OF_SERVICE' && <rect width={s.w} height={s.h} rx={9} fill={`url(#${pattern}h)`} pointerEvents="none" />}
      </g>
    }))}
    {guides.map((g, i) => <line key={i} className="plan-guide" {...(g.axis === 'x' ? { x1: g.at, x2: g.at, y1: 0, y2: H } : { y1: g.at, y2: g.at, x1: 0, x2: W })} />)}
    {ghost && <rect className="plan-ghost" x={ghost.x} y={ghost.y} width={ghost.w} height={ghost.h} />}
    {editing && active && resizable(active.kind) && <text className="plan-size" textAnchor={active.kind === 'wall' ? 'middle' : 'end'}
      x={active.x + (active.kind === 'wall' ? active.w / 2 : active.w - 12)} y={active.y + (active.kind === 'wall' ? active.h / 2 - 10 : 22)}>{active.kind === 'wall'
        ? Math.round(Math.hypot(active.w, active.h)) / 20 : active.w / 20 + ' × ' + active.h / 20}</text>}
    {editing && active && resizable(active.kind) && (active.kind === 'wall'
      ? <circle className="plan-handle" data-id={active.id} data-resize="se" cx={active.x + active.w} cy={active.y + active.h} r={10} />
      : corners.map(c => <circle key={c} className="plan-handle" data-id={active.id} data-resize={c} r={9}
        cx={active.x + (c.includes('e') ? active.w : 0)} cy={active.y + (c.includes('s') ? active.h : 0)}
        style={{ cursor: c === 'nw' || c === 'se' ? 'nwse-resize' : 'nesw-resize' }} />))}
  </svg>
}
