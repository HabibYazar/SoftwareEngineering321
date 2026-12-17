import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AdmissionsPage } from './admissions/AdmissionsPage'
import { AuditLogsPage } from './admin/audit/AuditLogsPage'
import { HttpAuditLogsPage, HttpStaffManagementPage } from './admin/HttpAdminPages'
import type { AdminServices } from './admin/service'
import { StaffManagementPage } from './admin/staff/StaffManagementPage'
import { WorkingHoursPage } from './admin/hours/WorkingHoursPage'
import { AppointmentsPage } from './appointments/AppointmentsPage'
import { useAuth } from './auth/AuthProvider'
import { LoginPage } from './auth/LoginPage'
import { hasPermission } from './auth/permissions'
import { ProtectedRoute } from './auth/ProtectedRoute'
import { admissionsPath, appointmentsPath, auditLogsPath, doctorsPath, homePath, laboratoryPath, patientSearchPath, physicianSchedulePath,
  readPatientProfilePath, registrationPath, roleLabels, staffManagementPath, wardOccupancyPath, workflowRoutes, workingHoursPath } from './auth/routing'
import { AppLayout } from './components/AppLayout'
import { useFeedback, type Announce } from './components/FeedbackProvider'
import { headerRefreshForScope, type RefreshControlState, type RegisterHeaderRefresh } from './components/refresh'
import type { RefreshReport } from './components/refreshFeedback'
import { PhysicianSchedulePage } from './examinations/PhysicianSchedulePage'
import { LaboratoryPage } from './laboratory/LaboratoryPages'
import { useAppNavigation } from './navigation/useAppNavigation'
import { ArchitecturePage } from './pages/ArchitecturePage'
import { WorkspacePage } from './pages/WorkspacePage'
import { PatientRegistrationPage } from './patients/PatientRegistrationPage'
import { PatientProfilePage } from './patients/profile/PatientProfilePage'
import type { PatientProfileService } from './patients/profile/model'
import { PatientSearchPage } from './patients/search/PatientSearchPage'
import type { PatientSearchService } from './patients/search/model'
import { appendRecentPatient, updateRecentPatient, type PatientSummary } from './patients/recentPatients'
import type { Patient, PatientRegistrationService } from './patients/types'
import { DoctorDirectory } from './staff/DoctorDirectory'
import type { DirectoryServices } from './staff/service'
import type { SprintServices } from './sprintWorkflows/model'
import { WardOccupancyPage } from './wards/WardOccupancyPage'

const leaveMessages = {
  registration: 'Leave patient registration? An unsaved form will be lost. If a registration is in progress, its outcome may be unknown.',
  profile: 'Leave patient editing? Unsaved changes will be lost. If a save is in progress, its outcome may be unknown.',
  examination: 'Leave the examination note? Unsaved changes will be lost. If a save is in progress, its outcome may be unknown.',
}

// Geçmiş ve yenileme ortak yerleşimde paylaşılır. Korunan ekranların izni rota tanımından gelir.
function App({ audit, staffManagement, apiAudit, apiStaff, directory, registrationService, patientSearchService, patientProfileService, createSprintServices }: AdminServices & {
  directory: DirectoryServices
  registrationService: PatientRegistrationService
  patientSearchService: PatientSearchService
  patientProfileService: PatientProfileService
  createSprintServices: () => SprintServices
}) {
  const { role, username, sessionMarker, isSessionCurrent, busy, logout } = useAuth()
  const feedback = useFeedback()
  const sprint = useMemo(() => sessionMarker ? createSprintServices() : null, [createSprintServices, sessionMarker])
  // Kayıt ve düzenleme aynı ayrılma denetimini kullanır. Yalnızca açık form uyarı gösterebilir.
  const dirtyForm = useRef<keyof typeof leaveMessages | null>(null)
  const noteSaving = useRef(false)
  const setRegistrationDirty = useCallback((dirty: boolean) => { dirtyForm.current = dirty ? 'registration' : null }, [])
  const setProfileDirty = useCallback((dirty: boolean) => { dirtyForm.current = dirty ? 'profile' : null }, [])
  const setExaminationDirty = useCallback((dirty: boolean) => { dirtyForm.current = dirty ? 'examination' : null }, [])
  const setNoteSaving = useCallback((saving: boolean) => { noteSaving.current = saving }, [])
  function savingBlocksLeave() {
    if (noteSaving.current) {
      feedback.notify('warning', 'Wait for the examination note to finish saving before leaving.')
      return true
    }
    return false
  }
  // Native browser history changes have already happened when popstate/hashchange
  // fires. Preserve the synchronous guard for restoring the previous entry safely.
  function confirmBrowserLeave() {
    return !savingBlocksLeave() && (!dirtyForm.current || window.confirm(leaveMessages[dirtyForm.current]))
  }
  function requestLeave(accept: () => void) {
    if (savingBlocksLeave()) return
    if (!dirtyForm.current) { accept(); return }
    feedback.confirm({
      title: 'Leave this form?',
      description: leaveMessages[dirtyForm.current],
      action: 'Leave form',
      danger: true,
    }, () => { if (!savingBlocksLeave()) accept() })
  }
  const { path: route, navigate, back, forward, canGoBack, canGoForward } = useAppNavigation(role, confirmBrowserLeave, requestLeave, feedback.cancelConfirmation)
  const { cancelConfirmation, clearNotice } = feedback
  useLayoutEffect(() => { cancelConfirmation?.(); clearNotice?.() }, [route, cancelConfirmation, clearNotice])
  const [refreshVersion, setRefreshVersion] = useState(0)
  const refreshCounter = useRef(0)
  const refreshScope = useMemo(() => ({}), [route, sessionMarker])
  const pendingRefresh = useRef<{ scope: object; version: number; announce: Announce } | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [reportedRefresh, setReportedRefresh] = useState<{ scope: object; ready: boolean } | null>(null)
  const [searchRefreshReady, setSearchRefreshReady] = useState(false)
  const [pageRefresh, setPageRefresh] = useState<{ scope: object; controls: RefreshControlState } | null>(null)
  const registerHeader: RegisterHeaderRefresh = useCallback(controls => {
    setPageRefresh(previous => controls ? { scope: refreshScope, controls }
      : previous?.scope === refreshScope ? null : previous)
  }, [refreshScope])
  useLayoutEffect(() => { pendingRefresh.current = null; setRefreshing(false) }, [refreshScope])
  const refresh = useCallback(() => setRefreshVersion(++refreshCounter.current), [])
  const legacyRefreshReady = route === patientSearchPath ? searchRefreshReady
    : reportedRefresh?.scope === refreshScope && reportedRefresh.ready
  function manualRefresh() {
    if (!legacyRefreshReady || pendingRefresh.current !== null || !feedback.isCurrent()) return
    pendingRefresh.current = { scope: refreshScope, version: refreshCounter.current + 1, announce: feedback.begin() }
    setRefreshing(true)
    refresh()
  }
  const reportRefresh: RefreshReport = useCallback((version, outcome, demo) => {
    if (!isSessionCurrent() || version !== refreshCounter.current) return
    if (route !== patientSearchPath) {
      const ready = outcome === 'success' || outcome === 'error'
      setReportedRefresh(previous => previous?.scope === refreshScope && previous.ready === ready
        ? previous : { scope: refreshScope, ready })
    }
    const pending = pendingRefresh.current
    if (outcome === 'loading' || pending?.scope !== refreshScope || pending.version !== version) return
    pendingRefresh.current = null
    setRefreshing(false)
    const prefix = demo ? 'Demo: ' : ''
    if (outcome === 'success') pending.announce('success', prefix + 'Page data refreshed.')
    if (outcome === 'error') pending.announce('error', prefix + 'Could not refresh the page data.')
  }, [isSessionCurrent, refreshScope, route])
  const profile = readPatientProfilePath(route)
  const profileMode = profile?.mode
  const [recent, setRecent] = useState<{ session: object; patients: PatientSummary[] } | null>(null)
  const recentPatients = recent?.session === sessionMarker ? recent.patients : []

  // Önceki girişe ait özetler yeni girişte gösterilmez ve bellekten kaldırılır.
  useEffect(() => setRecent(null), [sessionMarker])

  function recordRegistration(patient: Patient) {
    if (!sessionMarker) return
    setRecent(previous => ({ session: sessionMarker, patients: appendRecentPatient(
      previous?.session === sessionMarker ? previous.patients : [], patient,
    ) }))
  }

  function recordUpdate(patient: Patient) {
    setRecent(previous => previous && previous.session === sessionMarker
      ? { ...previous, patients: updateRecentPatient(previous.patients, patient) } : previous)
    refresh()
  }

  useEffect(() => {
    const title = route === '/foundation' ? 'Architecture foundation'
      : profileMode ? (profileMode === 'edit' ? 'Edit patient profile' : 'View patient profile')
      : workflowRoutes.find(workflow => workflow.path === route)?.label
        ?? (role ? roleLabels[role] + ' home' : 'Staff sign in')
    document.title = title + ' | HMS Community'
  }, [profileMode, role, route])

  // Page controls share their handler with the header. These older screens use the refresh version instead.
  const versionedRefresh = route === doctorsPath || route === auditLogsPath || route === staffManagementPath
    || route === '/foundation' || route === patientSearchPath
  const headerRefresh = headerRefreshForScope(refreshScope, pageRefresh, versionedRefresh
    ? { onRefresh: manualRefresh, disabled: !legacyRefreshReady, refreshing } : undefined)
  const navigation = {
    canGoBack,
    canGoForward,
    onBack: back,
    onForward: forward,
    onRefresh: headerRefresh?.onRefresh,
    refreshDisabled: headerRefresh?.disabled,
    refreshing: headerRefresh?.refreshing,
  }

  function signOut() {
    requestLeave(() => void logout())
  }

  return <AppLayout role={role} route={route} busy={busy} onSignOut={signOut}
    onNavigate={navigate} navigation={navigation}>
    {route === '/foundation' && <ArchitecturePage refreshVersion={refreshVersion} reportRefresh={reportRefresh} />}
    {route === '/login' && <LoginPage />}
    {/* Bu ekranların demo durumu, merkezi rota yetkisini değiştirmez. */}
    {route === auditLogsPath && <ProtectedRoute path={auditLogsPath}>
      {apiAudit ? <HttpAuditLogsPage service={apiAudit} refreshVersion={refreshVersion} reportRefresh={reportRefresh} /> : <AuditLogsPage service={audit} refreshVersion={refreshVersion} reportRefresh={reportRefresh} />}
    </ProtectedRoute>}
    {route === staffManagementPath && <ProtectedRoute path={staffManagementPath}>
      {apiStaff ? <HttpStaffManagementPage service={apiStaff} username={username} refreshVersion={refreshVersion} reportRefresh={reportRefresh} /> : <StaffManagementPage service={staffManagement} username={username} refreshVersion={refreshVersion} reportRefresh={reportRefresh} />}
    </ProtectedRoute>}
    {route === doctorsPath && <ProtectedRoute path={doctorsPath}>
      <DoctorDirectory directory={directory} refreshVersion={refreshVersion} reportRefresh={reportRefresh} />
    </ProtectedRoute>}
    {route === registrationPath && <ProtectedRoute path={registrationPath}>
      <PatientRegistrationPage service={registrationService} onDirtyChange={setRegistrationDirty} onRegistered={recordRegistration} />
    </ProtectedRoute>}
    {/* Profilden dönünce ölçütler korunur. İş akışından veya oturumdan çıkınca arama kaldırılır. */}
    {(route === patientSearchPath || profile) && <ProtectedRoute path={patientSearchPath}>
      <div hidden={route !== patientSearchPath}>
        <PatientSearchPage service={patientSearchService} refreshVersion={refreshVersion}
          reportRefresh={reportRefresh} onRefreshReady={setSearchRefreshReady} active={route === patientSearchPath} recentPatients={recentPatients} />
      </div>
    </ProtectedRoute>}
    {profile && <ProtectedRoute path={route}>
      {profile.mode === 'edit'
        ? <PatientProfilePage key={route} mode="edit" patientId={profile.id} service={patientProfileService}
          onDirtyChange={setProfileDirty} onSaved={recordUpdate} sprint={sprint} />
        : <PatientProfilePage key={route} mode="view" patientId={profile.id} load={patientProfileService.load} sprint={sprint} />}
    </ProtectedRoute>}
    {sprint && route === appointmentsPath && <ProtectedRoute path={route}>
      <AppointmentsPage service={sprint.appointments} examinations={sprint.examinations} demo={sprint.mode === 'demo'}
        canCheckIn={hasPermission(role, 'checkInPatients')} />
    </ProtectedRoute>}
    {sprint && route === physicianSchedulePath && <ProtectedRoute path={route}>
      <PhysicianSchedulePage services={sprint} onDirtyChange={setExaminationDirty}
        onNoteSavingChange={setNoteSaving} requestLeave={requestLeave} registerHeader={registerHeader} />
    </ProtectedRoute>}
    {sprint && route === workingHoursPath && <ProtectedRoute path={route}>
      <WorkingHoursPage service={sprint.hours} demo={sprint.mode === 'demo'} />
    </ProtectedRoute>}
    {sprint && route === laboratoryPath && <ProtectedRoute path={route}>
      <LaboratoryPage service={sprint.laboratory} demo={sprint.mode === 'demo'} registerHeader={registerHeader} />
    </ProtectedRoute>}
    {sprint && route === wardOccupancyPath && <ProtectedRoute path={route}>
      <WardOccupancyPage service={sprint.wards} demo={sprint.mode === 'demo'} registerHeader={registerHeader} />
    </ProtectedRoute>}
    {sprint && route === admissionsPath && <ProtectedRoute path={route}>
      <AdmissionsPage service={sprint.admissions} demo={sprint.mode === 'demo'} canManage={hasPermission(role, 'manageAdmissions')}
        registerHeader={registerHeader} />
    </ProtectedRoute>}
    {role && route === homePath(role) && <WorkspacePage role={role} />}
  </AppLayout>
}

export default App
