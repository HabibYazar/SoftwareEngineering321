import { t } from '../i18n'
import { useCallback, useState, type ReactNode } from 'react'
import { useResource } from '../components/useResource'
import { Button } from '../components/ui'
import type { Metric } from '../components/MetricChart'
import { formatDateOnly } from '../components/dateOnly'
import { hospitalDate, type AppointmentService } from '../appointments/model'
import type { ApiAuditService, ApiStaffService } from '../admin/httpAdminService'
import type { SprintServices } from '../sprintWorkflows/model'
import type { DirectoryServices } from '../staff/service'
import { bedStatusLabels } from '../wards/inventory'
import { activity, appointmentsBy, counts, duties } from './metrics'
import { workingDays } from '../sprintWorkflows/model'
import { shiftLabels } from '../admin/shifts/model'
import './charts.css'

export function Chart({ title, items, kind='bars', href, children }: {
  title:string; items:Metric[]; kind?:'bars'|'ring'|'stack'|'hours'; href?:string; children?:ReactNode
}) {
  const sum = items.reduce((s,v)=>s+v.value,0)
  const max = Math.max(1,...items.map(v=>v.value))
  const palette=['var(--accent)','var(--success)','#bc8b35','#a781db','#dc697b','#42abb5','#77869d','#ca739d']
  let end=0
  const stops=items.map(({value},i)=>{
    const start=end
    end+=value/(sum||1)*100
    return palette[i%palette.length]+' '+start+'% '+end+'%'
  })
  return <section className={'insight '+kind}>
    <header><h3>{href ? <a href={'#'+href}>{t(title)} ↗</a> : title}</h3><b>{sum}</b></header>
    {children}
    {!items.length ? <p>{t("No records for this period.")}</p> : <>
      {sum>0 && (kind==='ring'||kind==='stack') && <div className="distribution" aria-hidden="true"
        style={{backgroundImage:(kind==='ring'?'conic-gradient(':'linear-gradient(to right,')+stops.join(',')+')'}} />}
      <ul aria-label={t(title)} tabIndex={0}>{items.map(({label,value},i)=><li key={label+i} title={t(label)+' · '+value}>
        <span>{t(label)}</span><strong>{value}</strong>
        <i style={{background:palette[i%palette.length],width:kind==='bars'?value/max*100+'%':undefined,
          height:kind==='hours'?Math.max(2,value/max*62)+'px':undefined}}/>
      </li>)}</ul>
    </>}
  </section>
}

function Data<T>({load,version,children}: {load:(signal:AbortSignal)=>Promise<T>;version:number;children:(value:T)=>ReactNode}) {
  const {state,retry}=useResource(load,version)
  if (state.status==='success') return children(state.data)
  if (state.status==='error') return <div className="insight" role="alert">
    <p>{t(state.error instanceof Error && /denied|permission|access|403/i.test(state.error.message) ? 'Access denied.' : 'Analytics unavailable.')}</p>
    <Button variant="secondary" onClick={retry}>{t("Retry")}</Button></div>
  return <p className="insight" role="status">{t("Loading analytics…")}</p>
}
export function AuditChart({service,version}:{service:ApiAuditService;version:number}) {
  const load=useCallback((signal:AbortSignal)=>activity(service,signal),[service])
  return <Data load={load} version={version}>{items=><Chart kind="hours" title={t("Audit events · last 24 hours")} items={items} href="/admin/audit-logs">
    <small>{t("Two-hour intervals · Türkiye Time (UTC+03:00)")}</small></Chart>}</Data>
}

export function InventoryChart({beds}:{beds:{status:keyof typeof bedStatusLabels}[]}) {
  return <Chart kind="stack" title={t("Bed inventory")} items={Object.entries(bedStatusLabels).map(([status,label])=>({
    label,value:beds.filter(b=>b.status===status).length}))} href="/wards/occupancy"/>
}

export function ShiftChart({sprint,version,day=hospitalDate(),doctor,directory}:{sprint:SprintServices;directory?:DirectoryServices;version:number;day?:string;doctor?:string}) {
  const load=useCallback(async(signal:AbortSignal)=>{
    const shifts=await sprint.shifts!.list(signal,{from:day,to:day})
    return duties(doctor?shifts.filter(s=>s.clinicianId===doctor):shifts,day)
  },[sprint,day,doctor])
  return sprint.shifts && <Data load={load} version={version}>{data=><><Chart title={t("Shifts")} items={data.types.map(item=>({...item,label:shiftLabels[item.label as keyof typeof shiftLabels]}))} kind="stack" href="/admin/physician-shifts">
    <p>{data.scheduled.size} {t("scheduled doctors")} {day===hospitalDate() && <> · {data.active.size} {t("on shift now")}</>}</p>
  </Chart>
  {directory && data.scheduled.size>0 && <DutyDepartments ids={data.scheduled} directory={directory} version={version}/>}
  </>}</Data>
}

function DutyDepartments({ids,directory,version}:{ids:Set<string>;directory:DirectoryServices;version:number}) {
  const load=useCallback((signal:AbortSignal)=>directory.doctors.listClinicians(null,signal),[directory])
  return <Data load={load} version={version}>{rows=><Chart title={t('Doctors scheduled by department')}
    items={counts([...ids].map(id=>rows.find(row=>row.id===id)?.department??'Unknown'))}/>}</Data>
}

export function DayAvailability({services,doctor,day,version}:{services:SprintServices;doctor:string;day:string;version:number}) {
  const load=useCallback((signal:AbortSignal)=>services.hours!.list(doctor,signal),[services,doctor])
  const slots=useCallback((signal:AbortSignal)=>services.appointments!.available(doctor,day,signal),[services,doctor,day])
  const weekday=workingDays[(new Date(day+'T12:00:00Z').getUTCDay()+6)%7]
  return <section className="insight">
    <h3>{t('Schedule details')} · {t('Türkiye Time (UTC+03:00)')}</h3>
    {services.hours && <Data load={load} version={version}>{rows=><p>{t('Weekly hours')} · {t(weekday)} · {
      rows.filter(row=>row.day===weekday).map(row=>row.start+'–'+row.end).join(', ') || t('No hours')
    }</p>}</Data>}
    {day>=hospitalDate() && <Data load={slots} version={version}>{rows=><p>{rows.length
      ? t('Verified slots')+' · '+rows.length : t('No bookable slots')}</p>}</Data>}
  </section>
}

export function Comparison({service,version,day=hospitalDate(),directory}:{service:AppointmentService;version:number;day?:string;directory:DirectoryServices}) {
  const [ids,setIds]=useState<string[]>([])
  const [enabled,setEnabled]=useState(false)
  const list=useCallback((signal:AbortSignal)=>directory.doctors.listClinicians(null,signal),[directory])
  const load=useCallback(async(signal:AbortSignal)=>{
    const rows=[]
    for(const id of ids) {
      signal.throwIfAborted()
      rows.push(...await service.schedule({clinicianId:id,date:day},signal))
    }
    return rows
  },[ids,service,day])
  return <details className="insight comparison" onToggle={e=>setEnabled(e.currentTarget.open)}>
    <summary>{t("Compare appointments ·")} {formatDateOnly(day)}</summary>
    {enabled && directory && <Data load={list} version={version}>{doctors=>{
      return <>
        <p>{t("Select up to five doctors. Counts include cancellations and cover the selection only.")}</p>
        <div className="compare-list">{doctors.map(doc=><label key={doc.id}><input type="checkbox" checked={ids.includes(doc.id)}
          disabled={ids.length>=5&&!ids.includes(doc.id)} onChange={e=>setIds(e.target.checked?[...ids,doc.id]:ids.filter(id=>id!==doc.id))}/>
          {doc.displayName} · {doc.department}</label>)}</div>
        {ids.length>0 && <Data load={load} version={version}>{rows=>{
          const groups=appointmentsBy(rows,doctors)
          return <div className="insights"><Chart title={t("By doctor")} items={groups.doctors}/>
            <Chart title={t("By department")} items={groups.departments} kind="ring"/><Chart title={t("Appointment status")} items={groups.statuses} kind="stack"/></div>
        }}</Data>}
      </>
    }}</Data>}
  </details>
}

export function Missing({lab=false}:{lab?:boolean}) {
  return <aside className="insight missing"><h3>{t(lab?'Tests completed today':'Registered patients')}</h3>
    <small>{t(lab?'Live laboratory data unavailable.':'The service does not provide a hospital-wide patient count.')}</small></aside>
}

export function Management({staff,audit,sprint,version,directory}:{directory?:DirectoryServices;staff?:ApiStaffService|null;audit?:ApiAuditService|null;sprint:SprintServices;version:number}) {
  const load=useCallback((signal:AbortSignal)=>staff!.list(signal),[staff])
  return <div className="insights management-charts">
    {staff && <Data load={load} version={version}>{rows=><Chart title={t("Staff accounts")} items={counts(rows.map(row=>row.role))} kind="ring" href="/admin/staff"/>}</Data>}
    <ShiftChart directory={directory} sprint={sprint} version={version}/>
    {audit && <AuditChart service={audit} version={version}/>}
    <Missing/><Missing lab/>
  </div>
}
