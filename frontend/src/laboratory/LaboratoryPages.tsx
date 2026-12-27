import { t } from '../i18n/language'
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { laboratoryPath } from '../auth/routing'
import { formatDateTime } from '../components/time'
import { useResource } from '../components/useResource'
import type { RegisterHeaderRefresh } from '../components/refresh'
import { RefreshControl, useRefreshableResource } from '../components/refreshFeedback'
import { Alert, Button, Card, TextField } from '../components/ui'
import { classifyLabValue, validLabResultValue, type LaboratoryService, type LabFlag, type LabOrder } from '../sprintWorkflows/model'
import { Resource, SelectField, useAction, WorkflowPage } from '../sprintWorkflows/ui'

const flagLabel: Record<LabFlag, string> = { LOW: 'Low', NORMAL: 'Normal', HIGH: 'High' }

function Classification({ flag }: { flag: LabFlag }) {
  return <span className="status-chip lab-classification" data-range={flag}>{t(flagLabel[flag])}</span>
}

export function UnavailableExaminationLaboratory({ active = false }: { active?: boolean }) {
  return <Card className="sprint-stack"><h3>{t('Laboratory orders and results')}</h3>
    <Alert>{t('Laboratory test requests and results are unavailable in this release.')}</Alert>
    {active && <div className="admin-filters">
      <SelectField label={t('Laboratory test')} disabled value=""><option value="">{t('Catalog unavailable')}</option></SelectField>
      <div className="admin-actions"><Button disabled>{t('Request test')}</Button></div>
    </div>}
  </Card>
}

export function ExaminationLaboratory({ service, encounterId, patientId, active, demo }: {
  service: LaboratoryService; encounterId: string; patientId: string; active: boolean; demo: boolean
}) {
  const getOrders = useCallback((signal: AbortSignal) => service.byEncounter(encounterId, patientId, signal), [service, encounterId, patientId])
  const orders = useRefreshableResource(getOrders, t('Laboratory results'), demo)
  const getCatalog = useCallback((signal: AbortSignal) => service.catalog(signal), [service])
  const catalog = useResource(active ? getCatalog : null)
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const action = useAction()
  const heading = useId()

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!active || catalog.state.status !== 'success' || !catalog.state.data.some(item => item.code === code)) {
      setError(t('Select a test from the catalog.'))
      return
    }
    void action.run(() => service.request(encounterId, patientId, code), () => {
      orders.retry(); setCode('')
      return (demo ? t('Demo: Laboratory test requested.') : t('Laboratory test requested.'))
    })
  }
  return <Card className="sprint-stack"><h3 id={heading}>{t('Laboratory orders and results')}</h3>
    {active && <Resource resource={catalog} loading={t('Loading the test catalog…')}>{items => items.length
      ? <form className="admin-filters" onSubmit={submit} noValidate>
        <SelectField label={t('Laboratory test')} value={code} error={error} disabled={action.busy}
          onChange={event => { setCode(event.target.value); setError(''); action.clear() }}>
          <option value="">{t('Select a test')}</option>
          {items.map(item => <option key={item.code} value={item.code}>{item.name}</option>)}
        </SelectField>
        <div className="admin-actions"><Button type="submit" disabled={action.busy} loading={action.busy}>{t('Request test')}</Button></div>
      </form> : <p role="status">{t('No laboratory tests are in the catalog.')}</p>}</Resource>}
    <Resource resource={orders.display} loading={t('Loading laboratory orders…')}>{rows => rows.length
      ? <LabTable rows={rows} heading={heading} />
      : <p role="status">{t('No laboratory requests for this examination.')}</p>}</Resource>
    <RefreshControl label={t('Refresh results')} pending={orders.state.status === 'loading'} refreshing={orders.refreshing}
      lastSuccess={orders.lastSuccess} disabled={action.busy} onRefresh={orders.refresh} />
  </Card>
}

function LabTable({ rows, heading, worklist, select, busy }: {
  rows: LabOrder[]; heading: string; worklist?: boolean; select?: (order: LabOrder) => void; busy?: boolean
}) {
  return <div className="table-scroll" role="region" aria-labelledby={heading} tabIndex={0}>
    <table className="data-table laboratory-table"><thead><tr>{worklist && <th scope="col">{t('Patient')}</th>}<th scope="col">{t('Test')}</th>
      <th scope="col">{t('Requested at')}</th><th scope="col">{t('Status')}</th><th scope="col">{t('Result')}</th>
      <th scope="col">{t('Reference range')}</th><th scope="col">{t('Result time')}</th>{select && <th scope="col">{t('Action')}</th>}</tr></thead>
      <tbody>{rows.map(row => <tr key={row.id}>
        {worklist && <td className="laboratory-patient">{row.patientName}</td>}
        <th scope="row">{row.test.name}</th>
        <td><time dateTime={row.requestedAt}>{formatDateTime(row.requestedAt)}</time></td>
        <td><span className="status-chip">{row.status === 'REQUESTED' ? t('Requested') : t('Completed')}</span></td>
        <td>{row.status === 'REQUESTED' ? '—' : <div className="lab-result-reading"><strong>{row.value} {row.test.unit}</strong>
          <Classification flag={row.flag} />
          {row.note && <div className="sprint-multiline">{row.note}</div>}</div>}</td>
        <td>{row.test.min}–{row.test.max} {row.test.unit}</td>
        <td>{row.status === 'COMPLETED' ? <time dateTime={row.resultAt}>{formatDateTime(row.resultAt)}</time> : '—'}</td>
        {select && <td><Button variant="secondary" disabled={busy} aria-label={t('Enter {0} result for {1}', row.test.name, row.patientName)} onClick={() => select(row)}>{t('Enter result')}</Button></td>}
      </tr>)}</tbody>
    </table>
  </div>
}

export function LaboratoryPage({ service, demo, registerHeader }: {
  service: LaboratoryService | null; demo: boolean; registerHeader?: RegisterHeaderRefresh
}) {
  return <WorkflowPage path={laboratoryPath} demo={demo}>
    {service ? <Worklist service={service} demo={demo} registerHeader={registerHeader} /> : <Card className="sprint-stack">
      <h2 id="unavailable-worklist">{t('Worklist unavailable')}</h2>
      <Alert>{t('The laboratory worklist is unavailable in this release.')}</Alert>
      <LabTable rows={[]} heading="unavailable-worklist" worklist />
      <h3>{t('Enter result')}</h3>
      <div className="admin-filters">
        <TextField label={t('Result')} type="number" disabled />
        <TextField label={t('Result note')} disabled />
        <div className="admin-actions"><Button disabled>{t('Save laboratory result')}</Button></div>
      </div>
    </Card>}
  </WorkflowPage>
}

function Worklist({ service, demo, registerHeader }: {
  service: LaboratoryService; demo: boolean; registerHeader?: RegisterHeaderRefresh
}) {
  const load = useCallback((signal: AbortSignal) => service.worklist(signal), [service])
  const orders = useRefreshableResource(load, t('Laboratory worklist'), demo)
  const [selected, setSelected] = useState<LabOrder | null>(null)
  const [value, setValue] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const action = useAction()
  const parsed = Number(value)
  const form = useRef<HTMLDivElement>(null)
  const opener = useRef<HTMLElement | null>(null)
  const pendingHeading = useRef<HTMLHeadingElement>(null)

  // Form listelerin altındadır; satırdan açılınca görünür alana gelir ve sonuç alanı yazmaya hazır olur (#151).
  useEffect(() => {
    if (!selected) return
    form.current?.querySelector('input')?.focus({ preventScroll: true })
    form.current?.scrollIntoView({ block: 'nearest' })
  }, [selected])

  function select(order: LabOrder) {
    if (action.busy) return
    opener.current = document.activeElement as HTMLElement | null
    // Aynı istem yeniden seçilirse de form görünür alana gelsin diye yeni nesne.
    setSelected({ ...order }); setValue(''); setNote(''); setError(''); action.clear()
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!selected) return
    if (!value.trim() || !validLabResultValue(parsed)) { setError(t('Enter a nonnegative number with up to four decimal places.')); return }
    void action.run(() => service.result(selected.id, parsed, note), () => {
      setSelected(null); orders.retry(); pendingHeading.current?.focus()
      return (demo ? t('Demo: Laboratory result saved. Request completed.') : t('Laboratory result saved. Request completed.'))
    })
  }
  return <>
    <RefreshControl label={t('Refresh worklist')} pending={orders.state.status === 'loading'} refreshing={orders.refreshing}
      lastSuccess={orders.lastSuccess} disabled={action.busy} onRefresh={orders.refresh} registerHeader={registerHeader} />
    <Resource resource={orders.display} loading={t('Loading laboratory requests…')}>{rows => {
      const pending = rows.filter(row => row.status === 'REQUESTED').sort((a, b) => Date.parse(a.requestedAt) - Date.parse(b.requestedAt))
      const completed = rows.filter(row => row.status === 'COMPLETED')
      return <>
        <Card><h2 id="pending-orders" ref={pendingHeading} tabIndex={-1}>{t('Pending requests')} <small className="muted">{pending.length}</small></h2>
          {pending.length ? <LabTable rows={pending} heading="pending-orders" worklist select={select} busy={action.busy || orders.state.status === 'loading'} /> : <p role="status">{t('No pending laboratory requests.')}</p>}
        </Card>
        {completed.length > 0 && <Card><h2 id="completed-orders">{t('Completed requests')} <small className="muted">{completed.length}</small></h2>
          <LabTable rows={completed} heading="completed-orders" worklist /></Card>}
      </>
    }}</Resource>
    {selected && <div ref={form} role="group" aria-labelledby="lab-entry-title"><Card className="lab-entry-card"><h2 id="lab-entry-title">{t('Enter result')}</h2><p>{selected.patientName} · {selected.test.name}</p>
      <form className="admin-filters" onSubmit={submit} noValidate>
        <TextField label={t('Result ({0})', selected.test.unit)} type="number" min="0" step="0.0001" required value={value} disabled={action.busy}
          hint={t('Reference range {0}–{1} {2}', selected.test.min, selected.test.max, selected.test.unit)}
          error={error} onChange={event => { setValue(event.target.value); setError(''); action.clear() }} />
        <TextField label={t('Result note')} maxLength={500} value={note} disabled={action.busy} onChange={event => setNote(event.target.value)} />
        <aside className="lab-range-panel" aria-label={t('Reference interval')}>
          <strong>{t('Reference interval')}</strong><span>{selected.test.min}–{selected.test.max} {selected.test.unit}</span>
          {value.trim() && validLabResultValue(parsed) && <div role="status">{t('Range preview')} <Classification flag={classifyLabValue(selected.test, parsed)} /></div>}
        </aside>
        <div className="admin-actions"><Button type="submit" disabled={action.busy} loading={action.busy}>{t('Save laboratory result')}</Button>
          <Button variant="secondary" disabled={action.busy} onClick={() => { setSelected(null); action.clear(); opener.current?.focus() }}>{t('Discard result')}</Button></div>
      </form>
    </Card></div>}
  </>
}
