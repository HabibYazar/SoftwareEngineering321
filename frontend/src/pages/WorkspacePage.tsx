import { t } from '../i18n'
import type { ApiAuditService, ApiStaffService } from '../admin/httpAdminService'
import { useState } from 'react'
import { canViewDoctors, listWorkflowGroups, roleLabels } from '../auth/routing'
import type { Role } from '../auth/types'
import { Button, Card, Icon } from '../components/ui'
import type { RegisterHeaderRefresh } from '../components/refresh'
import type { SprintServices } from '../sprintWorkflows/model'
import type { DirectoryServices } from '../staff/service'
import { OperationsDashboard } from './OperationsDashboard'
import { WorkspaceOverview } from './WorkspaceOverview'

export function WorkspacePage({ staff, audit, directoryAccess, checkDirectory, role, sprint, directory, registerHeader }: {
  staff?: ApiStaffService | null; audit?: ApiAuditService | null
  directoryAccess?: boolean; checkDirectory?: () => Promise<boolean>
  role: Role; sprint?: SprintServices | null; directory?: DirectoryServices; registerHeader?: RegisterHeaderRefresh
}) {
  const [message, setMessage] = useState('')
  const workflows = listWorkflowGroups(role, directoryAccess).flatMap(group => group.routes)
  const description = role === 'Administrator' ? 'Open patient care, laboratory, inpatient and staff workflows.'
    : role === 'Receptionist' ? 'Register patients, find records, and look up doctors.'
    : 'You are signed in.'

  const admin=role==='Administrator'
  // The sidebar already lists every tool, so the live dashboard does not repeat them.
  if (admin && sprint?.mode === 'http') return <section className="intro workspace operations" aria-labelledby="page-title">
    <OperationsDashboard staff={staff} audit={audit} sprint={sprint} directory={directory} registerHeader={registerHeader} />
  </section>
  return <section className={admin?'intro workspace operations':'intro workspace'} aria-labelledby="page-title">
    {admin?<h1 id="page-title" tabIndex={-1}>{t('Hospital operations')}</h1>:<header className="workspace-hero">
      <div>
        <h1 id="page-title" tabIndex={-1}>{t(roleLabels[role])} {t("workspace")}</h1>
        <p>{t(description)}</p>
      </div>
      <span className="hero-mark" aria-hidden="true"><Icon name="medical" /></span>
    </header>}

    {sprint && <WorkspaceOverview directoryAccess={directoryAccess} role={role} sprint={sprint} directory={directory} registerHeader={registerHeader} />}

    {!canViewDoctors(role) && checkDirectory && <div className="admin-actions">
      <Button variant="secondary" disabled={message === 'Checking…'} onClick={async () => {
        setMessage('Checking…')
        try { setMessage(await checkDirectory() ? 'Find a doctor is available.' : 'No directory access.') }
        catch { setMessage('Unable to check access. Try again.') }
      }}>{t("Check directory access")}</Button><span role="status">{t(message)}</span>
    </div>}
    {workflows.length > 0 ? <details className="workspace-actions" open={!admin}>
      <summary>{t('Tools')} · {workflows.length}</summary>
      <ul className="workspace-grid">
        {workflows.map(({ path, icon, description, label }) => <li key={path}>
          <a className="workspace-link" href={'#' + path} data-icon={icon}>
            <span className="feature-icon"><Icon name={icon} /></span>
            <span className="workspace-arrow"><Icon name="arrow" /></span>
            <h3>{t(label)}</h3>
            <p className="muted">{t(description)}</p>
          </a>
        </li>)}
      </ul>
    </details> : <Card className="workspace-empty">
      <span className="feature-icon"><Icon name="archive" /></span>
      <div>
        <h2>{t("No tools available")}</h2>
        <p className="muted">{t("Your role currently has no workflow tools.")}</p>
      </div>
    </Card>}
  </section>
}
