import { locale, t } from '../../i18n/language'
import { useState, type FormEvent } from 'react'
import { Dialog } from '../../components/Dialog'
import { downloadBlob } from '../../components/download'
import { hospitalToday } from '../../components/time'
import { Alert, Button, Icon } from '../../components/ui'
import { useAction } from '../../sprintWorkflows/ui'
import type { ApiAuditQuery, ApiAuditService, AuditExportFormat } from '../httpAdminService'
import { maxSelected } from './auditModel'

type Scope = 'all' | 'filtered' | 'selected'
const previewLimit = 200_000
const exportLimit = 20_000

// Sunucu bütün dosyayı yetki, maskeleme ve denetim kurallarıyla üretir; tarayıcı yalnızca kaydeder veya gösterir.
export function AuditExportDialog({ service, total, filtered, query, selected, onClose }: {
  service: ApiAuditService; total: number; filtered: boolean; query: ApiAuditQuery; selected: number[]; onClose: () => void
}) {
  const [scope, setScope] = useState<Scope>(selected.length ? 'selected' : filtered ? 'filtered' : 'all')
  const [format, setFormat] = useState<AuditExportFormat>('xlsx')
  const [preview, setPreview] = useState<{ text: string; cut: boolean; blob: Blob }>()
  const action = useAction()
  const tooMany = scope === 'filtered' && total > exportLimit || scope === 'all' && !filtered && total > exportLimit
  const name = 'audit-log-' + hospitalToday() + '.' + format
  const change = (update: () => void) => { update(); setPreview(undefined); action.clear() }
  const file = (signal: AbortSignal) => service.export(format, scope === 'selected' ? { ids: selected } : scope === 'filtered' ? query : { sort: query.sort }, signal)

  function download(event: FormEvent) {
    event.preventDefault()
    if (preview) { downloadBlob(preview.blob, name); return }
    void action.run(file, blob => { downloadBlob(blob, name); return t('Audit log exported.') })
  }
  function view() {
    void action.run(async signal => {
      const blob = await file(signal)
      const text = JSON.stringify(JSON.parse(await blob.text()), null, 2)
      return { blob, text: text.slice(0, previewLimit), cut: text.length > previewLimit }
    }, result => { setPreview(result); return '' })
  }

  const scopes: [Scope, string, string, boolean][] = [
    ['all', t('All events'), t('Every recorded event'), false],
    ['filtered', t('Filtered events'), filtered ? t('{0} events match the current filters', total.toLocaleString(locale())) : t('No filter is active'), !filtered],
    ['selected', t('Selected events'), selected.length ? t('{0} of at most {1}', selected.length, maxSelected) : t('Select events in the table first'), !selected.length]]
  return <Dialog className={preview ? 'audit-export audit-export--wide' : 'audit-export'} title={t('Export Audit Log')} description={t('The export itself is recorded in the audit log.')} onClose={onClose}>
    <form className="staff-form" onSubmit={download}>
      <fieldset className="option-list" disabled={action.busy}><legend>{t('Events')}</legend>{scopes.map(([key, label, detail, disabled]) =>
        <label key={key}><input type="radio" name="audit-scope" checked={scope === key} disabled={disabled} onChange={() => change(() => setScope(key))} />
          <span><strong>{label}</strong><small>{detail}</small></span></label>)}</fieldset>
      <fieldset className="option-list" disabled={action.busy}><legend>{t('Format')}</legend>
        <label><input type="radio" name="audit-format" checked={format === 'xlsx'} onChange={() => change(() => setFormat('xlsx'))} /><span><strong>{t('Excel')}</strong><small>{t('Excel workbook (.xlsx)')}</small></span></label>
        <label><input type="radio" name="audit-format" checked={format === 'json'} onChange={() => change(() => setFormat('json'))} /><span><strong>{t('JSON')}</strong><small>{t('Structured file for other systems')}</small></span></label>
        <p className="field-hint">{t('The file content is always in English, whichever language you use here.')}</p></fieldset>
      {tooMany && <Alert tone="warning">{t('One file holds up to {0} events. Narrow the date range or the filters first.', exportLimit.toLocaleString(locale()))}</Alert>}
      {action.error && <Alert tone="error">{action.error.code === 'VALIDATION_FAILED' ? t('One file holds up to {0} events. Narrow the date range or the filters first.', exportLimit.toLocaleString(locale())) : t(action.error.message)}</Alert>}
      {preview && <div className="audit-json"><pre tabIndex={0} aria-label={t('JSON preview')}>{preview.text}</pre>
        {preview.cut && <p className="field-hint">{t('The preview is shortened. The downloaded file is complete.')}</p>}</div>}
      <div className="dialog-actions">
        {format === 'json' && !preview && <Button variant="secondary" disabled={action.busy || tooMany} onClick={view}><Icon name="eye" /> {t('View JSON')}</Button>}
        <Button type="submit" disabled={action.busy || tooMany} loading={action.busy}><Icon name="download" /> {t('Download')}</Button>
      </div>
    </form>
  </Dialog>
}
