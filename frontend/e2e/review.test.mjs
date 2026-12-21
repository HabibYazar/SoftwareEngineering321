import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { mkdir } from 'node:fs/promises'

const base=process.env.HMS_E2E_URL
const password=process.env.HMS_E2E_PASSWORD
const evidence=process.env.HMS_E2E_EVIDENCE
if(!password || !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(base)||process.env.HMS_E2E_ISOLATED!=='yes')
  throw Error('Use a dedicated, seeded, loopback test stack. See e2e/README.md.')
const roles=['Administrator','Receptionist','Nurse','Physician','Doctor','PatientCareAssistant','LabTechnician','CleaningStaff']
const username=role=>role===roles[0]?'admin.demo':'qa.'+role.toLowerCase()
let browser,admin,token,doctor,department
const faults=[]
async function api(path,method='GET',body,key=token,status=200) {
  const response=await fetch(base+'/api/v1/'+path,{method,redirect:'error',
    headers:{'Content-Type':'application/json',...(key?{Authorization:'Bearer '+key}:{})},body:JSON.stringify(body)})
  assert.equal(response.status,status,method+' '+path.split('?')[0]+' returned '+response.status)
  if(status!==204)return response.json()
}
const login=async role=>(await api('auth/login','POST',{username:username(role),password},null)).accessToken
const open=(page,path)=>page.goto(base+'/#/'+path)
const button=(page,name)=>page.getByRole('button',{name,exact:true}).first()
async function shot(p,name){
  if(evidence)await p.screenshot({path:evidence+'/'+name+'.png'})
}
// Wait for this application's own requests. Local security software can inject endless requests of its own.
const waiting=new WeakMap()
async function settled(p){
  for(let quiet=0,i=0;quiet<3;i++){
    if(i>200)throw Error('Requests did not settle')
    await p.waitForTimeout(40)
    quiet=waiting.get(p).size?0:quiet+1
  }
}
async function user(role){
  const p=await browser.newPage({viewport:{width:1366,height:768},timezoneId:'America/New_York'})
  p.setDefaultTimeout(10000)
  const open=new Set()
  waiting.set(p,open)
  p.on('request',r=>{if(r.url().startsWith(base+'/api/'))open.add(r)})
  for(const event of ['requestfinished','requestfailed'])p.on(event,r=>open.delete(r))
  p.on('response',r=>open.delete(r.request()))
  p.on('pageerror',err=>faults.push(err.name))
  p.on('response',r=>{
    const path=new URL(r.url()).pathname
    if(r.status()>=400) {
      console.log(role,r.status(),path)
      if(!(r.status()===403&&path.endsWith('/departments'))) faults.push(r.status()+' '+path)
    }
  })
  p.on('console',m=>{if(m.type()==='error'&&!m.text().includes('Failed to load resource'))faults.push('console '+m.text().slice(0,40))})
  p.on('requestfailed',r=>{if(!r.failure()?.errorText.includes('ABORTED'))faults.push('network '+new URL(r.url()).pathname)})
  await p.goto(base)
  await p.fill('#username',username(role));await p.fill('#password',password)
  await p.click('button[type=submit]')
  await p.waitForSelector('.workspace')
  return p
}
before(async()=>{
  if(evidence)await mkdir(evidence,{recursive:true})
  browser=await chromium.launch({channel:process.env.HMS_E2E_CHANNEL||undefined,headless:true})
  token=await login('Administrator')
  const accounts=await api('staff-accounts')
  for(const role of roles.slice(1))if(!accounts.some(a=>a.username===username(role)))
    await api('staff-accounts','POST',{username:username(role),firstName:'Test',lastName:role,role,password},token,201)
  doctor=(await api('staff-accounts')).find(a=>a.username===username('Doctor'))
  const departments=await api('departments')
  department=departments.find(d=>d.id===doctor.departmentId)??departments[0]
  if(!doctor.departmentId)await api('staff-accounts/'+doctor.id+'/department','PUT',{departmentId:department.id})
  const path='staff/'+doctor.staffMemberId+'/working-hours'
  if(!(await api(path)).ranges.length)await api(path,'PUT',{ranges:[{dayOfWeek:1,start:'08:00',end:'17:00'}]})
  admin=await user('Administrator')
})
after(async()=>{await browser?.close()})

test('live login, overview and administrator navigation',async()=>{
  assert.equal(await admin.locator('.sidebar-nav a').count(),15)
  for(const part of ['.bed-cells a','.duty-chart, .dash-duty','.load-table td','.dash-staff li','.dash-columns'])await admin.waitForSelector(part)
  const beds=(await api('wards')).flatMap(w=>w.beds)
  assert.equal(await admin.locator('.bed-cells a').count(),beds.length)
  assert.equal(await admin.locator('.bed-cells a[data-status=OCCUPIED]').count(),beds.filter(b=>b.status==='OCCUPIED').length)
  assert.equal(await admin.locator('.workspace-link').count(),0,'no navigation cards')
  await admin.setViewportSize({width:390,height:844})
  assert(await admin.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'mobile overview')
  await admin.setViewportSize({width:1366,height:768})
  await shot(admin,'operations')
  await admin.locator('.sidebar-nav a[href="#/admin/staff"]').click()
  await admin.waitForSelector('.compact-staff li')
})
test('Doctor and Physician stay separate in account and grant controls',async()=>{
  await open(admin,'admin/staff')
  await admin.locator('.compact-staff li').filter({hasText:'qa.doctor'}).first().waitFor()
  await admin.locator('.compact-staff li').filter({hasText:'qa.physician'}).first().waitFor()
  await shot(admin,'staff')
  await button(admin,'Role permissions').click()
  for(const role of ['Doctor','Physician','Administrator'])await admin.locator('[data-role='+role+']').first().waitFor()
  assert(await admin.locator('[data-role=Administrator]').first().isDisabled())
  await shot(admin,'grants')
})
// Text in the DOM is not enough: the label must be painted inside its own cell and nothing may cover it.
const matrixView=()=>{
  const box=e=>e.getBoundingClientRect(),near=(a,b)=>Math.abs(a-b)<=1
  const table=document.querySelector('.grant-matrix'),scroll=document.querySelector('.grant-scroll')
  const heads=[...table.querySelectorAll('thead th[scope=colgroup]')],numbers=[...table.querySelectorAll('thead tr:last-child th')]
  const problems=[]
  let at=0
  const groups=heads.map(head=>{
    const own=numbers.slice(at,at+=head.colSpan)
    if(!near(box(head).left,box(own[0]).left)||!near(box(head).right,box(own.at(-1)).right))problems.push('edges '+head.textContent)
    // Bring the group next to the sticky role column, then test both ends of the painted text.
    scroll.scrollLeft+=box(head).left-box(scroll).left-box(table.querySelector('.grant-role')).width
    const range=document.createRange()
    range.selectNodeContents(head)
    const text=range.getBoundingClientRect(),cell=box(head)
    for(let e=head.firstElementChild;e!==head.parentElement;e=e.parentElement)
      if(getComputedStyle(e).overflow!=='visible'&&e.scrollWidth>e.clientWidth)problems.push('clipped '+head.textContent)
    if(text.left<cell.left-1||text.right>cell.right+1)problems.push('too narrow '+head.textContent)
    for(const x of [text.left+2,text.right-2])
      if(!head.contains(document.elementFromPoint(x,text.top+text.height/2)))problems.push('hidden '+head.textContent)
    if(parseFloat(getComputedStyle(head).fontSize)<11)problems.push('small '+head.textContent)
    return [head.textContent,...own.map(n=>Number(n.textContent))]
  })
  scroll.scrollLeft=0
  for(const row of table.querySelectorAll('tbody tr'))[...row.querySelectorAll('td > button')].forEach((button,i)=>{
    const mark=box(button.firstElementChild),head=box(numbers[i])
    if(!near(mark.left+mark.width/2,head.left+head.width/2))problems.push('checkbox '+button.dataset.role+' '+(i+1))
  })
  return {groups,problems,rows:table.querySelectorAll('tbody tr').length,page:document.documentElement.scrollWidth-innerWidth}
}
test('permission matrix shows every group heading in full, above its own columns',async()=>{
  const p=await user('Administrator')
  await open(p,'admin/staff')
  await p.locator('.section-tabs button').nth(1).click()
  await p.waitForSelector('.grant-matrix')
  const matrix=await api('role-permissions')
  for(const [language,outpatient] of [['en','Outpatient'],['tr','Ayakta tedavi']]){
    if(await p.evaluate(()=>document.documentElement.lang)!==language)await p.locator('[data-language]').first().click()
    await p.locator('.grant-matrix th').filter({hasText:outpatient}).waitFor()
    for(const theme of [0,1])for(const [width,height] of [[1920,1080],[1440,900],[1280,720],[768,1024],[390,844]]){
      await p.locator('.theme-toggle button').nth(theme).click()
      await p.setViewportSize({width,height})
      await p.locator('.grant-matrix').scrollIntoViewIfNeeded()
      const view=await p.evaluate(matrixView),where=language+' '+width+' '+theme
      assert.deepEqual(view.problems,[],where)
      assert.deepEqual(view.groups.find(g=>g[0]===outpatient),[outpatient,16],where)
      assert.equal(view.groups.flatMap(g=>g.slice(1)).length,matrix.permissions.length,where)
      assert.equal(view.rows,roles.length,where)
      assert(view.page<=0,where+' page overflow')
    }
  }
  // The check itself must notice the original defect.
  await p.setViewportSize({width:1280,height:720})
  await p.addStyleTag({content:'.grant-matrix{table-layout:fixed!important}.grant-matrix th[scope=colgroup] span{display:block!important;overflow:hidden!important;text-overflow:ellipsis}'})
  assert((await p.evaluate(matrixView)).problems.some(x=>x.includes('Ayakta tedavi')),'a clipped heading is detected')
  // On a phone the numbered list scrolls beside the matrix and nothing is pushed out sideways.
  await p.setViewportSize({width:390,height:844})
  const list=await p.locator('.grant-legend').evaluate(e=>({wide:e.scrollWidth-e.clientWidth,tall:e.clientHeight,all:e.scrollHeight}))
  assert(list.wide<=1&&list.tall<=424&&list.all>list.tall,JSON.stringify(list))
  await p.close()
})
test('every checkbox and total matches the server, search and comparison still work',async()=>{
  const p=await user('Administrator')
  await open(p,'admin/staff')
  await button(p,'Role permissions').click()
  await p.waitForSelector('.grant-matrix')
  const matrix=await api('role-permissions')
  const cells=await p.locator('.grant-matrix td > button').evaluateAll(all=>all.map(b=>[b.dataset.role,b.dataset.permission,b.getAttribute('aria-pressed')==='true',b.disabled]))
  assert.equal(cells.length,roles.length*matrix.permissions.length)
  for(const [role,code,on,off] of cells){
    assert.equal(on,matrix.roles.find(r=>r.role===role).permissions.includes(code),role+' '+code)
    assert.equal(off,role==='Administrator',role+' '+code)
  }
  const totals=await p.locator('.grant-matrix tbody tr').evaluateAll(rows=>rows.map(r=>[r.querySelector('[data-role]').dataset.role,Number(r.querySelector('.grant-total').textContent)]))
  for(const [role,total] of totals)assert.equal(total,matrix.roles.find(r=>r.role===role).permissions.length,role)
  await p.getByLabel('Search permissions').fill('outpatient')
  assert.equal(await p.locator('.grant-matrix thead tr:last-child th:not([data-dim])').innerText(),'16')
  await p.getByLabel('Search permissions').fill('')
  const own=role=>new Set(matrix.roles.find(r=>r.role===role).permissions)
  await button(p,'Nurse').click();await button(p,'Receptionist').click()
  const a=own('Nurse'),b=own('Receptionist')
  assert.equal(Number(await p.locator('.grant-bar p b').innerText()),matrix.permissions.filter(x=>a.has(x.code)!==b.has(x.code)).length)
  await p.close()
})
test('real grant and revocation change menu, protected route and server access',async()=>{
  await open(admin,'admin/staff')
  await button(admin,'Role permissions').click()
  const role='PatientCareAssistant',code='DOCTOR_DIRECTORY_VIEW'
  const path='role-permissions/'+role+'/'+code
  const has=async()=> (await api('role-permissions')).roles.find(r=>r.role===role).permissions.includes(code)
  assert.equal(await has(),false,'use the unmodified synthetic role')
  const p=await user(role)
  const link=p.locator('.sidebar-nav a[href="#/doctors"]')
  const key=await login(role)
  const cell=admin.locator('[data-role='+role+'][data-permission='+code+']')
  try{
    await api('departments','GET',undefined,key,403)
    assert.equal(await link.count(),0)
    await cell.click()
    await admin.keyboard.press('Escape')
    assert.equal(await has(),false)
    for(const granted of [true,false]){
      await cell.click()
      const pending=admin.waitForResponse(r=>r.url().endsWith(path)&&r.request().method()===(granted?'PUT':'DELETE'))
      await admin.locator('dialog[open] button').last().click()
      assert.equal((await pending).status(),204)
      await api('departments','GET',undefined,key,granted?200:403)
      const probe=p.waitForResponse(r=>r.url().endsWith('/departments'))
      await p.evaluate(()=>window.dispatchEvent(new Event('focus')))
      await probe
      await link.waitFor({state:granted?'visible':'detached'})
      if(granted){await link.click();await p.waitForURL('**/#/doctors')}
      else {await open(p,'doctors');await p.waitForURL('**/#/home/'+role)}
    }
  }finally{
    if(await has())await api(path,'DELETE',undefined,token,204)
    await p.close()
  }
})
test('audit table renders nullable system actor (controlled response)',async()=>{
  const p=await user('Administrator')
  await p.waitForSelector('.dash-columns')
  await p.route('**/api/v1/audit-events?**',route=>route.fulfill({json:{
    items:[{id:1,occurredAt:new Date().toISOString(),action:'SYSTEM_EVENT',actor:null,actorRole:null,
      result:'SUCCESS',category:'SYSTEM',source:'application',entityId:null,entityType:null,extra:true}],total:1,limit:50,offset:0}}))
  await open(p,'admin/audit-logs')
  await p.waitForSelector('.audit-table tbody tr')
  assert.equal(await p.locator('.audit-table tbody td').nth(1).innerText(),'—')
  await p.close()
})
test('live appointment, submit recheck, duplicate rejection and cancellation',async()=>{
  const p=await user('Receptionist')
  const stamp=Date.now()
  const id=doctor.staffMemberId
  const nationalId='907'+String(stamp).slice(-8)
  await api('patients','POST',{firstName:'Mapqa',lastName:'Synthetic',nationalId,
    dateOfBirth:'1998-01-01',phone:'+905550000000',gender:'Male',conditionLevel:'MILD',address:'Synthetic'},token,201)
  const day=new Date(stamp+7*86400000)
  day.setUTCDate(day.getUTCDate()+(8-day.getUTCDay())%7)
  await open(p,'appointments')
  await p.getByLabel('Department',{exact:true}).selectOption({value:department.name})
  await p.getByLabel('Doctor',{exact:true}).selectOption(id)
  await p.locator('input[type=date]').first().fill(day.toISOString().slice(0,10))
  assert(await button(p,'Book appointment').isDisabled())
  await p.getByLabel('National ID',{exact:true}).count().then(async n=>{
    if(!n)await p.getByLabel('Search by',{exact:true}).selectOption('nationalId')
  })
  await p.getByLabel('National ID',{exact:true}).fill(nationalId)
  await button(p,'Search patients').click()
  await p.getByLabel('Existing patient').selectOption({index:1})
  await p.locator('.slot-blocks label').first().click()
  const check=p.waitForResponse(r=>r.url().includes('appointments/available-slots'))
  const booking=p.waitForResponse(r=>r.url().endsWith('/appointments')&&r.request().method()==='POST')
  await button(p,'Book appointment').click()
  const response=await booking
  assert.equal(response.status(),201)
  const row=await response.json()
  try{
    assert.equal((await check).status(),200)
    await api('appointments','POST',response.request().postDataJSON(),token,409)
  }finally{await api('appointments/'+row.id+'/cancel','POST');await p.close()}
})

test('live weekly plan, overlap, per-doctor draft and own schedule',async()=>{
  const p=await user('Administrator')
  await open(p,'admin/working-hours')
  const selected=p.locator('.doctor-switch button').filter({hasText:'Test Doctor'}).first()
  await selected.click()
  await p.waitForSelector('.week-block')
  const n=await p.locator('.week-block').count()
  await button(p,'Add time range for Monday').click()
  assert.equal(await p.locator('.week-editor [role=alert]').count(),0,'a new block uses free time')
  await p.locator('.week-block[aria-pressed=true]').press('ArrowUp')
  await p.locator('.week-editor [role=alert]').waitFor()
  assert.equal(await p.locator('.week-block[data-bad]').count(),2)
  assert(await button(p,'Save working hours').isDisabled())
  await p.locator('.doctor-switch button[aria-pressed=false]').first().click()
  await selected.click()
  await p.locator('.week-editor [role=alert]').waitFor()
  assert.equal(await p.locator('.week-block').count(),n+1)
  await button(p,'Discard changes').click()
  for(const width of [390,768,1366]){
    await p.setViewportSize({width,height:768})
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'week overflow '+width)
  }
  const track=p.locator('.week-track').nth(1)
  const box=await track.boundingBox()
  await p.mouse.move(box.x+10,box.y+box.height*.4)
  await p.mouse.down()
  await p.mouse.move(box.x+10,box.y+box.height*.6)
  await p.mouse.up()
  assert.equal(await p.locator('.week-block').count(),n+1)
  // Drag the new block to another day, stretch its end, then undo the stretch.
  const drawn=p.locator('.week-block[aria-pressed=true]')
  const label=await drawn.getAttribute('aria-label')
  const from=await drawn.boundingBox(),sunday=await p.locator('.week-track').nth(6).boundingBox()
  await p.mouse.move(from.x+from.width/2,from.y+from.height/2)
  await p.mouse.down()
  await p.mouse.move(sunday.x+sunday.width/2,from.y+from.height/2,{steps:5})
  await p.mouse.up()
  const moved=await drawn.getAttribute('aria-label')
  assert.equal(moved,label.replace('Tuesday','Sunday').replace(' · Overlap',''))
  const edge=await drawn.boundingBox()
  await p.mouse.move(edge.x+edge.width/2,edge.y+edge.height-3)
  await p.mouse.down()
  await p.mouse.move(edge.x+edge.width/2,edge.y+edge.height+40,{steps:4})
  await p.mouse.up()
  assert.notEqual(await drawn.getAttribute('aria-label'),moved)
  await button(p,'Undo').click()
  assert.equal(await p.locator('.week-block[aria-label="'+moved+'"]').count(),1)
  await shot(p,'weekly')
  const path='staff/'+doctor.staffMemberId+'/working-hours'
  const original=await api(path)
  try{
    const pending=p.waitForResponse(r=>r.url().endsWith(path)&&r.request().method()==='PUT')
    await button(p,'Save working hours').click()
    assert.equal((await pending).status(),200)
    const stored=(await api(path)).ranges
    assert.equal(stored.length,n+1)
    assert(stored.some(r=>r.dayOfWeek===7))
    await p.reload()
    await p.locator('.doctor-switch button').filter({hasText:'Test Doctor'}).first().click()
    await p.locator('.week-block[aria-label="'+moved+'"]').waitFor()
  }finally{await api(path,'PUT',{ranges:original.ranges})}
  await p.close()
  const own=await user('Doctor')
  await open(own,'schedule/today')
  await own.waitForSelector('.physician-timeline')
  await own.close()
})
test('overlap names both times, merges, and doctors switch by button and keyboard',async()=>{
  const p=await user('Administrator')
  await open(p,'admin/working-hours')
  await p.locator('.doctor-switch button').filter({hasText:'Test Doctor'}).first().click()
  await p.waitForSelector('.week-block')
  await button(p,'Add time range for Monday').click()
  await p.locator('.week-block[aria-pressed=true]').press('ArrowUp')
  const alert=p.locator('.week-clash')
  assert.match(await alert.innerText(),/Monday\s+\d\d:\d\d–\d\d:\d\d overlaps \d\d:\d\d–\d\d:\d\d/)
  await button(p,'Merge blocks').click()
  await alert.waitFor({state:'detached'})
  assert(await button(p,'Save working hours').isEnabled())
  await button(p,'Add time range for Sunday').click()
  const before=await p.locator('.week-block').count()
  await button(p,'Add 1 h break').click()
  assert.equal(await p.locator('.week-block').count(),before+1)
  await p.locator('.week-block[aria-label="Sunday 09:00–12:00"]').waitFor()
  await p.locator('.week-block[aria-label="Sunday 13:00–17:00"]').waitFor()
  await button(p,'Discard changes').click()
  const chosen=p.locator('.doctor-switch button[aria-pressed=true]')
  const first=await chosen.getAttribute('title')
  const move=await button(p,'Next doctor').isEnabled()?['Next doctor','ArrowUp']:['Previous doctor','ArrowDown']
  await button(p,move[0]).click()
  assert.notEqual(await chosen.getAttribute('title'),first)
  await chosen.press(move[1])
  assert.equal(await chosen.getAttribute('title'),first)
  await p.close()
})
test('door snaps to a wall, tools have keys, a dashboard bed opens on its plan',async()=>{
  const p=await user('Administrator')
  await p.waitForSelector('.bed-cells a')
  const link=p.locator('.bed-cells a').last()
  const label=(await link.getAttribute('aria-label')).split(' · ')[0]
  await link.click()
  await p.locator('.map-inspector strong').filter({hasText:label}).waitFor()
  assert(p.url().endsWith('#/wards/occupancy'),'no bed id in the address')
  await button(p,'Edit floor plan').click()
  const svg=p.locator('.map-window svg')
  await svg.press('5')
  assert.equal(await svg.getAttribute('data-tool'),'door')
  const room=await svg.locator('g[data-kind=room] .floor').first().boundingBox()
  await p.mouse.move(room.x+8,room.y+room.height/3)
  await p.locator('.plan-ghost').waitFor()
  await p.mouse.click(room.x+8,room.y+room.height/3)
  const gap=await svg.locator('g[data-kind=door][data-active=true] .door-gap').boundingBox()
  assert(gap.height>gap.width,'a door on a side wall is upright')
  assert(Math.abs(gap.x+gap.width/2-room.x)<4,'the door sits on the wall')
  await p.keyboard.down('Control')
  await p.mouse.wheel(0,-100)
  await p.keyboard.up('Control')
  await p.locator('.map-zoom').getByText('125%').waitFor()
  await p.close()
})
test('draw, resize and move, local reload, shared operational view',async()=>{
  const p=await user('Administrator')
  await open(p,'wards/occupancy')
  await button(p,'Edit floor plan').click()
  await button(p,'Draw room').click()
  const svg=p.locator('.map-window svg')
  const rect=await svg.boundingBox()
  const at=(x,y)=>p.mouse.move(rect.x+x*rect.width,rect.y+y*rect.height)
  await at(.2,.42);await p.mouse.down();await at(.82,.73);await p.mouse.up()
  const room=svg.locator('g[data-kind=room]').last()
  await room.waitFor()
  const width=await room.locator('rect').getAttribute('width')
  await room.press('Shift+ArrowRight')
  assert.notEqual(width,await room.locator('rect').getAttribute('width'))
  const bed=svg.locator('g[data-kind=bed]').first()
  const before=await bed.getAttribute('transform')
  await bed.press('ArrowRight')
  const moved=await bed.getAttribute('transform')
  assert.notEqual(before,moved)
  await button(p,'Draw wall').click()
  await button(p,'Add at center').click()
  const wall=p.locator('svg [data-kind=wall]').first()
  await wall.waitFor()
  const origin=await wall.getAttribute('transform')
  await wall.press('ArrowDown')
  assert.notEqual(await wall.getAttribute('transform'),origin)
  await button(p,'Undo drawing').click()
  assert.equal(await wall.getAttribute('transform'),origin)
  await button(p,'Redo drawing').click()
  assert.notEqual(await wall.getAttribute('transform'),origin)
  await room.press('Enter')
  await p.locator('.map-inspector select').selectOption('isolation')
  await p.getByLabel('Number',{exact:true}).fill('7')
  await shot(p,'map')
  await button(p,'Save').click()
  await p.reload()
  await room.waitFor()
  assert.equal(await bed.getAttribute('transform'),moved)
  await open(p,'wards/management')
  const same=async()=>{
    const found=p.locator('.map-board g[data-tag=isolation]').first()
    await found.waitFor()
    assert.equal(await found.locator('text').textContent(),'Isolation room 7')
    assert.equal(await p.locator('.map-board g[data-kind=bed]').first().getAttribute('transform'),moved)
  }
  await same()
  await open(p,'wards/admissions')
  await same()
  assert.equal(await p.evaluate(()=>Object.entries(localStorage).filter(([k])=>k.startsWith('hms.plan')).every(([,v])=>!/label|patient[A-Z]|reason/i.test(v))),true)
  await p.close()
})
test('inpatient loop on the plan: admit, discharge, clean, available',async()=>{
  const p=await user('Administrator')
  const nationalId='906'+String(Date.now()).slice(-8)
  await api('patients','POST',{firstName:'Planqa',lastName:'Synthetic',nationalId,dateOfBirth:'1990-01-01',phone:'+905550000001',
    gender:'Female',conditionLevel:'MILD',address:'Synthetic'},token,201)
  await open(p,'wards/admissions')
  await p.getByLabel('Search by',{exact:true}).selectOption('nationalId')
  await p.getByLabel('National ID',{exact:true}).fill(nationalId)
  await button(p,'Search patients').click()
  await p.getByLabel('Existing patient').selectOption({index:1})
  const ward=(await api('wards')).find(w=>w.beds.some(b=>b.status==='AVAILABLE')),bed=ward.beds.find(b=>b.status==='AVAILABLE')
  const state=async()=>(await api('wards')).flatMap(w=>w.beds).find(b=>b.id===bed.id).status
  await p.locator('.ward-tabs button').filter({hasText:ward.name}).click()
  const shape=p.locator('.map-board g[data-id="'+bed.id+'"]')
  await shape.click()
  await p.locator('.map-side').getByRole('button',{name:'Admit patient',exact:true}).click()
  await p.locator('dialog[open] button').last().click()
  await p.locator('.map-board g[data-id="'+bed.id+'"][data-status=OCCUPIED]').waitFor()
  assert.equal(await state(),'OCCUPIED')
  await p.locator('.map-side').getByRole('button',{name:'Discharge patient',exact:true}).click()
  await p.locator('dialog[open] button').last().click()
  await p.locator('.map-board g[data-id="'+bed.id+'"][data-status=CLEANING]').waitFor()
  assert.equal(await state(),'CLEANING')
  await open(p,'wards/cleaning')
  await p.locator('.cleaning-board g[data-id="'+bed.id+'"]').click()
  await p.locator('dialog[open] button').last().click()
  for(let i=0;i<20&&await state()!=='AVAILABLE';i++)await p.waitForTimeout(100)
  assert.equal(await state(),'AVAILABLE')
  await p.close()
})
test('shift timeline creates, edits and deletes a real shift',async()=>{
  const p=await user('Administrator')
  await open(p,'admin/physician-shifts')
  await p.waitForSelector('.shift-row')
  await button(p,'Show all doctors').click()
  await p.getByLabel('Find by name').fill('Test Doctor')
  // A week far ahead is free of seeded shifts.
  for(let i=0;i<9;i++)await button(p,'Next week').click()
  assert.equal(await p.locator('.shift-block').count(),0)
  // The API lists one week by default, so ask for the days on screen.
  const date=days=>new Date(Date.now()+days*86400000).toISOString().slice(0,10)
  const list=()=>api('shifts?from='+date(62)+'&to='+date(71))
  const before=(await list()).length
  await p.locator('.shift-row .shift-cell').nth(5).click()
  await button(p,'Save shift').click()
  const block=p.locator('.shift-block').filter({hasText:'08:00'}).last()
  await p.locator('dialog.edit-dialog').waitFor({state:'detached'})
  await block.waitFor()
  assert.equal((await list()).length,before+1)
  await block.click()
  await button(p,'Delete shift').click()
  await p.locator('dialog[open]').last().locator('button').last().click()
  await p.locator('dialog.edit-dialog').waitFor({state:'detached'})
  for(let i=0;i<20&&(await list()).length!==before;i++)await p.waitForTimeout(100)
  assert.equal((await list()).length,before)
  await p.close()
})
// Builds a number that passes the public checksum. It belongs to no one: the digits come from the clock.
function syntheticNationalId(){
  const d=('9'+String(Date.now()).slice(-8)).split('').map(Number)
  const odd=d[0]+d[2]+d[4]+d[6]+d[8], even=d[1]+d[3]+d[5]+d[7]
  d.push((((odd*7-even)%10)+10)%10)
  d.push((odd+even+d[9])%10)
  return d.join('')
}
const sizes=[[1920,1080],[1440,900],[1280,720],[768,1024],[390,844]]
const looks=[['en','light'],['en','dark'],['tr','light'],['tr','dark']]
async function look(p,language,theme){
  if(await p.evaluate(()=>document.documentElement.lang)!==language)await p.locator('[data-language]').first().click()
  await p.locator('.theme-toggle button').nth(theme==='dark'?1:0).click()
}
test('registration uses the width, shows no backend notes and keeps entries at every size',async()=>{
  const p=await user('Administrator')
  await open(p,'patients/register')
  await p.fill('[name=firstName]','Synthetic')
  await p.locator('.registration-relative input[type=checkbox]').check()
  for(const [language,theme] of looks){
    await look(p,language,theme)
    for(const [width,height] of sizes){
      await p.setViewportSize({width,height})
      const view=await p.evaluate(()=>{
        const box=s=>document.querySelector(s).getBoundingClientRect(), main=box('.workspace-content')
        const cells=[...document.querySelectorAll('.registration-form :is(input:not([type=checkbox]),select,textarea,button)')].filter(e=>e.checkVisibility())
        return {overflow:document.documentElement.scrollWidth-innerWidth,
          text:document.querySelector('main').innerText, first:document.querySelector('[name=firstName]').value,
          details:box('.registration-details').top, contact:box('.registration-contact').top, relative:box('.registration-relative').top,
          used:box('.registration-form').width/main.width, bottom:box('.registration-actions').bottom,
          clipped:cells.filter(e=>{const c=e.getBoundingClientRect();return c.width<20||c.right>innerWidth||c.left<0}).map(e=>e.name||e.type+' '+e.className)}
      })
      const where=[language,theme,width].join(' ')
      assert.deepEqual([view.overflow<=0,view.clipped],[true,[]],where)
      assert.equal(view.first,'Synthetic')
      assert.doesNotMatch(view.text,/hospital-wide|does not provide|hastane genelinde/i)
      if(language==='tr')assert.doesNotMatch(view.text,/Patient details|Contact information|Required fields|Relative contact|Use synthetic/)
      if(width>=1280){assert(Math.abs(view.details-view.contact)<1,where);assert(view.used>.9,where+' '+view.used);assert(view.bottom<=height,where+' '+view.bottom)}
      if(width===1920)assert(Math.abs(view.details-view.relative)<1,where)
      if(width===390)assert(view.contact>view.details,where)
      if(language==='tr'&&theme==='dark')await shot(p,'register-relative-'+width)
    }
  }
  await p.close()
})
test('registration validation, keyboard order and a real save still work',async()=>{
  const p=await user('Administrator')
  await open(p,'patients/register')
  let posts=0
  p.on('request',r=>{if(r.method()==='POST'&&r.url().endsWith('/patients'))posts++})
  const invalid=()=>p.locator('.registration-form [aria-invalid=true]').evaluateAll(all=>all.map(e=>e.name).filter(Boolean))
  await button(p,'Register patient').click()
  assert.deepEqual(await invalid(),['firstName','lastName','nationalId','dateOfBirth','gender','conditionLevel','phone','address'])
  assert.equal(await p.evaluate(()=>document.activeElement.name),'firstName')
  await shot(p,'register-errors')
  const id=syntheticNationalId()
  await p.fill('[name=firstName]','Regqa')
  await p.keyboard.press('Tab');assert.equal(await p.evaluate(()=>document.activeElement.name),'lastName')
  await p.keyboard.type('Synthetic');await p.keyboard.press('Tab')
  assert.equal(await p.evaluate(()=>document.activeElement.name),'nationalId')
  await p.keyboard.type(id.slice(0,10)+(Number(id[10])+1)%10)
  await p.fill('[name=dateOfBirth]','2999-01-01')
  await p.selectOption('[name=gender]','Female')
  await p.selectOption('[name=conditionLevel]','ADVANCED')
  await p.fill('[name=phone]','123')
  await p.fill('[name=address]','Synthetic address')
  await button(p,'Register patient').click()
  const wrong=await invalid()
  for(const name of ['nationalId','dateOfBirth','phone','relativeFullName','relativeRelationship','relativePhone'])assert(wrong.includes(name),name)
  assert.equal(posts,0)
  await p.fill('[name=nationalId]',id)
  await p.fill('[name=dateOfBirth]','1990-02-03')
  await p.fill('[name=phone]','05550000000')
  await p.fill('[name=relativeFullName]','Synthetic Relative')
  await p.fill('[name=relativeRelationship]','Sibling')
  await p.fill('[name=relativePhone]','05550000001')
  await p.getByText('11 / 11').waitFor()
  await button(p,'Register patient').click()
  await p.getByText('Patient registered successfully.').first().waitFor()
  assert.equal(posts,1)
  await look(p,'tr','light')
  const text=await p.locator('.registration-success').innerText()
  assert.match(text,/İleri/);assert.doesNotMatch(text,/advanced|mild|moderate/i)
  assert.match(await p.locator('.page-heading a').innerText(),/: 1$/)
  await shot(p,'register-success')
  await p.locator('.page-heading a').click()
  await p.getByLabel('Ad',{exact:true}).check()
  const recent=await p.locator('.patient-list--session').innerText()
  assert.match(recent,/İleri/);assert.doesNotMatch(recent,/advanced/i)
  const tops=await p.evaluate(()=>['#patient-search-query','.patient-search-actions button'].map(s=>document.querySelector(s).getBoundingClientRect()).map(r=>r.top+r.height/2))
  assert(Math.abs(tops[0]-tops[1])<8,'search button sits beside its field '+tops)
  await p.close()
})
test('laboratory shows one honest unavailable state with working links',async()=>{
  // The backend has no laboratory route, so its default rule refuses the path.
  assert([403,404].includes((await fetch(base+'/api/v1/lab-orders',{headers:{Authorization:'Bearer '+token}})).status))
  for(const role of ['Administrator','LabTechnician']){
    const p=await user(role)
    await open(p,'laboratory/worklist')
    for(const [language,theme] of looks){
      await look(p,language,theme)
      for(const [width,height] of sizes){
        await p.setViewportSize({width,height})
        const main=p.locator('main')
        assert.equal(await main.locator('.empty-state').count(),1)
        assert.equal(await main.locator('table,form,input,[role=alert]').count(),0)
        assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&document.documentElement.scrollHeight<=innerHeight+1),[role,language,theme,width].join(' '))
        const text=await main.innerText()
        assert.equal(text.match(language==='tr'?/henüz bağlı değil/g:/not connected yet/g).length,1)
        if(language==='tr')assert.doesNotMatch(text,/laboratory|results/i)
      }
    }
    const links=await p.locator('.empty-state a').evaluateAll(all=>all.map(a=>a.getAttribute('href')))
    for(const link of links){
      await p.goto(base+'/'+link)
      await p.locator('main h1').first().waitFor()
      assert(p.url().endsWith(link))
    }
    assert.equal(links.length>0,role==='Administrator')
    await p.close()
  }
})
test('high-volume activity charts match an independent count of the server records',async t=>{
  const day=ms=>new Date(ms+3*3600000).toISOString().slice(0,10),group=row=>row.result==='FAILURE'||['LOGIN_FAILURE','PERMISSION_DENIED'].includes(row.action)?2:row.category==='DATA'?0:1
  const from=day(Date.now()-86400000)
  const volume=(await api('audit-events?limit=1&from='+from)).total
  if(volume<=10000){t.skip('needs more than 10,000 audit records in the last two hospital days, found '+volume);return}
  const p=await user('Administrator')
  await open(p,'home')
  let reads=0
  p.on('request',r=>{if(r.url().includes('/audit-events?'))reads++})
  // The host and the server clock may differ a little.
  const earliest=Date.now()-3000
  await p.reload()
  await p.waitForSelector('.dash-columns',{timeout:30000})
  const latest=Date.now()+3000
  const shown=(await p.locator('.dash-columns').getAttribute('aria-label')).match(/\d+/g).map(Number)
  const missing=await p.locator('.dash-columns [data-missing]').count()
  assert(reads<=60,'dashboard used '+reads+' audit requests')
  // Count again without the application code: read from the oldest record so that new records cannot move the pages.
  const rows=new Map()
  for(let page,offset=0;;offset+=400){
    page=await api('audit-events?limit=500&from='+from+'&offset='+offset)
    for(const row of page.items)rows.set(row.id,row)
    if(offset+500>=page.total)break
  }
  const count=(after,until)=>[0,1,2].map(i=>[...rows.values()].filter(row=>group(row)===i&&Date.parse(row.occurredAt)>after&&Date.parse(row.occurredAt)<=until).length)
  const least=count(latest-86400000,earliest),most=count(earliest-86400000,latest)
  console.log('audit records',volume,'dashboard requests',reads,'shown',shown.join('/'),'server between',least.join('/'),'and',most.join('/'))
  assert.equal(missing,0)
  for(const i of [0,1,2])assert(shown[i]>=least[i]&&shown[i]<=most[i],'group '+i)
  reads=0
  await open(p,'admin/audit-logs')
  const chart=p.locator('.insight').first()
  await chart.locator('.columns, ol, ul, svg').first().waitFor({timeout:30000})
  assert(!/unavailable|kullanılamıyor/i.test(await chart.innerText()))
  assert(reads<=6,'audit page used '+reads+' audit requests after the dashboard')
  await p.close()
})
test('every shift shows its full start and end time at every size, also at the right edge',async()=>{
  const p=await user('Administrator')
  await open(p,'admin/physician-shifts')
  await p.waitForSelector('.shift-row')
  const date=days=>new Date(Date.now()+3*3600000+days*86400000).toISOString().slice(0,10)
  // The reported case: a night shift that starts at 20:00 on the last visible day. Weeks far ahead are free.
  const night=await api('shifts','POST',{physicianId:doctor.staffMemberId,shiftType:'NIGHT',startsAt:date(76)+'T20:00:00+03:00',endsAt:date(77)+'T08:00:00+03:00',note:null},token,201)
  const problems=()=>p.evaluate(()=>{
    const found=[],rect=e=>e.getBoundingClientRect(),text=e=>{const r=document.createRange();r.selectNodeContents(e);return r.getBoundingClientRect()}
    const hit=(a,b)=>a.left<b.right-1&&b.left<a.right-1&&a.top<b.bottom-1&&b.top<a.bottom-1
    for(const row of document.querySelectorAll('.shift-row')){
      const blocks=[...row.querySelectorAll('.shift-block')],track=blocks.length&&rect(blocks[0].parentElement)
      for(const block of blocks){
        const label=block.querySelector('span'),box=text(label),name=label.innerText.replace(/\s+/g,' ')
        const [start,end]=block.getAttribute('aria-label').match(/\d\d:\d\d/g)
        if(!label.innerText.includes(start)||!label.innerText.includes(end))found.push('missing '+name)
        if(!block.title.includes(start+'–'+end))found.push('tooltip '+name)
        if(getComputedStyle(block).overflow!=='visible')found.push('clipping '+name)
        if(box.left<track.left-.5||box.right>track.right+.5||box.top<track.top-.5||box.bottom>track.bottom+.5)found.push('outside the row '+name)
        const own=rect(block)
        if(['inside','stacked'].includes(block.dataset.label)&&(box.left<own.left||box.right>own.right+.5||box.top<own.top-.5||box.bottom>own.bottom+.5))found.push('outside its block '+name)
        for(const other of blocks)if(other!==block&&(hit(box,rect(other))||hit(box,text(other.querySelector('span')))))found.push('covered '+name)
      }
    }
    return found
  })
  try{
    for(const [language,theme] of looks){
      await look(p,language,theme)
      for(const [width,height] of sizes){
        await p.setViewportSize({width,height})
        await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))))
        assert(await p.locator('.shift-block').count()>0)
        assert.deepEqual(await problems(),[],width+' '+language+' '+theme)
      }
    }
    await p.setViewportSize({width:1280,height:720})
    for(let i=0;i<10;i++)await p.locator('.shift-week button').last().click()
    const block=p.locator('.shift-block[data-label=before]').filter({hasText:'20:00'})
    await block.waitFor()
    for(const [width,height] of sizes){
      await p.setViewportSize({width,height})
      await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))))
      assert.equal(await block.locator('span').innerText(),'20:00–08:00')
      assert.deepEqual(await problems(),[],'right edge '+width)
    }
  } finally { await api('shifts/'+night.id,'DELETE',undefined,token,204) }
  await p.close()
})
test('mobile navigation, tablet and bilingual switching',async()=>{
  const p=await user('Administrator')
  await p.setViewportSize({width:390,height:844})
  await p.locator('.menu-toggle').click()
  await p.locator('.sidebar-nav a[href="#/patients/register"]').click()
  await p.fill('[name=firstName]','Synthetic')
  await p.locator('[data-language=en]').click()
  await p.getByText('Hasta bilgileri',{exact:true}).first().waitFor()
  assert.equal(await p.inputValue('[name=firstName]'),'Synthetic')
  await shot(p,'mobile')
  for(const [width,height] of [[390,844],[768,1024],[1440,900]]){
    await p.setViewportSize({width,height})
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  }
  await p.close()
})
test('all roles use real navigation and enforce administrator boundary',async()=>{
  for(const role of roles){
    const p=await user(role)
    await open(p,'admin/staff')
    if(role!=='Administrator')await p.waitForURL('**/#/home/'+role)
    else await p.waitForSelector('.staff-pane')
    await p.close()
  }
})
test('every page of every role fits its viewport in both languages and themes',async()=>{
  const looks=[['en','light',1366,768],['tr','dark',768,1024],['tr','light',390,844],['en','dark',1440,900]]
  let pages=0
  await Promise.all([0,1,2].map(async lane=>{
    for(let i=lane;i<roles.length;i+=3){
      const p=await user(roles[i])
      const links=await p.locator('.sidebar-nav a').evaluateAll(all=>all.map(a=>a.getAttribute('href')))
      for(const [language,theme,width,height] of looks){
        await p.setViewportSize({width,height})
        if(await p.evaluate(()=>document.documentElement.lang)!==language)await p.locator('[data-language]').first().click()
        await p.locator('.theme-toggle button').nth(theme==='dark'?1:0).click()
        for(const link of links){
          await p.goto(base+'/'+link)
          await p.locator('main h1').first().waitFor()
          await settled(p)
          const view=await p.evaluate(()=>[document.documentElement.scrollWidth-innerWidth,document.documentElement.lang,document.documentElement.dataset.theme])
          assert(view[0]<=0,[roles[i],link,language,theme,width,'overflow',view[0]].join(' '))
          assert.deepEqual(view.slice(1),[language,theme])
          pages++
        }
      }
      await p.close()
    }
  }))
  console.log('views checked',pages)
})
test('no unexpected HTTP, network, console or page failures',()=>assert.deepEqual(faults,[]))
