import { t } from '../i18n/language'
import { codesFor, type Permission } from '../auth/permissions'
import { Alert } from './ui'

// Yönetici matriste aynı kodları görür; kullanıcı neyi istemesi gerektiğini söyleyebilir.
export function MissingPermission({ permissions, subject = t('This page') }: { permissions: readonly Permission[]; subject?: string }) {
  const codes = permissions.map(permission => codesFor(permission).join(' ' + t('or') + ' ')).join(' ' + t('and') + ' ')
  return <Alert tone="warning">{t('{0} also needs {1}. Ask an administrator to grant this permission to your role.', subject, codes)}</Alert>
}
