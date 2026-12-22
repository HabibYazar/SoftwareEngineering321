import type { ReactNode } from 'react'
import { useAuth } from './AuthProvider'
import { canAccessRoute, missingForRoute } from './routing'
import { MissingPermission } from '../components/MissingPermission'
import { PageHeading } from '../components/PageHeading'

// Oturum değiştiğinde gezinme henüz eşitlenmediyse bile korunan bileşen oluşturulmaz.
export function ProtectedRoute({ path, children }: { path: string; children: ReactNode }) {
  const { role, granted } = useAuth()
  if (!role || !canAccessRoute(path, role, granted)) return null
  // Yeni verilen izin tek başına yetmiyorsa boş veya hatalı ekran yerine eksik olan söylenir.
  const missing = missingForRoute(path, role, granted)
  if (!missing.length) return children
  return <section className="admin-page" aria-labelledby="page-title">
    <PageHeading path={path} />
    <MissingPermission permissions={missing} />
  </section>
}
