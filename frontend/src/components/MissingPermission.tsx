import { t, words } from '../i18n/language'
import { codesFor, permissionNames, type Permission } from '../auth/permissions'
import { Alert } from './ui'

const nameOf = (code: string) => '“' + t(permissionNames[code] ?? words(code)) + '”'

// Yönetici Rol İzinleri sayfasında aynı adları görür; kullanıcı neyi istemesi gerektiğini söyleyebilir.
export function MissingPermission({ permissions, subject = t('This page') }: { permissions: readonly Permission[]; subject?: string }) {
  const names = permissions.map(permission => codesFor(permission).map(nameOf).join(' ' + t('or') + ' ')).join(' ' + t('and') + ' ')
  return <Alert tone="warning">{t('{0} also needs {1}. Ask an administrator to grant this permission to your role.', subject, names)}</Alert>
}
