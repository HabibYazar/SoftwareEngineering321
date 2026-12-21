import { t, dateLocale } from '../i18n'
import { useCallback, useRef, useState } from 'react'
import { PatientPicker } from '../appointments/AppointmentsPage'
import type { PatientChoice } from '../appointments/model'
import { wardOccupancyPath } from '../auth/routing'
import { useFeedback } from '../components/FeedbackProvider'
import type { RegisterHeaderRefresh } from '../components/refresh'
import { RefreshControl, useRefreshableResource } from '../components/refreshFeedback'
import { useResource } from '../components/useResource'
import { Alert, Button, Card, TextField } from '../components/ui'
import { WorkflowError } from '../sprintWorkflows/http'
import { Resource, SelectField, useAction, WorkflowPage } from '../sprintWorkflows/ui'
import type { Ward, WardService } from '../sprintWorkflows/model'
import { elapsed } from '../wards/elapsed'
import { WardPlan, WardTabs } from '../wards/WardPlan'
import type { Admission, AdmissionsService } from './model'

const hospitalTime = () => new Intl.DateTimeFormat(dateLocale(), { timeZone: 'Europe/Istanbul', dateStyle: 'short', timeStyle: 'short' })

export function AdmissionsPage({ service, wards, demo, canManage, registerHeader }: {
  service: AdmissionsService | null; wards?: WardService | null; demo: boolean; canManage: boolean; registerHeader?: RegisterHeaderRefresh
}) {
  return <WorkflowPage title={t("Admissions")} description={t("Review inpatient admissions and bed assignments.")} demo={demo}>
    {service ? <AdmissionsWorkflow service={service} wards={wards ?? null} canManage={canManage} demo={demo} registerHeader={registerHeader} />
      : <>
        {canManage && <Card className="sprint-stack"><h2>{t("Admit a patient")}</h2>
          <div className="admin-filters">
            <TextField label={t("Patient search")} type="search" disabled />
            <SelectField label={t("Ward")} value="" disabled><option value="">{t("Unavailable")}</option></SelectField>
            <SelectField label={t("Available bed")} value="" disabled><option value="">{t("Unavailable")}</option></SelectField>
            <div className="admin-actions"><Button disabled>{t("Admit patient")}</Button></div>
          </div>
        </Card>}
        <Card className="sprint-stack"><h2 id="admissions-unavailable">{t("Current admissions")}</h2>
          <Alert>{t("Inpatient admissions and discharge are unavailable in this release. The admissions list requires a server API.")}</Alert>
          <AdmissionTable rows={[]} heading="admissions-unavailable" unavailable canDischarge={canManage} />
          <p><a href={'#' + wardOccupancyPath}>{t("View ward occupancy")}</a> {t("for the current bed census.")}</p>
        </Card>
      </>}
  </WorkflowPage>
}

function AdmissionsWorkflow({ service, wards, canManage, demo, registerHeader }: {
  service: AdmissionsService; wards: WardService | null; canManage: boolean; demo: boolean; registerHeader?: RegisterHeaderRefresh
}) {
  const [patient, setPatient] = useState<PatientChoice | null>(null)
  const [wardId, setWardId] = useState('')
  const picker = useRef<HTMLDivElement>(null)
  const [bedId, setBedId] = useState('')
  const [revision, setRevision] = useState(0)
  const action = useAction()
  const { confirm } = useFeedback()
  const loadAdmissions = useCallback((signal: AbortSignal) => service.list(signal), [service])
  const loadBeds = useCallback((signal: AbortSignal) => service.availableBeds(signal), [service])
  const admissions = useRefreshableResource(loadAdmissions, 'Admissions', demo, revision)
  const loadWards = useCallback((signal: AbortSignal) => wards!.list(signal), [wards])
  const census = useResource(wards ? loadWards : null, revision)
  const beds = useResource(canManage && !wards ? loadBeds : null, revision)
  const prefix = demo ? 'Demo: ' : ''
  const refresh = () => setRevision(previous => previous + 1)

  function reconcile(error: unknown) {
    if (error instanceof WorkflowError && ['BED_NOT_AVAILABLE', 'ADMISSION_STATE_CONFLICT'].includes(error.code)) {
      setBedId('')
      refresh()
    }
  }

  function discharge(row: Admission) {
    if (action.pending()) return
    confirm({ title: 'Discharge patient?', description: t('Discharge') + ' · ' + row.patientName + ' · ' + row.bedLabel + '.'
      + ' The bed will wait for cleaning.',
      action: 'Discharge patient', danger: true }, () => void action.run(signal => service.discharge(row.id, signal), saved => {
      refresh()
      return prefix + t('Patient discharged') + (saved.dischargedAt ? ' · ' + hospitalTime().format(new Date(saved.dischargedAt)) : '')
        + t('. The bed is waiting for cleaning.')
    }, reconcile))
  }

  function admit(target: { id: string; name: string; wardId?: string }) {
    if (!patient || action.pending()) return
    confirm({ title: 'Confirm admission?', description: patient.name + ' · ' + target.name, action: 'Admit patient' }, () => void action.run(async signal => {
      const latest = await service.availableBeds(signal)
      if (!latest.some(bed => bed.id === target.id && (!target.wardId || bed.wardId === target.wardId))) {
        throw new WorkflowError('The selected bed is no longer available in this ward.', 'BED_NOT_AVAILABLE')
      }
      return service.admit(patient.id, target.id, signal)
    }, saved => {
      setBedId(''); setPatient(null); refresh()
      return prefix + t('Patient admitted to') + ' ' + saved.wardName + ' · ' + saved.bedLabel + '.'
    }, reconcile))
  }
  const open = admissions.display.state.status === 'success' ? admissions.display.state.data.filter(row => !row.dischargedAt) : []
  const occupant = (ward: Ward, bed: { id: string; label: string }) => open.find(row => row.bedId ? row.bedId === bed.id
    : row.wardName === ward.name && row.bedLabel === bed.label)

  return <>
    {wards && <div className="admission-board">
      {canManage && <Card className="admission-patient"><h2>{t("Admit a patient")}</h2>
        <div ref={picker} className="admission-picker"><PatientPicker service={service} selected={patient} onSelect={setPatient} disabled={action.busy} /></div>
        <ol className="admission-steps"><li data-done={!!patient || undefined}>{t('Choose a patient')}</li><li>{t('Choose a free bed on the plan.')}</li></ol>
      </Card>}
      {census.state.status === 'error' && !census.lastSuccess && <Alert tone="error">{t('The floor plan could not be loaded.')}</Alert>}
      {census.lastSuccess && (() => {
        const rows = census.lastSuccess.data
        const ward = rows.find(item => item.id === wardId) ?? rows[0]
        if (!ward) return <p role="status">{t("No wards to display.")}</p>
        return <div className="admission-plan"><WardTabs wards={rows} value={ward.id} onChange={setWardId} />
          <WardPlan key={ward.id + ward.beds.length} ward={ward} allowEdit={false} actions={bed => {
            if (bed.status === 'AVAILABLE') return canManage && <>
              <small>{patient ? patient.name : t('Choose a patient first.')}</small>
              <button type="button" className="primary" disabled={!patient || action.busy || census.state.status !== 'success'}
                onClick={() => admit({ id: bed.id, name: ward.name + ' · ' + bed.label, wardId: ward.id })}>{t("Admit patient")}</button></>
            const row = bed.status === 'OCCUPIED' ? occupant(ward, bed) : undefined
            return row && <><b>{row.patientName}</b><small>{t('Admitted')} · {hospitalTime().format(new Date(row.admittedAt))}</small>
              {canManage && <button type="button" className="danger" disabled={action.busy} onClick={() => discharge(row)}>{t("Discharge patient")}</button>}</>
          }} /></div>
      })()}
    </div>}
    {canManage && !wards && <Card className="sprint-stack"><h2>{t("Admit a patient")}</h2>
      <div ref={picker} className="admission-picker">
        <PatientPicker service={service} selected={patient} onSelect={setPatient} disabled={action.busy} />
      </div>
      <Resource resource={beds} loading="Checking available beds…">{choices => {
        if (!choices.length) return <p role="status">{t("No beds are available in active wards.")}</p>
        const groups = [...new Map(choices.flatMap(bed => bed.wardId && bed.wardName ? [[bed.wardId, bed.wardName] as const] : [])).entries()]
        const selectedBeds = groups.length ? choices.filter(bed => bed.wardId === wardId) : choices
        const currentBed = selectedBeds.some(bed => bed.id === bedId) ? bedId : ''
        return <form className="admin-filters" onSubmit={event => {
        event.preventDefault()
        const target = selectedBeds.find(bed => bed.id === currentBed)
        if (target) admit({ ...target, wardId })
      }}>
        {groups.length > 0 && <SelectField label={t("Ward")} value={wardId} disabled={action.busy} onChange={event => {
          setWardId(event.target.value); setBedId('')
        }}><option value="">{t("Select a ward")}</option>
          {groups.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </SelectField>}
        {selectedBeds.length > 0 && <fieldset className="bed-choices" disabled={action.busy}><legend>{t("Available beds")}</legend>
          {selectedBeds.map(bed => <Button key={bed.id} variant="secondary" aria-pressed={currentBed === bed.id}
            onClick={() => {
              setBedId(bed.id)
              if (!patient) picker.current?.querySelector<HTMLInputElement>('input[type=search]')?.focus()
            }}>{bed.name} {t("· Available")}</Button>)}
        </fieldset>}
        {currentBed && <p role="status">{t("Selected bed ·")} {groups.find(([id]) => id === wardId)?.[1]} {selectedBeds.find(bed => bed.id === currentBed)?.name}</p>}
        <SelectField label={t("Available bed")} value={currentBed} disabled={action.busy || !selectedBeds.length} onChange={event => setBedId(event.target.value)}>
          <option value="">{t("Select a bed")}</option>
          {selectedBeds.map(bed => <option key={bed.id} value={bed.id}>{bed.name}</option>)}
        </SelectField>
        <div className="admin-actions">
          <Button type="submit" disabled={!patient || !currentBed || action.busy} loading={action.busy}>{t("Admit patient")}</Button>
        </div>
      </form>}}</Resource>
    </Card>}
    <Card className="sprint-stack">
      <div className="admin-heading-row"><h2 id="admissions-list">{t("Current admissions")} {open.length > 0 && <small>{open.length}</small>}</h2>
        <RefreshControl label={t("Refresh admissions")} pending={admissions.state.status === 'loading' || beds.state.status === 'loading' || census.state.status === 'loading'}
          refreshing={admissions.refreshing} lastSuccess={admissions.lastSuccess} disabled={action.busy} registerHeader={registerHeader}
          onRefresh={() => { if (!admissions.refresh()) return; if (wards) census.retry(); else if (canManage) beds.retry() }} />
      </div>
      <Resource resource={admissions.display} loading="Loading admissions…">{rows => <>
        <AdmissionTable rows={rows.filter(row => !row.dischargedAt)} heading="admissions-list" busy={action.busy || admissions.state.status === 'loading'}
          onDischarge={canManage ? discharge : undefined} />
        {rows.some(row => row.dischargedAt) && <>
          <h2 id="discharged-patients">{t("Discharged patients")}</h2>
          <AdmissionTable rows={rows.filter(row => row.dischargedAt)} heading="discharged-patients" />
        </>}
      </>}</Resource>
    </Card>
  </>
}

function AdmissionTable({ rows, heading, onDischarge, busy, unavailable, canDischarge }: {
  rows: Admission[]; heading: string; onDischarge?: (row: Admission) => void; busy?: boolean
  unavailable?: boolean; canDischarge?: boolean
}) {
  if (!rows.length && !unavailable) return <p role="status">{t("No patients are currently admitted.")}</p>
  const action = Boolean(onDischarge || canDischarge)
  const ended = unavailable || rows.some(row => row.dischargedAt)
  const longest = Math.max(1, ...rows.map(row => Date.now() - Date.parse(row.admittedAt)))
  return <div className="table-scroll" role="region" aria-labelledby={heading} tabIndex={0}>
    <table className="data-table admission-table"><thead><tr>
      <th scope="col">{t("Patient")}</th><th scope="col">{t("Ward and bed")}</th><th scope="col">{t("Admitted")}</th><th scope="col">{t(ended ? "Discharged" : "Length of stay")}</th>
      {action && <th scope="col">{t("Action")}</th>}
    </tr></thead><tbody>{unavailable && <tr><td colSpan={4}>{t("Admission records unavailable")}</td>
      {canDischarge && <td><Button disabled>{t("Discharge patient")}</Button></td>}</tr>}
    {rows.map(row => <tr key={row.id}>
      <th scope="row">{row.patientName}</th><td>{row.wardName} · {t(row.bedLabel)}</td>
      <td><time dateTime={row.admittedAt}>{hospitalTime().format(new Date(row.admittedAt))}</time></td>
      <td>{row.dischargedAt ? <time dateTime={row.dischargedAt}>{hospitalTime().format(new Date(row.dischargedAt))}</time> : <span className="stay-bar"><i><b style={{ width: Math.max(3, (Date.now() - Date.parse(row.admittedAt)) / longest * 100) + '%' }} /></i>{elapsed(row.admittedAt)}</span>}</td>
      {onDischarge && <td><Button variant="secondary" disabled={busy} onClick={() => onDischarge(row)}
        aria-label={t('Discharge ' + row.patientName)}>{t("Discharge")}</Button></td>}
    </tr>)}</tbody></table>
  </div>
}
