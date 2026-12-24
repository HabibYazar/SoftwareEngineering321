import { t } from '../../i18n/language'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { useAuth } from '../../auth/AuthProvider'
import { patientSearchPath } from '../../auth/routing'
import { PageHeading } from '../../components/PageHeading'
import type { RefreshReport } from '../../components/refreshFeedback'
import { Alert, Button, Card, Icon, TextField } from '../../components/ui'
import type { PatientSummary } from '../recentPatients'
import type { Patient } from '../types'
import { PatientResultList } from './PatientResultList'
import { patientNameLimit, patientPrefixSearch, validatePatientQuery, type PatientQuery, type PatientSearchService, type SearchMode } from './model'
import { createSearchRunner, type SearchState } from './searchRunner'
import { patientSearchMockEnabled } from './service'
import { SearchIllustration } from './SearchIllustration'
import './search.css'

interface PatientSearchPageProps {
  service: PatientSearchService
  refreshVersion: number
  /** ready: yinelenecek bir arama var. searching: arama şu anda sürüyor. */
  onRefreshReady: (ready: boolean, searching?: boolean) => void
  reportRefresh?: RefreshReport
  active: boolean
  recentPatients: PatientSummary[]
}

const searchModes: { value: SearchMode; label: string }[] = [
  { value: 'nationalId', label: 'National ID (T.C. Kimlik No)' }, { value: 'name', label: 'Name' },
]

// Profil düzenlenirken arama bellekte kalır. İş akışından ayrılınca ölçütler ve sonuçlar kaldırılır.
export function PatientSearchPage({ service, refreshVersion, onRefreshReady, reportRefresh, active, recentPatients }: PatientSearchPageProps) {
  const { getAccessToken, role, granted } = useAuth()
  const [mode, setMode] = useState<SearchMode>('nationalId')
  const [prefixOnly, setPrefixOnly] = useState(false)
  const [input, setInput] = useState('')
  const [inputError, setInputError] = useState<string>()
  const [state, setState] = useState<SearchState>({ status: 'idle' })
  const [lastResults, setLastResults] = useState<Patient[]>([])
  const [runner] = useState(() => createSearchRunner(service, result => {
    setState(result)
    if (result.status === 'success') setLastResults(result.patients)
  }))
  const lastQuery = useRef<{ query: PatientQuery; matches?: (patient: Patient) => boolean } | null>(null)
  const seenRefresh = useRef(refreshVersion)
  const form = useRef<HTMLFormElement>(null)

  useEffect(() => () => {
    runner.cancel()
    onRefreshReady(false)
  }, [runner, onRefreshReady])
  useLayoutEffect(() => {
    onRefreshReady(active && lastQuery.current !== null && state.status !== 'loading', active && state.status === 'loading')
  }, [active, onRefreshReady, state.status])

  // Ortak Refresh, yalnızca son gönderilen ve ölçütü değiştirilmemiş sorguyu yineler.
  const repeatSearch = useCallback(() => {
    const search = lastQuery.current
    return search ? runner.run(search.query, getAccessToken(), search.matches) : undefined
  }, [runner, getAccessToken])

  useEffect(() => {
    // Kaydetme sonrasında aynı ölçütü arama yeniden görünür olduğunda çalıştırırız.
    if (!active || seenRefresh.current === refreshVersion) return
    seenRefresh.current = refreshVersion
    const result = repeatSearch()
    if (!result) reportRefresh?.(refreshVersion, 'cancelled')
    else void result.then(outcome => reportRefresh?.(refreshVersion, outcome, patientSearchMockEnabled))
  }, [active, refreshVersion, repeatSearch, reportRefresh])

  function focusQuery() {
    form.current?.querySelector<HTMLInputElement>('#patient-search-query')?.focus()
  }

  // Ölçüt düzenlendiğinde önceki hasta kartları hemen kaldırılır ve istek iptal edilir.
  function clearResults() {
    runner.cancel()
    lastQuery.current = null
    setInputError(undefined)
    setState({ status: 'idle' })
    setLastResults([])
    reportRefresh?.(refreshVersion, 'cancelled')
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (state.status === 'loading') return
    clearResults()
    const result = validatePatientQuery(mode, input)
    if ('error' in result) {
      setInputError(result.error)
      focusQuery()
      return
    }

    if (prefixOnly && mode === 'name' && !patientSearchMockEnabled) {
      const { anchor, matches } = patientPrefixSearch(result.query.value)
      lastQuery.current = { query: { mode, value: anchor }, matches }
    } else lastQuery.current = { query: result.query }
    repeatSearch()
  }

  const headingId = active ? 'page-title' : 'patient-search-title'
  const demoPatients = service.listDemoPatients?.()
  const queryLabel = mode === 'nationalId' ? t('National ID (T.C. Kimlik No)') : t('Patient name')
  const statusText = state.status === 'idle' ? t('Search to see matching patients.')
    : state.status === 'loading' ? t('Searching patients…')
    : state.status === 'success'
      ? state.patients.length === 0 ? t('No patient found')
        : state.patients.length === 1 ? t('1 patient found') : t('{0} patients found', state.patients.length)
      : ''

  return <section className="intro patient-search" aria-labelledby={headingId}>
    <PageHeading path={patientSearchPath} id={headingId} />
    {patientSearchMockEnabled && <Alert tone="warning">{t('Demo patient search is active. Results are synthetic.')}</Alert>}
    <Card className="patient-search-controls">
      <form ref={form} className="patient-search-form" autoComplete="off" noValidate onSubmit={submit}>
        <fieldset>
          <legend>{t('Search by')}</legend>
          <div className="patient-search-modes">
            {searchModes.map(option => <label key={option.value}>
              <input type="radio" name="patient-search-mode" value={option.value} checked={mode === option.value}
                onChange={() => {
                  setMode(option.value)
                  setInput('')
                  clearResults()
                }} />
              {t(option.label)}
            </label>)}
          </div>
        </fieldset>
        <TextField id="patient-search-query" name="patient-search-query" label={queryLabel}
          inputMode={mode === 'nationalId' ? 'numeric' : undefined}
          maxLength={mode === 'name' ? patientNameLimit : undefined}
          required value={input} error={inputError}
          onChange={event => {
            setInput(event.target.value)
            clearResults()
          }} />
        <div className="patient-search-actions">
          <Button type="submit" disabled={state.status === 'loading'} loading={state.status === 'loading'}>
            {state.status !== 'loading' && <Icon name="search" />}
            {state.status === 'loading' ? t('Searching…') : t('Search')}
          </Button>
          <Button variant="secondary" disabled={input === '' && !inputError && state.status === 'idle'} onClick={() => {
            setInput('')
            clearResults()
            focusQuery()
          }}>{t('Clear')}</Button>
        </div>
        {mode === 'name' && <SearchIllustration />}
        {mode === 'name' && !patientSearchMockEnabled && <label className="patient-prefix-option">
          <input type="checkbox" checked={prefixOnly} onChange={event => { setPrefixOnly(event.target.checked); clearResults() }} />
          {t('Show only names that start with this text')}
        </label>}
      </form>
    </Card>
    <section className="patient-search-results" aria-labelledby="patient-results-heading">
      <h2 id="patient-results-heading">{t('Search results')}</h2>
      <p className={state.status === 'loading' ? 'muted resource-loading' : 'muted'} role="status">{statusText}</p>
      {state.status === 'error' && <>
        <Alert tone="error">{t(state.message)}</Alert>
        {state.canRetry && <Button variant="secondary" onClick={() => {
          focusQuery()
          repeatSearch()
        }}>{t('Try again')}</Button>}
      </>}
      {lastResults.length > 0 && <PatientResultList patients={lastResults} role={role} granted={granted} />}
    </section>
    {/* Gerçek arama ölçüt ister. Oturum özeti ve sentetik liste bu uç noktayı kullanmaz. */}
    {recentPatients.length > 0 && <section className="patient-search-results patient-list--session" aria-labelledby="recent-patients">
      <h2 id="recent-patients">{t('Recently registered in this session')}</h2>
      <PatientResultList patients={recentPatients} role={role} granted={granted} />
    </section>}
    {demoPatients && <section className="patient-search-results patient-list--additional" aria-labelledby="patient-list-heading">
      <h2 id="patient-list-heading">{t('Demo patient list')}</h2>
      {demoPatients.length > 0 ? <PatientResultList patients={demoPatients} role={role} granted={granted} />
        : <p className="muted">{t('No synthetic patients are available.')}</p>}
    </section>}
  </section>
}
