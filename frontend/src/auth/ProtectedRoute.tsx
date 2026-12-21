import type { ReactNode } from 'react'
import { useAuth } from './AuthProvider'
import { canAccessRoute, missingForRoute, workflowRoutes } from './routing'
import { MissingPermission } from '../components/MissingPermission'

// Oturum değiştiğinde gezinme henüz eşitlenmediyse bile korunan bileşen oluşturulmaz.
export function ProtectedRoute({ path, children }: { path: string; children: ReactNode }) {
  const { role, granted } = useAuth()
  if (!role || !canAccessRoute(path, role, granted)) return null
  // Yeni verilen izin tek başına yetmiyorsa boş veya hatalı ekran yerine eksik olan söylenir.
  const missing = missingForRoute(path, role, granted)
  if (!missing.length) return children
  return <section className="intro" aria-labelledby="page-title">
    <div className="page-heading"><h1 id="page-title" tabIndex={-1}>{workflowRoutes.find(route => route.path === path)?.heading}</h1></div>
    <MissingPermission permissions={missing} />
  </section>
}