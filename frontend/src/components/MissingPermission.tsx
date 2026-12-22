import { codesFor, type Permission } from '../auth/permissions'
import { Alert } from './ui'

// Yönetici matriste aynı kodları görür; kullanıcı neyi istemesi gerektiğini söyleyebilir.
export function MissingPermission({ permissions, subject = 'This page' }: { permissions: readonly Permission[]; subject?: string }) {
  const codes = permissions.map(permission => codesFor(permission).join(' or ')).join(' and ')
  return <Alert tone="warning">{subject} also needs {codes}. Ask an administrator to grant this permission to your role.</Alert>
}
