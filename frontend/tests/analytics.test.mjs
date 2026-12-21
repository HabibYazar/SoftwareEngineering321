import test from 'node:test'
import assert from 'node:assert/strict'
import { counts, appointmentsBy, duties, activity } from '../src/analytics/metrics.ts'
import { activityEvents, activityLimits } from '../src/analytics/auditActivity.ts'
import { auditBuckets } from '../src/analytics/operations.ts'
import { layoutShifts } from '../src/admin/shifts/timelineLayout.ts'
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
const HOUR=3600000
/** Behaves like the audit API: newest first, day filter, offset pages, and every read adds a record. */
function auditServer(times,{onRead,extra=0}={}) {
  const rows=times.map((time,i)=>({id:i+1,time})).sort((a,b)=>a.time-b.time||a.id-b.id)
  let next=rows.length+1,clock=now
  const add=(time,action='AUDIT_LOG_VIEWED')=>{rows.push({id:next++,time,action});rows.sort((a,b)=>a.time-b.time||a.id-b.id)}
  const server={reads:0,rows,add,async search({from,limit,offset},signal){
    signal?.throwIfAborted()
    assert(limit<=500&&offset<=100000)
    server.reads++
    for(let i=0;i<=extra;i++)add(++clock)
    onRead?.(server)
    const start=Date.parse(from+'T00:00:00+03:00'),match=rows.filter(row=>row.time>=start).reverse()
    return {offset,limit,total:match.length,items:match.slice(offset,offset+limit).map(row=>({id:row.id,occurredAt:new Date(row.time).toISOString(),
      action:row.action??'RECORD_VIEW',category:'DATA',result:'SUCCESS'}))}
  }}
  return server
}
const signal=()=>new AbortController().signal
const spread=(count,hours)=>Array.from({length:count},(_,i)=>now-Math.round((i+.5)/count*hours*HOUR))
const expected=times=>{
  const bins=Array(12).fill(0)
  for(const time of times)if(time>now-24*HOUR&&time<=now)bins[Math.floor((time-now+24*HOUR-1)/(2*HOUR))]++
  return bins
}
test('rolling audit excludes the exact lower boundary, later events and its own reads',async()=>{
  const times=[now-24*HOUR,now-23.99*HOUR,now-2*HOUR,now,now+1000]
  const result=await activity(auditServer(times),signal(),now)
  assert.deepEqual(result.items.map(r=>r.value),[1,0,0,0,0,0,0,0,0,0,1,1])
  assert.equal(result.items[0].label,'16:37')
  assert.equal(result.since,null)
})
for(const count of [10001,11176,25000])test('audit activity counts '+count+' records exactly while its own reads are recorded',async()=>{
  const times=spread(count,30),server=auditServer(times,{extra:3})
  const result=await activity(server,signal(),now)
  assert.equal(result.since,null)
  assert.deepEqual(result.items.map(r=>r.value),expected(times))
  assert(server.reads<=activityLimits.requests)
})
test('audit activity stops at the 24 hour boundary instead of reading both calendar days',async()=>{
  const times=[...spread(900,24),...Array.from({length:12000},(_,i)=>now-24*HOUR-1000-i*1000)]
  const server=auditServer(times),result=await activity(server,signal(),now)
  assert.equal(result.items.reduce((sum,r)=>sum+r.value,0),900)
  assert(server.reads<=6,String(server.reads))
})
test('a second chart reads only what is new',async()=>{
  const times=spread(11176,23),server=auditServer(times)
  await activityEvents(server,signal(),now)
  const reads=server.reads
  server.add(now+60000,'RECORD_VIEW')
  const {events}=await activityEvents(server,signal(),now+120000)
  assert.equal(server.reads-reads,1)
  assert.equal(new Set(events.map(event=>event.id)).size,events.length)
  const start=now+120000-24*HOUR
  assert.equal(events.length,server.rows.filter(row=>row.time>start&&row.time<=now+120000).length)
})
test('a record committed late between two charts does not cost a full read',async()=>{
  const server=auditServer(spread(11176,23))
  server.add(now-1000,'RECORD_VIEW')
  await activityEvents(server,signal(),now)
  const reads=server.reads
  server.add(now-2000,'RECORD_VIEW')
  const {events}=await activityEvents(server,signal(),now+60000)
  assert.equal(server.reads-reads,1)
  assert.equal(events.filter(event=>Date.parse(event.occurredAt)===now-2000).length,1)
  assert.equal(new Set(events.map(event=>event.id)).size,events.length)
})
test('a record committed late during paging does not duplicate or drop events',async()=>{
  const times=spread(11000,23)
  let done=false
  const server=auditServer(times,{onRead(s){if(s.reads===6&&!done){done=true;s.add(now-12*HOUR,'RECORD_VIEW')}}})
  const {events,since}=await activityEvents(server,signal(),now)
  assert.equal(since,null)
  assert.equal(events.length,11001)
  assert.equal(new Set(events.map(event=>event.id)).size,11001)
})
test('activity beyond the request limit is reported as partial, never as a total',async()=>{
  const times=spread(40000,24),server=auditServer(times),{since,events}=await activityEvents(server,signal(),now)
  assert(server.reads<=activityLimits.requests)
  assert(since>now-24*HOUR)
  assert.equal(events.length,times.filter(time=>time>since).length)
  const result=await activity(auditServer(times),signal(),now),full=expected(times)
  assert(result.items.length>0&&result.items.length<12)
  assert.deepEqual(result.items.map(r=>r.value),full.slice(-result.items.length))
  const bins=auditBuckets(events,now,since)
  assert.equal(bins.filter(bin=>bin.complete).length,result.items.length)
  assert.equal(bins[0].complete,false)
})
test('inconsistent and unauthorized audit responses cannot be presented as totals',async()=>{
  const row={id:1,occurredAt:new Date(now).toISOString(),action:'RECORD_VIEW',category:'DATA',result:'SUCCESS'}
  for(const search of [async()=>({offset:0,total:2,items:[]}),async()=>{throw new Error('403')},
    async()=>({offset:7,total:1,items:[row]}),async()=>({offset:0,total:1,items:[{...row,occurredAt:'x'}]}),
    async({offset})=>({offset,total:900,items:Array.from({length:500},(_,i)=>({...row,id:i+offset*7}))})])
    await assert.rejects(activity({search},signal(),now))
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
test('every shift gets room for its full time: wide, narrow, right edge and overlapping',()=>{
  const place=(blocks,width)=>layoutShifts(blocks,width,80,42)
  assert.deepEqual(place([{left:0,right:90}],900),[{lane:0,label:'inside'}])
  assert.deepEqual(place([{left:0,right:50}],900),[{lane:0,label:'stacked'}])
  assert.deepEqual(place([{left:100,right:120}],900),[{lane:0,label:'after'}])
  // The reported case: a 20:00 shift that runs past the last day keeps only a sliver at the right edge.
  assert.deepEqual(place([{left:879,right:900}],900),[{lane:0,label:'before'}])
  assert.deepEqual(place([{left:700,right:870},{left:879,right:900}],900),[{lane:0,label:'inside'},{lane:1,label:'before'}])
  assert.deepEqual(place([{left:0,right:90},{left:40,right:130}],900).map(p=>p.lane),[0,1])
  assert.deepEqual(place([{left:0,right:90},{left:90,right:180}],900).map(p=>p.lane),[0,0])
})
