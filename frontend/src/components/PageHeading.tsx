import type { ReactNode } from 'react'
import { workflowRoute } from '../auth/routing'

// Başlık ve açıklama menüdeki ekran tanımından gelir; menü ile sayfa hiçbir zaman farklı ad göstermez.
export function PageHeading({ path, id = 'page-title', title, description, actions }: {
  path: string; id?: string; title?: string; description?: ReactNode; actions?: ReactNode
}) {
  const page = workflowRoute(path)
  return <div className="page-heading">
    <div><h1 id={id} tabIndex={-1}>{title ?? page.label}</h1><p className="muted">{description ?? page.description}</p></div>
    {actions && <div className="page-actions">{actions}</div>}
  </div>
}
