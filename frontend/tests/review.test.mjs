import {test} from 'node:test'
import assert from 'node:assert/strict'
import { knownRoles,readAuditRows,readStaffRows } from '../src/admin/httpAdminService.ts'
import { listWorkflowRoutes,canAccessRoute,resolvePath } from '../src/auth/routing.ts'
import { duties } from '../src/analytics/metrics.ts'
import { align,changePlan,cleanCode,collisions,doorAt,exportPlan,importPlan,inside,resizeCorner,rotate,sanitize,slot,suggestPlan,tidyRoom } from '../src/wards/spatial.ts'
import { plainName } from '../src/admin/hours/doctorName.ts'
import { addBreak,copyToWeekdays,drawnRange,freeRange,mergeOverlaps,moveRange,overlapPairs,overlapping,resizeRange,toggleRepeat } from '../src/admin/hours/weekEdit.ts'
import { auditBuckets,bookingLoad,pooled,slotCapacity,weeklyCoverage } from '../src/analytics/operations.ts'
import { workingHoursError } from '../src/sprintWorkflows/model.ts'
import { translations } from '../src/translations.ts'
import { readdirSync,readFileSync } from 'node:fs'

const account={id:'1',staffMemberId:'2',firstName:'Test',lastName:'User',displayName:'Test User',
  username:'synthetic',status:'ACTIVE',version:1}
test('role extensions cannot grant privileges, display fields can evolve',()=>{
  const [a,b]=readStaffRows([{...account,role:'Doctor',extra:7},{...account,role:'Physician',title:42}])
  assert.equal(a.title,null)
  assert.equal(a.departmentId,null)
  assert.equal(b.title,'⚠')
  // A role from a newer server stays visible, has no role in this client and cannot be edited.
  const [known,future]=readStaffRows([{...account,role:'Nurse'},{...account,id:'9',role:'NewAdmin'}])
  assert.equal(known.role,'Nurse')
  assert.equal(future.role,null)
  assert.equal(future.unknownRole,'NewAdmin')
  for(const role of [undefined,null,'',7])assert.throws(()=>readStaffRows([{...account,role}]))
  assert.throws(()=>readStaffRows([{...account,role:'Doctor',version:null}]))
})
test('system and nullable actors, additive metadata and required actions',()=>{
  const base={id:1,occurredAt:'2026-12-21T09:00:00Z',action:'SYSTEM_EVENT',result:'SUCCESS'}
  const [system,event]=readAuditRows([base,{...base,actor:null,actorRole:null,source:23,other:true}])
  assert.equal(system.actor,null)
  assert.equal(event.source,'⚠')
  assert.throws(()=>readAuditRows([{...base,action:null}]))
  assert.throws(()=>readAuditRows([{...base,actor:5,actorRole:null}]))
})
test('explicit directory revocation also overrides the default receptionist menu and history',()=>{
  for(const role of ['Receptionist','PatientCareAssistant']){
    for(const allowed of [true,false]){
      assert.equal(canAccessRoute('/doctors',role,allowed),allowed)
      assert.equal(listWorkflowRoutes(role,allowed).some(x=>x.path==='/doctors'),allowed)
      assert.equal(resolvePath('/doctors',role,allowed),allowed?'/doctors':'/home/'+role)
      assert.equal(canAccessRoute('/admin/staff',role,allowed),false)
    }
  }
})
test('move contains bed geometry, resizing stops at canvas and ward ids are authoritative',()=>{
  const room={kind:'room',id:'s1',x:0,y:0,w:380,h:200}
  const bed=slot([], 'live',room)
  const [a,b]=changePlan([room,bed],room.id,200,200)
  assert.equal(b.x,bed.x+200)
  assert(inside(b,a))
  assert.equal(changePlan([a,b],a.id,1000,1000,true)[0].w,760)
  assert.deepEqual(sanitize([a,b],[]),[a])
  assert.deepEqual(sanitize([{...b,patient:'private'},b],[{id:'live'}]),[b])
})
test('hourly coverage counts distinct clinicians, handles overnight and excludes shift end',()=>{
  const shift={clinicianId:'A',type:'NIGHT',startsAt:'2026-12-20T18:00:00Z',endsAt:'2026-12-21T04:00:00Z'}
  const {coverage}=duties([shift,shift],'2026-12-21')
  assert.equal(coverage.length,24)
  assert.deepEqual(coverage.slice(0,8),[1,1,1,1,1,1,1,0])
})

const beds=n=>Array.from({length:n},(_,i)=>({id:'b'+i,label:'B-'+i,status:'AVAILABLE'}))
test('suggested plan places every bed in a room without overlap, for any realistic ward size',()=>{
  for(const n of [0,1,2,3,8,12,14,16,17,24,32]){
    const plan=suggestPlan(beds(n))
    const placed=plan.filter(s=>s.kind==='bed')
    assert.equal(placed.length,n,'placed '+n)
    assert.equal(collisions(plan).size,0,'overlap '+n)
    assert(placed.every(b=>plan.some(r=>r.kind==='room'&&inside(b,r))),'room '+n)
    assert.deepEqual(sanitize(plan,beds(n)),plan,'valid '+n)
  }
})
test('alignment snaps to a neighbour, corner resize keeps the opposite corner, rotation keeps the centre',()=>{
  const a={kind:'room',id:'s1',x:100,y:100,w:200,h:200},b={kind:'room',id:'s2',x:400,y:300,w:200,h:200}
  const fit=align([a,b],'s2',-3,-196)
  assert.equal(b.y+fit.dy,100)
  assert(fit.guides.some(g=>g.axis==='y'))
  const [small]=resizeCorner([a],'s1','nw',50,50)
  assert.equal(small.x+small.w,300)
  assert.equal(small.y+small.h,300)
  assert.equal(small.w,150)
  const bed={kind:'bed',id:'x',x:200,y:200,w:100,h:60}
  const [turned]=rotate([bed],'x')
  assert.deepEqual([turned.w,turned.h],[60,100])
  assert.deepEqual([turned.x+30,turned.y+50],[250,230])
})
test('collisions are reported, tidying resolves them or changes nothing',()=>{
  const room={kind:'room',id:'s1',x:0,y:0,w:400,h:300}
  const pile=['a','b','c'].map(id=>({kind:'bed',id,x:100,y:100,w:100,h:60}))
  assert.equal(collisions([room,...pile]).size,3)
  const tidy=tidyRoom([room,...pile],'s1')
  assert.equal(collisions(tidy).size,0)
  assert.equal(tidy.length,4)
  const tiny=[{...room,w:120,h:100},...pile.map(b=>({...b,x:10,y:30}))]
  assert.equal(tidyRoom(tiny,'s1'),tiny)
})
test('stored and exported plans contain geometry only and belong to one ward',()=>{
  const plan=suggestPlan(beds(2))
  const text=exportPlan('ward-a',plan)
  assert.deepEqual(importPlan(text,'ward-a',beds(2)),plan)
  assert.throws(()=>importPlan(text,'ward-b',beds(2)))
  assert.throws(()=>importPlan('{"format":"x"}','ward-a',beds(2)))
  assert.equal(importPlan(text,'ward-a',beds(1)).filter(s=>s.kind==='bed').length,1)
  const room={...plan.find(s=>s.kind==='room'),tag:'Ayse Yilmaz',code:'long patient name',name:'x'}
  const [clean]=sanitize([room],[])
  assert.equal('tag' in clean||'code' in clean||'name' in clean,false)
  assert(cleanCode('Ayşe Yılmaz 12345678901').length<=6)
})
const day='Monday',block={day,start:'09:00',end:'12:00'}
test('weekly blocks move, resize and copy on quarter hours inside the day',()=>{
  assert.deepEqual(moveRange([block],0,37,'Tuesday'),[{day:'Tuesday',start:'09:30',end:'12:30'}])
  assert.deepEqual(moveRange([block],0,9999),[{day,start:'20:45',end:'23:45'}])
  assert.deepEqual(moveRange([block],0,-9999),[{day,start:'00:00',end:'03:00'}])
  assert.deepEqual(resizeRange([block],0,'end',-9999),[{day,start:'09:00',end:'09:15'}])
  assert.deepEqual(resizeRange([block],0,'start',9999),[{day,start:'11:45',end:'12:00'}])
  assert.deepEqual(drawnRange(day,600,600),{day,start:'10:00',end:'11:00'})
  assert.deepEqual(drawnRange(day,740,605),{day,start:'10:00',end:'12:30'})
  assert.deepEqual(freeRange([],day),{day,start:'09:00',end:'17:00'})
  assert.deepEqual(freeRange([block],day),{day,start:'12:00',end:'13:00'})
  assert.deepEqual([...overlapping([block,{...block,start:'11:00',end:'13:00'},{...block,start:'13:00',end:'14:00'}])],[0,1])
  const week=copyToWeekdays([block,{day:'Friday',start:'08:00',end:'10:00'},{day:'Sunday',start:'10:00',end:'11:00'}],day)
  assert.equal(week.length,6)
  assert.equal(workingHoursError(week),'')
  assert.deepEqual(toggleRepeat(toggleRepeat([block],block,'Friday'),block,'Friday'),[block])
})
test('slot capacity counts overlapping hours and shifts once and handles overnight shifts',()=>{
  const monday='2026-12-21',hours=[{day,start:'09:00',end:'11:00'}]
  assert.equal(slotCapacity(monday,hours,[]),8)
  assert.equal(slotCapacity('2026-12-22',hours,[]),0)
  assert.equal(slotCapacity(monday,hours,[{startsAt:'2026-12-21T07:00:00Z',endsAt:'2026-12-21T09:00:00Z'}]),12)
  const night=[{startsAt:'2026-12-21T17:00:00Z',endsAt:'2026-12-22T05:00:00Z'}]
  assert.equal(slotCapacity(monday,[],night),16)
  assert.equal(slotCapacity('2026-12-22',[],night),32)
})
test('booking load uses free slots only and never reads appointments or patients',async()=>{
  const calls=[]
  const fail=()=>{throw Error('must not be called')}
  const [row]=await bookingLoad({hours:{list:async()=>[{day,start:'09:00',end:'11:00'}]},
    appointments:{schedule:fail,searchPatients:fail,available:async(id,date)=>{calls.push(date);return Array(6).fill({})}}},
    [{id:'A',name:'A'}],[],'2026-12-21',7,new AbortController().signal)
  assert.deepEqual(row.cells[0],{day:'2026-12-21',capacity:8,booked:2})
  assert(row.cells.slice(1).every(c=>c.capacity===0&&c.booked===0))
  assert.deepEqual(calls,['2026-12-21'])
})
test('pooled requests keep order and respect the limit',async()=>{
  let now=0,peak=0
  const result=await pooled([5,1,4,2,3],async n=>{peak=Math.max(peak,++now);await new Promise(r=>setTimeout(r,n));now--;return n*2},2)
  assert.deepEqual(result,[10,2,8,4,6])
  assert.equal(peak,2)
})
test('audit buckets separate denied or failed events and ignore older ones',()=>{
  const now=Date.parse('2026-12-21T12:00:00Z'),at=h=>new Date(now-h*3600000).toISOString()
  const bins=auditBuckets([{occurredAt:at(1),category:'DATA',action:'PATIENT_VIEWED',result:'SUCCESS'},
    {occurredAt:at(1),category:'AUTH',action:'LOGIN_FAILURE',result:'FAILURE'},
    {occurredAt:at(23.5),category:'AUTH',action:'LOGIN_SUCCESS',result:'SUCCESS'},
    {occurredAt:at(25),category:'DATA',action:'PATIENT_VIEWED',result:'SUCCESS'}],now)
  assert.deepEqual(bins.at(-1).values,[1,0,1])
  assert.deepEqual(bins[0].values,[0,1,0])
  assert.equal(bins.flatMap(b=>b.values).reduce((a,b)=>a+b),3)
})
test('team coverage counts each doctor once per hour',()=>{
  const cover=weeklyCoverage([{ranges:[block,{day,start:'09:30',end:'10:00'}]},{ranges:[{day,start:'10:00',end:'11:00'}]}])
  assert.deepEqual(cover[0].slice(8,13),[0,1,2,1,0])
  assert.equal(cover[1].every(v=>v===0),true)
})
test('an unknown server role does not hide the grants of known roles',()=>{
  const known={role:'Nurse',permissions:['A']}
  assert.deepEqual(knownRoles([known,{role:'NewRole',permissions:['A']}]),[known])
  assert.deepEqual(knownRoles([{role:7}]),[{role:7}],'malformed rows still reach strict validation')
})
test('every literal interface string has a Turkish translation',()=>{
  const missing=new Set()
  const files=readdirSync(new URL('../src/',import.meta.url),{recursive:true}).filter(f=>/\.tsx$/.test(f)&&!/StaffForm|StaffManagementPage|AuditLogsPage/.test(f))
  assert(files.length>30)
  for(const file of files){
    const text=readFileSync(new URL('../src/'+String(file).replaceAll('\\','/'),import.meta.url),'utf8')
    for(const m of text.matchAll(/\bt\(\s*(?:'((?:[^'\\\n]|\\.)*)'|"([^"\n]*)")\s*\)/g)){
      const key=(m[1]??m[2]).replaceAll("\\'","'").trim()
      if(/[A-Za-z]{2}/.test(key)&&!Object.hasOwn(translations,key))missing.add(file+': '+key)
    }
  }
  assert.deepEqual([...missing],[])
})
test('a door takes the position and direction of the closest wall',()=>{
  const room={kind:'room',id:'s1',x:100,y:100,w:200,h:200}
  assert.deepEqual(doorAt([room],200,110),{x:180,y:95,w:50,h:10})
  assert.deepEqual(doorAt([room],108,190),{x:95,y:170,w:10,h:50})
  assert.equal(doorAt([room],200,200),undefined,'the middle of a room has no wall')
  assert.deepEqual(doorAt([room],104,96),{x:100,y:95,w:50,h:10},'stays between the corners')
  assert.deepEqual(doorAt([{kind:'wall',id:'s2',x:400,y:300,w:-200,h:0}],300,310),{x:280,y:295,w:50,h:10})
  assert.equal(doorAt([{kind:'wall',id:'s3',x:0,y:0,w:30,h:0}],10,0),undefined,'too short for a door')
  for(const [x,y] of [[960,300],[0,300],[400,0],[400,560]]){
    const door=doorAt([{kind:'room',id:'s1',x:0,y:0,w:960,h:560}],x,y)
    assert.equal(sanitize([{kind:'door',id:'s5',...door}],[]).length,1,'a door on the outer edge can be saved')
  }
})
test('overlaps are named in order and merge without losing hours',()=>{
  const at=(start,end,on=day)=>({day:on,start,end})
  const list=[at('11:00','13:00'),at('09:00','12:00'),at('13:00','14:00'),at('09:00','10:00','Friday')]
  assert.deepEqual(overlapPairs(list),[[list[1],list[0]]])
  assert.deepEqual(mergeOverlaps(list),[at('09:00','13:00'),at('13:00','14:00'),at('09:00','10:00','Friday')])
  assert.deepEqual(mergeOverlaps([at('09:00','17:00'),at('10:00','11:00')]),[at('09:00','17:00')])
  assert.equal(workingHoursError(mergeOverlaps(list)),'')
})
test('a break splits one block at noon, or in the middle, and needs room',()=>{
  const at=(start,end)=>({day,start,end})
  assert.deepEqual(addBreak([at('09:00','17:00')],0),[at('09:00','12:00'),at('13:00','17:00')])
  assert.deepEqual(addBreak([at('14:00','18:00')],0),[at('14:00','15:30'),at('16:30','18:00')])
  const short=[at('09:00','10:15')]
  assert.equal(addBreak(short,0),short)
  assert.equal(workingHoursError(addBreak([at('09:00','10:30')],0)),'')
})
test('narrow lists drop academic titles but never the name',()=>{
  assert.equal(plainName('Dr. Öğr. Üyesi Onur ŞİMŞEK'),'Onur ŞİMŞEK')
  assert.equal(plainName('Prof. Dr. Ayla Örnekoğlu'),'Ayla Örnekoğlu')
  assert.equal(plainName('Derya Kurt'),'Derya Kurt')
  assert.equal(plainName('Dr. '),'Dr. ')
})
