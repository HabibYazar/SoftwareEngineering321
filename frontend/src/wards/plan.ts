export type Shape = { kind: 'room' | 'wall'; x: number; y: number; endX: number; endY: number }
export type Item = { type: 'bed'; id: string } | { type: 'room' | 'wall'; id: string; label: string }
type Plan = {layout:Item[]; shapes:Shape[]; wide:string[]}

// Allow-list persisted fields. Labels, clinical data and live occupancy never enter storage.
export function cleanPlan(plan: Partial<Plan>, beds: {id:string}[]): Plan {
  const layout: Item[] = []
  const keys = new Set<string>()
  for (const {type,id} of plan.layout ?? []) {
    const key = type + ':' + id
    if (keys.has(key)) continue
    if (type === 'bed' && beds.some(b=>b.id===id)) layout.push({type,id})
    else if ((type==='room'||type==='wall') && /^\d{1,9}$/.test(id)) {
      layout.push({type,id,label:type==='room'?'Room':'Wall'})
    } else continue
    keys.add(key)
  }
  const shapes = (plan.shapes ?? []).filter(s=>(s.kind==='wall'||s.kind==='room')
    && [s.x,s.y,s.endX,s.endY].every(n=>Number.isFinite(n)&&n>=0&&n<=100))
    .map(({kind,x,y,endX,endY})=>({kind,x,y,endX,endY}))
  return {layout,shapes,wide:(plan.wide ?? []).filter(k=>keys.has(k))}
}
