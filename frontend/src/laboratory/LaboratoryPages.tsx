import { t, dateLocale } from '../i18n'
import { doctorsPath, listWorkflowRoutes, patientSearchPath, physicianSchedulePath } from '../auth/routing'
import type { Role } from '../auth/types'
import { useCallback, useId, useState, type FormEvent } from 'react'
import { useResource } from '../components/useResource'
import type { RegisterHeaderRefresh } from '../components/refresh'
import { RefreshControl, useRefreshableResource } from '../components/refreshFeedback'
import { Button, Card, EmptyState, TextField } from '../components/ui'
import { classifyLabValue, validLabResultValue, type LaboratoryService, type LabFlag, type LabOrder } from '../sprintWorkflows/model'
import { Resource, SelectField, useAction, WorkflowPage } from '../sprintWorkflows/ui'

const flagLabel: Record<LabFlag, string> = { LOW: 'Low', NORMAL: 'Normal', HIGH: 'High' }
const hospitalTimestamp = () => new Intl.DateTimeFormat(dateLocale(), { timeZone: 'Europe/Istanbul', dateStyle: 'short', timeStyle: 'short' })

function Classification({ flag }: { flag: LabFlag }) {
  return <span className="status-chip lab-classification" data-range={flag}>{t(flagLabel[flag])}</span>
}

export function UnavailableExaminationLaboratory() {
  return <Card className="sprint-stack"><h3>{t("Laboratory orders and results")}</h3>
    <p className="muted">{t("Laboratory tests cannot be requested or viewed here yet.")}</p>
  </Card>
}

// Laboratuvar bağlı değilken yalnızca kullanıcının zaten açabildiği ekranlara yönlendiririz.
const relatedPages: readonly string[] = [patientSearchPath, physicianSchedulePath, doctorsPath]

export function ExaminationLaboratory({ service, encounterId, patientId, active, demo }: {
  service: LaboratoryService; encounterId: string; patientId: string; active: boolean; demo: boolean
}) {
  const getOrders = useCallback((signal: AbortSignal) => service.byEncounter(encounterId, patientId, signal), [service, encounterId, patientId])
  const orders = useRefreshableResource(getOrders, 'Laboratory results', demo)
  const getCatalog = useCallback((signal: AbortSignal) => service.catalog(signal), [service])
  const catalog = useResource(active ? getCatalog : null)
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const action = useAction()
  const heading = useId()

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!active || catalog.state.status !== 'success' || !catalog.state.data.some(item => item.code === code)) {
      setError('Select a test from the catalog.')
      return
    }
    void action.run(() => service.request(encounterId, patientId, code), () => {
      orders.retry(); setCode('')
      return (demo ? 'Demo: ' : '') + 'Laboratory test requested.'
    })
  }
  return <Card className="sprint-stack"><h3 id={heading}>{t("Laboratory orders and results")}</h3>
    {active && <Resource resource={catalog} loading="Loading the test catalog…">{items => items.length
      ? <form className="admin-filters" onSubmit={submit} noValidate>
        <SelectField label={t("Laboratory test")} value={code} error={t(error)} disabled={action.busy}
          onChange={event => { setCode(event.target.value); setError(''); action.clear() }}>
          <option value="">{t("Select a test")}</option>
          {items.map(item => <option key={item.code} value={item.code}>{item.name}</option>)}
        </SelectField>
        <div className="admin-actions"><Button type="submit" disabled={action.busy} loading={action.busy}>{t("Request test")}</Button></div>
      </form> : <p role="status">{t("No laboratory tests are in the catalog.")}</p>}</Resource>}
    <Resource resource={orders.display} loading="Loading laboratory orders…">{rows => rows.length
      ? <LabTable rows={rows} heading={heading} />
      : <p role="status">{t("No laboratory requests for this examination.")}</p>}</Resource>
    <RefreshControl label={t("Refresh results")} pending={orders.state.status === 'loading'} refreshing={orders.refreshing}
      lastSuccess={orders.lastSuccess} disabled={action.busy} onRefresh={orders.refresh} />
  </Card>
}

function LabTable({ rows, heading, worklist, select, busy }: {
  rows: LabOrder[]; heading: string; worklist?: boolean; select?: (order: LabOrder) => void; busy?: boolean
}) {
  return <div className="table-scroll" role="region" aria-labelledby={heading} tabIndex={0}>
    <table className="data-table laboratory-table"><thead><tr>{worklist && <th scope="col">{t("Patient")}</th>}<th scope="col">{t("Test")}</th>
      <th scope="col">{t("Requested at")}</th><th scope="col">{t("Status")}</th><th scope="col">{t("Result")}</th>
      <th scope="col">{t("Reference range")}</th><th scope="col">{t("Result time")}</th>{select && <th scope="col">{t("Action")}</th>}</tr></thead>
      <tbody>{rows.map(row => <tr key={row.id}>
        {worklist && <td className="laboratory-patient">{row.patientName}</td>}
        <th scope="row">{row.test.name}</th>
        <td><time dateTime={row.requestedAt}>{hospitalTimestamp().format(new Date(row.requestedAt))}</time></td>
        <td><span className="status-chip">{t(row.status === 'REQUESTED' ? 'Requested' : 'Completed')}</span></td>
        <td>{row.status === 'REQUESTED' ? '—' : <div className="lab-result-reading"><strong>{row.value} {row.test.unit}</strong>
          <Classification flag={row.flag} />
          {row.note && <div className="sprint-multiline">{row.note}</div>}</div>}</td>
        <td>{row.test.min}–{row.test.max} {row.test.unit}</td>
        <td>{row.status === 'COMPLETED' ? <time dateTime={row.resultAt}>{hospitalTimestamp().format(new Date(row.resultAt))}</time> : '—'}</td>
        {select && <td><Button variant="secondary" disabled={busy} aria-label={t('Enter ' + row.test.name + ' result for ' + row.patientName)} onClick={() => select(row)}>{t("Enter result")}</Button></td>}
      </tr>)}</tbody>
    </table>
  </div>
}

export function LaboratoryPage({ service, role = null, demo, registerHeader }: {
  service: LaboratoryService | null; role?: Role | null; demo: boolean; registerHeader?: RegisterHeaderRefresh
}) {
  return <WorkflowPage title={t("Laboratory worklist")} demo={demo}
    description={service ? 'Enter results for requested laboratory tests.' : undefined}>
    {service ? <Worklist service={service} demo={demo} registerHeader={registerHeader} /> : <Card>
      <EmptyState icon="lab" heading="h2" title="The laboratory is not connected yet"
        links={listWorkflowRoutes(role).filter(route => relatedPages.includes(route.path))}>
        {t("Test requests will be listed here, and results entered here, once the laboratory is connected. No results can be saved until then.")}
      </EmptyState>
    </Card>}
  </WorkflowPage>
}

function Worklist({ service, demo, registerHeader }: {
  service: LaboratoryService; demo: boolean; registerHeader?: RegisterHeaderRefresh
}) {
  const load = useCallback((signal: AbortSignal) => service.worklist(signal), [service])
  const orders = useRefreshableResource(load, 'Laboratory worklist', demo)
  const [selected, setSelected] = useState<LabOrder | null>(null)
  const [value, setValue] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const action = useAction()
  const parsed = Number(value)

  function select(order: LabOrder) {
    if (action.busy) return
    setSelected(order); setValue(''); setNote(''); setError(''); action.clear()
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!selected) return
    if (!value.trim() || !validLabResultValue(parsed)) { setError('Enter a nonnegative number with up to four decimal places.'); return }
    void action.run(() => service.result(selected.id, parsed, note), () => {
      setSelected(null); orders.retry()
      return (demo ? 'Demo: ' : '') + 'Laboratory result saved. Request completed.'
    })
  }
  return <div className="lab-workbench" data-entry={!!selected}>
    <RefreshControl label={t("Refresh worklist")} pending={orders.state.status === 'loading'} refreshing={orders.refreshing}
      lastSuccess={orders.lastSuccess} disabled={action.busy} onRefresh={orders.refresh} registerHeader={registerHeader} />
    <Resource resource={orders.display} loading="Loading laboratory requests…">{rows => {
      const pending = rows.filter(row => row.status === 'REQUESTED').sort((a, b) => Date.parse(a.requestedAt) - Date.parse(b.requestedAt))
      const completed = rows.filter(row => row.status === 'COMPLETED')
      return <div className="lab-lists">
        <Card><h2 id="pending-orders">{t("Pending requests")} <small className="muted">{pending.length}</small></h2>
          {pending.length ? <LabTable rows={pending} heading="pending-orders" worklist select={select} busy={action.busy || orders.state.status === 'loading'} /> : <p role="status">{t("No pending laboratory requests.")}</p>}
        </Card>
        {completed.length > 0 && <Card><h2 id="completed-orders">{t("Completed requests")} <small className="muted">{completed.length}</small></h2>
          <LabTable rows={completed} heading="completed-orders" worklist /></Card>}
      </div>
    }}</Resource>
    {selected && <Card className="lab-entry-card"><h2>{t("Enter result")}</h2><p>{selected.patientName} · {selected.test.name}</p>
      <form className="admin-filters" onSubmit={submit} noValidate>
        <TextField label={t('Result (' + selected.test.unit + ')')} type="number" min="0" step="0.0001" required value={value} disabled={action.busy}
          hint={t('Reference range ' + selected.test.min + '–' + selected.test.max + ' ' + selected.test.unit)}
          error={t(error)} onChange={event => { setValue(event.target.value); setError(''); action.clear() }} />
        <TextField label={t("Result note")} maxLength={500} value={note} disabled={action.busy} onChange={event => setNote(event.target.value)} />
        <aside className="lab-range-panel" aria-label={t("Reference interval")}>
          <strong>{t("Reference interval")}</strong><span>{selected.test.min}–{selected.test.max} {selected.test.unit}</span>
          {demo && <label className="field">{t("Technician assessment (demo preview only, not saved)")}
            <select key={selected.id} className="text-field" defaultValue=""><option value="">{t("No assessment")}</option>
              <option>{t("Low")}</option><option>{t("Medium")}</option><option>{t("High")}</option></select></label>}
          {value.trim() && validLabResultValue(parsed) && <div role="status">{t("Range preview")} <Classification flag={classifyLabValue(selected.test, parsed)} /></div>}
        </aside>
        <div className="admin-actions"><Button type="submit" disabled={action.busy} loading={action.busy}>{t("Save laboratory result")}</Button>
          <Button variant="secondary" disabled={action.busy} onClick={() => { setSelected(null); action.clear() }}>{t("Discard result")}</Button></div>
      </form>
    </Card>}
  </div>
}
