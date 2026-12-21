import { listWorkflowGroups, roleLabels } from '../auth/routing'
import { hasPermission, type GrantedCodes } from '../auth/permissions'
import type { Role } from '../auth/types'
import { Card, Icon } from '../components/ui'
import type { RegisterHeaderRefresh } from '../components/refresh'
import type { SprintServices } from '../sprintWorkflows/model'
import type { DirectoryServices } from '../staff/service'
import { WorkspaceOverview } from './WorkspaceOverview'

export function WorkspacePage({ role, granted, sprint, directory, registerHeader }: {
  role: Role; granted?: GrantedCodes; sprint?: SprintServices | null; directory?: DirectoryServices; registerHeader?: RegisterHeaderRefresh
}) {
  const workflows = listWorkflowGroups(role, granted).flatMap(group => group.routes)
  const receptionTools = (['registerPatients', 'searchPatients', 'viewDoctors'] as const)
    .every(permission => hasPermission(role, permission, granted))
  const description = role === 'Administrator' ? 'Open patient care, laboratory, inpatient and staff workflows.'
    : role === 'Receptionist' && receptionTools ? 'Register patients, find records, and look up doctors.'
    : 'You are signed in.'

  return <section className="intro workspace" aria-labelledby="page-title">
    <header className="workspace-hero">
      <div>
        <h1 id="page-title" tabIndex={-1}>{roleLabels[role]} workspace</h1>
        <p>{description}</p>
      </div>
      <span className="hero-mark" aria-hidden="true"><Icon name="medical" /></span>
    </header>

    {sprint && <WorkspaceOverview role={role} granted={granted} sprint={sprint} directory={directory} registerHeader={registerHeader} />}

    {workflows.length > 0 ? <section className="workspace-actions" aria-labelledby="workflow-title">
      <h2 id="workflow-title">Quick actions</h2>
      <ul className="workspace-grid">
        {workflows.map(({ path, icon, description, label }) => <li key={path}>
          <a className="workspace-link" href={'#' + path} data-icon={icon}>
            <span className="feature-icon"><Icon name={icon} /></span>
            <span className="workspace-arrow"><Icon name="arrow" /></span>
            <h3>{label}</h3>
            <p className="muted">{description}</p>
          </a>
        </li>)}
      </ul>
    </section> : <Card className="workspace-empty">
      <span className="feature-icon"><Icon name="archive" /></span>
      <div>
        <h2>No tools available</h2>
        <p className="muted">Your role currently has no workflow tools.</p>
      </div>
    </Card>}
  </section>
}
