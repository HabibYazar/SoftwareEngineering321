import { t } from './i18n/language'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { createAdminServices } from './admin/service'
import { AuthProvider } from './auth/AuthProvider'
import { createAuthorizedRequest } from './auth/authorizedRequest'
import { initializeAuth } from './auth/service'
import { FeedbackProvider } from './components/FeedbackProvider'
import { createPatientProfileService } from './patients/profile/service'
import { createPatientSearchService } from './patients/search/service'
import { createSprintServiceFactory } from './sprintWorkflows/service'
import { createRegistrationService } from './patients/service'
import { createDirectoryServices } from './staff/service'
import { initializeTheme } from './theme/preference'
import './style.css'
import './staff/directory.css'
import './admin/admin.css'
import './sprintWorkflows/sprint.css'

// Oturum, klinisyen, kayıt ve arama servisleri bağımsız seçilir. Tema ilk React çiziminden önce uygulanır.
initializeTheme()

// Gerçek iş servisleri, giriş ve çıkışla aynı oturumu ve ilgili iş akışının iznini kullanır.
// Başlangıç rotası çözümlenmeden önce aynı sekmedeki oturum doğrulanır.
let tabStorage: Storage | null = null
try { tabStorage = window.sessionStorage } catch { /* Tarayıcı depolamayı engelliyor olabilir. */ }

initializeAuth(tabStorage).then(async ({ authService, session }) => {
  const [adminServices, directory, registrationService, patientSearchService, patientProfileService, createSprintServices] = await Promise.all([
    createAdminServices(session),
    createDirectoryServices(createAuthorizedRequest(session, 'viewDoctors')),
    createRegistrationService(createAuthorizedRequest(session, 'registerPatients')),
    createPatientSearchService(createAuthorizedRequest(session, 'searchPatients')),
    createPatientProfileService(session),
    createSprintServiceFactory(session),
  ])
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <AuthProvider service={authService} session={session}>
        <FeedbackProvider>
          <App {...adminServices} directory={directory} registrationService={registrationService} patientSearchService={patientSearchService}
            patientProfileService={patientProfileService} createSprintServices={createSprintServices} />
        </FeedbackProvider>
      </AuthProvider>
    </StrictMode>,
  )
}).catch(() => {
  document.getElementById('root')!.textContent = t('Unable to start the application. Please reload the page.')
})
