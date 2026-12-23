import { locale, t } from '../../i18n/language'
import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react'
import '../../analytics/analytics.css'
import { hospitalDate } from '../../appointments/model'
import { auditLogsPath, roleLabels } from '../../auth/routing'
import { roles, type Role } from '../../auth/types'
import { Pagination, SortHeader } from '../../components/DataTable'
import { DateField } from '../../components/DateField'
import { formatDateOnly } from '../../components/dateOnly'
import { PageHeading } from '../../components/PageHeading'
import { useReportRefresh, type RefreshReport } from '../../components/refreshFeedback'
import { formatTimestamp } from '../../components/time'
import { Alert, Button, Icon, IconButton } from '../../components/ui'
import { useResource } from '../../components/useResource'
import { workflowMessage } from '../../sprintWorkflows/http'
import { SelectField } from '../../sprintWorkflows/ui'
import type { ApiAuditQuery, ApiAuditService, AuditResult, AuditSortColumn } from '../httpAdminService'
import { activityEvents } from './activityReader'
import { AuditActivity } from './AuditActivity'
import { AuditDetailsDialog } from './AuditDetailsDialog'
import { AuditExportDialog } from './AuditExportDialog'
import { auditFilterLabels, auditResultLabel, auditResults, defaultPageSize, defaultSort, maxSelected, noAuditFilters, rangeProblem, trimmed, words,
  type AuditFilters } from './auditModel'
import './audit.css'

export function AuditResultLabel({ value }: { value: string }) {
  const color = Object.hasOwn(auditResults, value) ? auditResults[value as AuditResult].color : 'var(--muted)'
  return <span className="state-label" style={{ '--swatch': color } as CSSProperties}>{auditResultLabel(value)}</span>
}

const roleName = (role: string) => Object.hasOwn(roleLabels, role) ? t(roleLabels[role as Role]) : role

export function HttpAuditLogsPage({ service, refreshVersion, reportRefresh }: {
  service: ApiAuditService; refreshVersion: number; reportRefresh?: RefreshReport
}) {
  const [filters, setFilters] = useState<AuditFilters>(noAuditFilters)
  const [applied, setApplied] = useState<AuditFilters>(noAuditFilters)
  const [sort, setSort] = useState(defaultSort)
  const [page, setPage] = useState(0)
  const [size, setSize] = useState(defaultPageSize)
  const [selected, setSelected] = useState<ReadonlySet<number>>(new Set())
  const [open, setOpen] = useState<number>()
  const [exporting, setExporting] = useState(false)
  const problem = rangeProblem(filters)

  // Yazılan metin durunca aranır; her tuş vuruşu sunucuya ve denetim kaydına ayrı bir arama göndermez.
  useEffect(() => {
    if (problem) return
    const next = trimmed(filters)
    const typing = next.query !== applied.query || next.username !== applied.username
    if ((Object.keys(next) as (keyof AuditFilters)[]).every(key => next[key] === applied[key])) return
    const timer = setTimeout(() => { setApplied(next); setPage(0) }, typing ? 450 : 0)
    return () => clearTimeout(timer)
  }, [filters, applied, problem])

  const query: ApiAuditQuery = useMemo(() => ({ ...applied, sort: sort.column + ',' + (sort.descending ? 'desc' : 'asc') }), [applied, sort])
  const load = useCallback((signal: AbortSignal) => service.search({ ...query, limit: size, offset: page * size }, signal), [service, query, size, page])
  const loadActions = useCallback((signal: AbortSignal) => service.actions(signal), [service])
  const loadTypes = useCallback((signal: AbortSignal) => service.entityTypes(signal), [service])
  const loadActivity = useCallback(async (signal: AbortSignal) => {
    const now = Date.now()
    return { ...await activityEvents(service, signal, now), now }
  }, [service])
  const events = useResource(load, refreshVersion)
  const activity = useResource(loadActivity, refreshVersion)
  const actions = useResource(loadActions, refreshVersion)
  const types = useResource(loadTypes, refreshVersion)
  const statuses = [events.state.status, actions.state.status, types.state.status, activity.state.status]
  useReportRefresh(reportRefresh, refreshVersion, statuses.includes('loading') ? 'loading' : statuses.includes('error') ? 'error' : 'success')

  const loading = events.state.status === 'loading'
  // Yeni sayfa gelene kadar önceki sayfa ekranda kalır; tablo yanıp sönmez.
  const [kept, setKept] = useState(events.lastSuccess?.data)
  if (events.lastSuccess && events.lastSuccess.data !== kept) setKept(events.lastSuccess.data)
  const data = events.lastSuccess?.data ?? kept
  const catalog = actions.lastSuccess?.data ?? []
  const modules = [...new Set(catalog.map(item => item.category))].sort()
  const choices = catalog.filter(item => !filters.module || item.category === filters.module)
  const set = (values: Partial<AuditFilters>) => setFilters(previous => ({ ...previous, ...values }))
  const active = (Object.keys(auditFilterLabels) as (keyof AuditFilters)[]).filter(key => applied[key])
  const changed = active.length > 0 || sort !== defaultSort || size !== defaultPageSize || selected.size > 0
  const shown = (key: keyof AuditFilters) => {
    const value = applied[key]
    return key === 'role' ? roleName(value) : key === 'action' ? t(catalog.find(item => item.code === value)?.description ?? value)
      : key === 'module' || key === 'entityType' ? words(value) : key === 'result' ? auditResultLabel(value) : key === 'from' || key === 'to' ? formatDateOnly(value) : value
  }
  const ids = data?.items.map(item => item.id) ?? []
  const pageSelected = ids.length > 0 && ids.every(id => selected.has(id))
  function select(changes: number[], checked: boolean) {
    setSelected(previous => {
      const next = new Set(previous)
      for (const id of changes) if (!checked) next.delete(id); else if (next.size < maxSelected) next.add(id)
      return next
    })
  }
  const header = (column: AuditSortColumn, label: string) =>
    <SortHeader column={column} sort={sort} onSort={next => { setSort(next); setPage(0) }}>{label}</SortHeader>

  return <section className="admin-page" aria-labelledby="page-title">
    <PageHeading path={auditLogsPath} actions={<Button variant="secondary" aria-haspopup="dialog" disabled={!data} onClick={() => setExporting(true)}><Icon name="download" /> {t('Export')}</Button>} />
    <AuditActivity resource={activity} />
    <section className="table-card" aria-labelledby="audit-events">
      <div className="table-toolbar"><h2 id="audit-events">{t('Events')}</h2>
        <span className="muted" role="status">{data ? (active.length ? t('{0} matching events', data.total.toLocaleString(locale())) : t('{0} events', data.total.toLocaleString(locale()))) : t('Loading audit events…')}</span>
        {selected.size > 0 && <span className="audit-selection">{t('{0} selected', selected.size)}{selected.size >= maxSelected && ' ' + t('(maximum)')}
          <Button variant="tertiary" className="button--compact" onClick={() => setSelected(new Set())}>{t('Clear selection')}</Button></span>}
      </div>
      <div className="audit-filters" role="search" aria-label={t('Filter audit events')}>
        <div className="field"><label htmlFor="audit-query">{t('Keyword')}</label><span className="search-field"><Icon name="search" />
          <input id="audit-query" className="text-field" type="search" maxLength={100} placeholder={t('Username, action or record ID')} value={filters.query} onChange={event => set({ query: event.target.value })} /></span></div>
        <div className="field"><label htmlFor="audit-user">{t('User')}</label>
          <input id="audit-user" className="text-field" type="search" maxLength={50} autoCapitalize="none" spellCheck={false} placeholder={t('Exact username')} value={filters.username} onChange={event => set({ username: event.target.value })} /></div>
        <SelectField label={t('Role')} value={filters.role} onChange={event => set({ role: event.target.value })}>
          <option value="">{t('All roles')}</option>{roles.map(role => <option key={role} value={role}>{t(roleLabels[role])}</option>)}</SelectField>
        <SelectField label={t('Module')} value={filters.module} onChange={event => set({ module: event.target.value, action: '' })}>
          <option value="">{t('All modules')}</option>{modules.map(module => <option key={module} value={module}>{words(module)}</option>)}</SelectField>
        <SelectField label={t('Action')} value={filters.action} onChange={event => set({ action: event.target.value })}>
          <option value="">{t('All actions')}</option>{choices.map(item => <option key={item.code} value={item.code}>{t(item.description)}</option>)}</SelectField>
        <SelectField label={t('Entity type')} value={filters.entityType} onChange={event => set({ entityType: event.target.value })}>
          <option value="">{t('All types')}</option>{(types.lastSuccess?.data ?? []).map(type => <option key={type} value={type}>{words(type)}</option>)}</SelectField>
        <SelectField label={t('Status')} value={filters.result} onChange={event => set({ result: event.target.value })}>
          <option value="">{t('Any status')}</option>{Object.entries(auditResults).map(([key, item]) => <option key={key} value={key}>{t(item.label)}</option>)}</SelectField>
        <DateField label={t('From')} today={hospitalDate()} value={filters.from} max={filters.to || undefined} onValueChange={from => set({ from })} />
        <DateField label={t('To')} today={hospitalDate()} value={filters.to} min={filters.from || undefined} onValueChange={to => set({ to })} />
      </div>
      {(changed || problem) && <div className="audit-active">
        {active.map(key => <span key={key} className="filter-chip">{t(auditFilterLabels[key])}: <strong>{shown(key)}</strong>
          <button type="button" aria-label={t('Remove filter {0}', t(auditFilterLabels[key]))} onClick={() => set({ [key]: '' })}><Icon name="close" /></button></span>)}
        {active.length > 0 && <Button variant="tertiary" className="button--compact" onClick={() => setFilters(noAuditFilters)}>{t('Clear filters')}</Button>}
        {changed && <Button variant="tertiary" className="button--compact" title={t('Clear filters, sorting, page size and selection')} onClick={() => {
          setFilters(noAuditFilters); setApplied(noAuditFilters); setSort(defaultSort); setSize(defaultPageSize); setPage(0); setSelected(new Set())
        }}>{t('Reset view')}</Button>}
        {problem && <span className="field-error" role="status">{problem}</span>}
      </div>}
      {(actions.state.status === 'error' || types.state.status === 'error') && <Alert tone="warning">{t('Some filter lists could not be loaded. Event search remains available.')}</Alert>}
      {events.state.status === 'error' && <div className="admin-feedback audit-error"><Alert tone="error">{workflowMessage(events.state.error)}</Alert>
        <Button variant="secondary" onClick={events.retry}>{t('Try again')}</Button></div>}
      {data && <>
        <div className="table-scroll" role="region" aria-labelledby="audit-events" tabIndex={0} aria-busy={loading}>
          <table className="data-table audit-events"><thead><tr>
            <th scope="col"><input type="checkbox" aria-label={t('Select all events on this page')} checked={pageSelected} disabled={!ids.length} onChange={event => select(ids, event.target.checked)} /></th>
            {header('occurredAt', t('Timestamp'))}{header('actor', t('User'))}{header('actorRole', t('Role'))}{header('category', t('Module'))}{header('action', t('Action'))}
            {header('entityType', t('Entity'))}{header('result', t('Status'))}<th scope="col">{t('Details')}</th>
          </tr></thead><tbody>{data.items.map(event => <tr key={event.id} data-selected={selected.has(event.id) || undefined}>
            <td><input type="checkbox" aria-label={t('Select event {0}', event.id)} checked={selected.has(event.id)}
              disabled={!selected.has(event.id) && selected.size >= maxSelected} onChange={change => select([event.id], change.target.checked)} /></td>
            <td className="nowrap"><time dateTime={event.occurredAt}>{formatTimestamp(event.occurredAt)}</time></td>
            <td className="nowrap">{event.actor ?? t('System')}</td><td className="nowrap">{event.actorRole ? roleName(event.actorRole) : '–'}</td>
            <td className="nowrap">{words(event.category)}</td><td>{t(event.description ?? words(event.action))}</td>
            <td className="nowrap">{event.entityType ? words(event.entityType) : '–'}</td><td><AuditResultLabel value={event.result} /></td>
            <td><IconButton icon="eye" label={t('View details of event {0}', event.id)} aria-haspopup="dialog" onClick={() => setOpen(event.id)} /></td>
          </tr>)}</tbody></table>
          {!data.items.length && <p className="table-empty">{t('No audit events match these filters.')}</p>}
        </div>
        <Pagination page={page} size={size} total={data.total} busy={loading} onChange={(next, nextSize) => { setPage(next); setSize(nextSize) }} />
      </>}
    </section>
    {open !== undefined && <AuditDetailsDialog service={service} id={open} roleName={roleName} onClose={() => setOpen(undefined)} />}
    {exporting && data && <AuditExportDialog service={service} total={data.total} filtered={active.length > 0} query={query} selected={[...selected]} onClose={() => setExporting(false)} />}
  </section>
}
