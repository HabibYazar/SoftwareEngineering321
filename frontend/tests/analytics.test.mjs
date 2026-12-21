import test from 'node:test'
import assert from 'node:assert/strict'
import { counts, appointmentsBy, duties, activity } from '../src/analytics/metrics.ts'
import { cleanPlan } from '../src/wards/plan.ts'
import { slotTime } from '../src/appointments/model.ts'
import { translations } from '../src/translations.ts'

test('empty charts and distinct staff roles',()=>{
  assert.deepEqual(counts([]),[])
  assert.deepEqual(counts(['Doctor','Physician','Doctor']).map(r=>r.value),[2,1])
  const row={clinicianId:'a',clinicianName:'Dr A',status:'COMPLETED'}
  const result=appointmentsBy([row,{...row,status:'CANCELLED'}],[{id:'a',department:'ENT'}])
  assert.deepEqual(result.departments,[{label:'ENT',value:2}])
  assert.equal(result.statuses.length,2)
})

test('Türkiye day boundaries, distinct scheduled and active clinicians',()=>{
  const first={clinicianId:'a',type:'DAY',startsAt:'2026-12-20T21:00:00Z',endsAt:'2026-12-21T04:00:00Z'}
  const shifts=[first,{...first,clinicianId:'b',startsAt:'2026-12-21T11:00:00Z',endsAt:'2026-12-21T21:00:00Z'}]
  const result=duties(shifts,'2026-12-21',Date.parse(first.startsAt))
  assert.equal(result.scheduled.size,2)
  assert.equal(result.active.size,1)
  assert.equal(duties(shifts,'2026-12-22').scheduled.size,0)
  assert.equal(slotTime(first),'00:00–07:00')
})

const now=Date.parse('2026-12-21T13:37:00Z')
const event=(id,h)=>({id,occurredAt:new Date(now-h*3600000).toISOString()})
test('rolling audit excludes exact lower boundary and new reads during pagination',async()=>{
  const pages=[
    {items:[event(4,0),event(3,2),event(2,23.99)],offset:0,total:4},
    {items:[event(3,2),event(2,23.99),event(1,24)],offset:2,total:5},
  ]
  const bins=await activity({search:async({offset})=>{assert.equal(offset,pages[0].offset);return pages.shift()}},new AbortController().signal,now)
  assert.deepEqual(bins.map(r=>r.value),[1,0,0,0,0,0,0,0,0,0,1,1])
})
test('partial and unauthorized audit responses cannot be presented as totals',async()=>{
  for(const search of [async()=>({offset:0,total:2,items:[]}),async()=>{throw new Error('403')}])
    await assert.rejects(activity({search},new AbortController().signal,now))
})
test('ward layout round-trip retains geometry and excludes sensitive and stale fields',()=>{
  const beds=[{id:'a'}]
  const shape={kind:'room',x:5,y:5,endX:50,endY:50}
  const raw={layout:[{type:'bed',id:'a',patient:'private'},{type:'bed',id:'old'},{type:'room',id:'2',label:'private'}],
    shapes:[{...shape,note:'private'},{...shape,x:-1}],wide:['bed:a','bed:old']}
  const saved=JSON.stringify(cleanPlan(raw,beds))
  assert(!saved.includes('private'))
  assert.deepEqual(cleanPlan(JSON.parse(saved),beds),{layout:[{type:'bed',id:'a'},{type:'room',id:'2',label:'Room'}],shapes:[shape],wide:['bed:a']})
})
test('translation catalog distinguishes clinical roles and UTC offset',()=>{
  assert.notEqual(translations.Doctor,translations.Physician)
  assert.equal(translations['Türkiye Time (UTC+03:00)'],'Türkiye Saati (UTC+03:00)')
  assert(Object.values(translations).every(value=>value.trim()))
})
