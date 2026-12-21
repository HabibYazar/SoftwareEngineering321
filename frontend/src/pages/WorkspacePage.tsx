import { t } from '../i18n'
import type { ApiAuditService, ApiStaffService } from '../admin/httpAdminService'
import { useState } from 'react'
import { canViewDoctors, listWorkflowGroups, roleLabels } from '../auth/routing'
import type { Role } from '../auth/types'
import { Button, Card, Icon } from '../components/ui'
import type { RegisterHeaderRefresh } from '../components/refresh'
import type { SprintServices } from '../sprintWorkflows/model'
import type { DirectoryServices } from '../staff/service'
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

  return <section className="intro workspace" aria-labelledby="page-title">
    <header className="workspace-hero">
      <div>
        <h1 id="page-title" tabIndex={-1}>{t(roleLabels[role])} {t("workspace")}</h1>
        <p>{t(description)}</p>
      </div>
      <span className="hero-mark" aria-hidden="true"><Icon name="medical" /></span>
    </header>

    {sprint && <WorkspaceOverview staff={staff} audit={audit} directoryAccess={directoryAccess} role={role} sprint={sprint} directory={directory} registerHeader={registerHeader} />}

    {!canViewDoctors(role) && checkDirectory && <div className="admin-actions">
      <Button variant="secondary" disabled={message === 'Checking…'} onClick={async () => {
        setMessage('Checking…')
        try { setMessage(await checkDirectory() ? 'Find a doctor is available.' : 'No directory access.') }
        catch { setMessage('Unable to check access. Try again.') }
      }}>{t("Check directory access")}</Button><span role="status">{t(message)}</span>
    </div>}
    {workflows.length > 0 ? <section className="workspace-actions" aria-labelledby="workflow-title">
      <h2 id="workflow-title">{t("Quick actions")}</h2>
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
    </section> : <Card className="workspace-empty">
      <span className="feature-icon"><Icon name="archive" /></span>
      <div>
        <h2>{t("No tools available")}</h2>
        <p className="muted">{t("Your role currently has no workflow tools.")}</p>
      </div>
    </Card>}
  </section>
}
