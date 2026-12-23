import { t } from '../i18n/language'
import type { ReactNode } from 'react'
import { workflowRoute } from '../auth/routing'
import { Icon, type IconName } from './ui'
import './pageHeading.css'

// Simge, ad ve açıklama tek satırda durur; dar ekranda açıklama adın altına iner.
export function HeadingText({ icon, id = 'page-title', title, description }: { icon: IconName; id?: string; title: string; description: ReactNode }) {
  return <div className="heading-text">
    <span className="heading-icon"><Icon name={icon} /></span>
    <h1 id={id} tabIndex={-1}>{title}</h1>
    <p>{description}</p>
  </div>
}

// Başlık ve açıklama menüdeki ekran tanımından gelir; menü ile sayfa hiçbir zaman farklı ad göstermez.
export function PageHeading({ path, id, title, description, actions }: {
  path: string; id?: string; title?: string; description?: ReactNode; actions?: ReactNode
}) {
  const page = workflowRoute(path)
  return <div className="page-heading">
    <HeadingText icon={page.icon} id={id} title={title ?? t(page.label)} description={description ?? t(page.description)} />
    {actions && <div className="page-actions">{actions}</div>}
  </div>
}
