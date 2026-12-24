import { t, useLanguage } from './i18n/language'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AdmissionsPage } from './admissions/AdmissionsPage'
import { AuditLogsPage } from './admin/audit/AuditLogsPage'
import { HttpAuditLogsPage } from './admin/audit/HttpAuditLogsPage'
import { HttpStaffManagementPage } from './admin/staff/HttpStaffManagementPage'
import type { AdminServices } from './admin/service'
import { StaffManagementPage } from './admin/staff/StaffManagementPage'
import { WorkingHoursPage } from './admin/hours/WorkingHoursPage'
import { PhysicianShiftsPage } from './admin/shifts/PhysicianShiftsPage'
import { AppointmentsPage } from './appointments/AppointmentsPage'
import { useAuth } from './auth/AuthProvider'
import { ChangePasswordPage } from './auth/ChangePasswordPage'
import { LoginPage } from './auth/LoginPage'
import { ProtectedRoute } from './auth/ProtectedRoute'
import { accountPasswordPath, admissionsPath, appointmentsPath, auditLogsPath, bedCapacityPath, canAccessRoute, doctorsPath, homePath, laboratoryPath, patientSearchPath, physicianSchedulePath,
  readPatientProfilePath, registrationPath, staffManagementPath, wardOccupancyPath, workflowRoutes, workingHoursPath,
  bedCleaningPath, physicianShiftsPath, wardManagementPath } from './auth/routing'
import { isPhysicianRole } from './auth/types'
import { AppLayout } from './components/AppLayout'
import { useFeedback, type Announce } from './components/FeedbackProvider'
import { headerRefreshForScope, type RefreshControlState, type RegisterHeaderRefresh } from './components/refresh'
import type { RefreshReport } from './components/refreshFeedback'
import { PhysicianSchedulePage } from './examinations/PhysicianSchedulePage'
import { LaboratoryPage } from './laboratory/LaboratoryPages'
import { useAppNavigation } from './navigation/useAppNavigation'
import { BedCapacityPage } from './capacity/BedCapacityPage'
import { WorkspacePage } from './pages/WorkspacePage'
import { PatientRegistrationPage } from './patients/PatientRegistrationPage'
import { PatientProfilePage } from './patients/profile/PatientProfilePage'
import type { PatientProfileService } from './patients/profile/model'
import { PatientSearchPage } from './patients/search/PatientSearchPage'
import type { PatientSearchService } from './patients/search/model'
import { appendRecentPatient, updateRecentPatient, type PatientSummary } from './patients/recentPatients'
import type { Patient, PatientRegistrationService } from './patients/types'
import { DoctorDirectory } from './staff/DoctorDirectory'
import { FindDoctorPage } from './staff/FindDoctorPage'
import type { DirectoryServices } from './staff/service'
import type { SprintServices } from './sprintWorkflows/model'
import { WardOccupancyPage } from './wards/WardOccupancyPage'
import { BedCleaningPage, WardInventoryPage } from './wards/WardInventoryPage'

// Yenilenecek kaydı olmayan ekranlarda Refresh oturumu ve izinleri sunucudan yeniden okur; ileti bunu açıkça söyler.
const accessOnly: Partial<Record<string, string>> = {
  [registrationPath]: 'This form has no saved data to reload. Your entries are unchanged.',
  [patientSearchPath]: 'There is no search to repeat yet.',
  [laboratoryPath]: 'The laboratory worklist is still unavailable in this release.',
}

const leaveMessages = {
  registration: 'Leave patient registration? An unsaved form will be lost. If a registration is in progress, its outcome may be unknown.',
  profile: 'Leave patient editing? Unsaved changes will be lost. If a save is in progress, its outcome may be unknown.',
  examination: 'Leave the clinical record? Unsaved changes will be lost. If a save is in progress, its outcome may be unknown.',
  hours: 'Leave doctor working hours? Unsaved changes to the weekly schedule will be lost.',
  map: 'Leave the map editor? Changes to the floor plan that were not saved will be lost.',
}

// Geçmiş ve yenileme ortak yerleşimde paylaşılır. Korunan ekranların izni rota tanımından gelir.
function App({ audit, staffManagement, apiAudit, apiStaff, directory, registrationService, patientSearchService, patientProfileService, createSprintServices }: AdminServices & {
  directory: DirectoryServices
  registrationService: PatientRegistrationService
  patientSearchService: PatientSearchService
  patientProfileService: PatientProfileService
  createSprintServices: () => SprintServices
}) {
  const language = useLanguage()
  const { role, granted, can, checkPermissions, recheckAccess, username, sessionMarker, isSessionCurrent, busy, logout, renameSignedInUser,
    passwordChangeRequired, changePassword } = useAuth()
  const feedback = useFeedback()
  const sprint = useMemo(() => sessionMarker ? createSprintServices() : null, [createSprintServices, sessionMarker])
  // Kayıt ve düzenleme aynı ayrılma denetimini kullanır. Yalnızca açık form uyarı gösterebilir.
  const dirtyForm = useRef<keyof typeof leaveMessages | null>(null)
  const noteSaving = useRef(false)
  const setRegistrationDirty = useCallback((dirty: boolean) => { dirtyForm.current = dirty ? 'registration' : null }, [])
  const setProfileDirty = useCallback((dirty: boolean) => { dirtyForm.current = dirty ? 'profile' : null }, [])
  const setExaminationDirty = useCallback((dirty: boolean) => { dirtyForm.current = dirty ? 'examination' : null }, [])
  const setHoursDirty = useCallback((dirty: boolean) => { dirtyForm.current = dirty ? 'hours' : null }, [])
  const setMapDirty = useCallback((dirty: boolean) => { dirtyForm.current = dirty ? 'map' : null }, [])
  const setNoteSaving = useCallback((saving: boolean) => { noteSaving.current = saving }, [])
  const setProfileClinicalDraft = useCallback((dirty: boolean, saving: boolean) => {
    setExaminationDirty(dirty)
    setNoteSaving(saving)
  }, [setExaminationDirty, setNoteSaving])
  function savingBlocksLeave() {
    if (noteSaving.current) {
      feedback.notify('warning', t('Wait for the clinical record to finish saving before leaving.'))
      return true
    }
    return false
  }
  // Native browser history changes have already happened when popstate/hashchange
  // fires. Preserve the synchronous guard for restoring the previous entry safely.
  function confirmBrowserLeave() {
    return !savingBlocksLeave() && (!dirtyForm.current || window.confirm(t(leaveMessages[dirtyForm.current])))
  }
  function requestLeave(accept: () => void) {
    if (savingBlocksLeave()) return
    if (!dirtyForm.current) { accept(); return }
    feedback.confirm({
      title: t('Leave this form?'),
      description: t(leaveMessages[dirtyForm.current]),
      action: t('Leave form'),
      danger: true,
    }, () => { if (!savingBlocksLeave()) accept() })
  }
  const { path: route, navigate, back, forward, canGoBack, canGoForward } = useAppNavigation(role, confirmBrowserLeave, requestLeave, feedback.cancelConfirmation, granted)
  const { cancelConfirmation, clearNotice, notify } = feedback
  useLayoutEffect(() => { cancelConfirmation?.(); clearNotice?.() }, [route, cancelConfirmation, clearNotice])
  // Açık sayfanın izni kaldırılınca ana sayfaya dönülür; nedeni söylenmezse hata gibi görünür.
  const shownRoute = useRef(route)
  const announce = useRef(notify)
  useEffect(() => { announce.current = notify })
  useEffect(() => {
    const previous = shownRoute.current
    shownRoute.current = route
    if (role && previous !== route && previous !== '/login' && !canAccessRoute(previous, role, granted)) {
      announce.current('warning', t('Your role permissions changed. The page you had open is no longer available.'))
    }
  }, [route, role, granted])
  const [refreshVersion, setRefreshVersion] = useState(0)
  const refreshCounter = useRef(0)
  const refreshScope = useMemo(() => ({}), [route, sessionMarker])
  const pendingRefresh = useRef<{ scope: object; version: number; announce: Announce } | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [reportedRefresh, setReportedRefresh] = useState<{ scope: object; ready: boolean } | null>(null)
  const [searchRefreshReady, setSearchRefreshReady] = useState(false)
  const [searching, setSearching] = useState(false)
  const reportSearch = useCallback((ready: boolean, busy = false) => { setSearchRefreshReady(ready); setSearching(busy) }, [])
  const [checkingAccess, setCheckingAccess] = useState(false)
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
  async function refreshAccess() {
    if (!recheckAccess || checkingAccess || !feedback.isCurrent()) return
    const announce = feedback.begin()
    const note = t(accessOnly[route] ?? 'This page has no data to reload.')
    setCheckingAccess(true)
    const read = await recheckAccess()
    setCheckingAccess(false)
    if (read) announce(route === laboratoryPath ? 'warning' : 'success', t('{0} Your access was checked again.', note))
    else announce('error', t('Could not reach the server to check your access. Try again.'))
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
    const prefix = demo ? t('Demo:') + ' ' : ''
    if (outcome === 'success') pending.announce('success', t('{0}Page data refreshed.', prefix))
    if (outcome === 'error') pending.announce('error', t('{0}Could not refresh the page data.', prefix))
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
    const title = profileMode ? (profileMode === 'edit' ? t('Edit Patient Profile') : t('Patient Profile'))
      : t(workflowRoutes.find(workflow => workflow.path === route)?.label)
        ?? (role ? t('Hospital Overview') : t('Staff Sign In'))
    document.title = t('{0} | HMS Community', title)
  }, [profileMode, role, route, language])

  // Page controls share their handler with the header. These older screens use the refresh version instead.
  // Anything else has no page data; the header then rereads the session and permissions.
  const versionedRefresh = route === doctorsPath || route === auditLogsPath || route === staffManagementPath
    || (route === patientSearchPath && (searchRefreshReady || searching)) || route === appointmentsPath
  const headerRefresh = headerRefreshForScope(refreshScope, pageRefresh, versionedRefresh
    ? { onRefresh: manualRefresh, disabled: !legacyRefreshReady, refreshing }
    : recheckAccess && { onRefresh: () => void refreshAccess(), disabled: checkingAccess, refreshing: checkingAccess })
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

  // US-01 (#341): with a temporary password only the change screen is shown, without the menu.
  if (role && passwordChangeRequired) {
    return <AppLayout role={null} route={route} busy={busy} onSignOut={signOut} onNavigate={navigate}
      navigation={{ canGoBack: false, canGoForward: false, onBack() {}, onForward() {} }}>
      <ChangePasswordPage forced />
    </AppLayout>
  }

  return <AppLayout role={role} granted={granted} route={route} busy={busy} onSignOut={signOut}
    onChangePassword={changePassword ? () => navigate(accountPasswordPath) : undefined}
    onNavigate={navigate} navigation={navigation}>
    {role && route === accountPasswordPath && <ChangePasswordPage forced={false} />}
    {route === '/login' && <LoginPage />}
    {/* Bu ekranların demo durumu, merkezi rota yetkisini değiştirmez. */}
    {route === auditLogsPath && <ProtectedRoute path={auditLogsPath}>
      {apiAudit ? <HttpAuditLogsPage service={apiAudit} refreshVersion={refreshVersion} reportRefresh={reportRefresh} /> : <AuditLogsPage service={audit} refreshVersion={refreshVersion} reportRefresh={reportRefresh} />}
    </ProtectedRoute>}
    {route === staffManagementPath && <ProtectedRoute path={staffManagementPath}>
      {apiStaff ? <HttpStaffManagementPage service={apiStaff} analytics={sprint?.analytics} username={username} can={can} canRename={role === 'Administrator'}
        onPermissionsChange={() => void checkPermissions()} refreshVersion={refreshVersion} reportRefresh={reportRefresh}
        onRenameSelf={renameSignedInUser} /> : <StaffManagementPage service={staffManagement} username={username}
        refreshVersion={refreshVersion} reportRefresh={reportRefresh} onRenameSelf={renameSignedInUser} />}
    </ProtectedRoute>}
    {route === doctorsPath && <ProtectedRoute path={doctorsPath}>
      {sprint?.analytics && directory.modes.staff !== 'mock' ? <FindDoctorPage analytics={sprint.analytics} registerHeader={registerHeader} />
        : <DoctorDirectory directory={directory} refreshVersion={refreshVersion} reportRefresh={reportRefresh} />}
    </ProtectedRoute>}
    {route === registrationPath && <ProtectedRoute path={registrationPath}>
      <PatientRegistrationPage service={registrationService} onDirtyChange={setRegistrationDirty} onRegistered={recordRegistration} />
    </ProtectedRoute>}
    {/* Profilden dönünce ölçütler korunur. İş akışından veya oturumdan çıkınca arama kaldırılır. */}
    {(route === patientSearchPath || profile) && <ProtectedRoute path={patientSearchPath}>
      <div hidden={route !== patientSearchPath}>
        <PatientSearchPage service={patientSearchService} refreshVersion={refreshVersion}
          reportRefresh={reportRefresh} onRefreshReady={reportSearch} active={route === patientSearchPath} recentPatients={recentPatients} />
      </div>
    </ProtectedRoute>}
    {profile && <ProtectedRoute path={route}>
      {profile.mode === 'edit'
        ? <PatientProfilePage key={route} mode="edit" patientId={profile.id} service={patientProfileService}
          onDirtyChange={setProfileDirty} onSaved={recordUpdate} sprint={sprint} registerHeader={registerHeader} />
        : <PatientProfilePage key={route} mode="view" patientId={profile.id} load={patientProfileService.load} sprint={sprint}
          registerHeader={registerHeader} onClinicalDraft={setProfileClinicalDraft} />}
    </ProtectedRoute>}
    {sprint && route === appointmentsPath && <ProtectedRoute path={route}>
      <AppointmentsPage service={sprint.appointments} examinations={sprint.examinations} demo={sprint.mode === 'demo'}
        access={{ view: can('viewAppointments'), book: can('bookAppointments'), cancel: can('cancelAppointments'),
          reschedule: can('rescheduleAppointments'), checkIn: can('checkInPatients'), findPatients: can('searchPatients') }}
        refreshVersion={refreshVersion} reportRefresh={reportRefresh} />
    </ProtectedRoute>}
    {sprint && route === physicianSchedulePath && <ProtectedRoute path={route}>
      <PhysicianSchedulePage services={sprint} onDirtyChange={setExaminationDirty}
        onNoteSavingChange={setNoteSaving} requestLeave={requestLeave} registerHeader={registerHeader}
        selectClinician={!isPhysicianRole(role)} />
    </ProtectedRoute>}
    {sprint && route === workingHoursPath && <ProtectedRoute path={route}>
      <WorkingHoursPage service={sprint.hours} demo={sprint.mode === 'demo'} onDirtyChange={setHoursDirty}
        analytics={sprint.analytics} shifts={sprint.shifts} registerHeader={registerHeader} />
    </ProtectedRoute>}
    {sprint && route === laboratoryPath && <ProtectedRoute path={route}>
      <LaboratoryPage service={sprint.laboratory} demo={sprint.mode === 'demo'} registerHeader={registerHeader} />
    </ProtectedRoute>}
    {sprint && route === bedCapacityPath && <ProtectedRoute path={route}>
      <BedCapacityPage analytics={sprint.analytics} canManage={can('manageWardInventory')} registerHeader={registerHeader} />
    </ProtectedRoute>}
    {sprint && route === wardOccupancyPath && <ProtectedRoute path={route}>
      <WardOccupancyPage service={sprint.wards} analytics={sprint.analytics} facility={sprint.facility} demo={sprint.mode === 'demo'} registerHeader={registerHeader} />
    </ProtectedRoute>}
    {sprint && route === admissionsPath && <ProtectedRoute path={route}>
      <AdmissionsPage service={sprint.admissions} facility={can('viewFloorMap') ? sprint.facility : undefined} demo={sprint.mode === 'demo'}
        canManage={can('manageAdmissions')} canViewBeds={can('viewWardDemo')}
        registerHeader={registerHeader} />
    </ProtectedRoute>}
    {sprint && route === wardManagementPath && <ProtectedRoute path={route}>
      <WardInventoryPage key={String(can('manageWardInventory'))} service={sprint.wardInventory} facility={sprint.facility} onMapDirty={setMapDirty}
        demo={sprint.mode === 'demo'} canManage={can('manageWardInventory')} canChangeStatus={can('manageWardStatus')}
        canListDepartments={can('viewDoctors')} registerHeader={registerHeader} />
    </ProtectedRoute>}
    {sprint && route === bedCleaningPath && <ProtectedRoute path={route}>
      <BedCleaningPage service={sprint.wardInventory} facility={sprint.facility} demo={sprint.mode === 'demo'} registerHeader={registerHeader} />
    </ProtectedRoute>}
    {sprint && route === physicianShiftsPath && <ProtectedRoute path={route}>
      <PhysicianShiftsPage service={sprint.shifts} demo={sprint.mode === 'demo'} registerHeader={registerHeader} />
    </ProtectedRoute>}
    {/* Panelin bölümlerini sunucu izinlere göre seçer; izinler değişince panel yeniden yüklenir. */}
    {role && route === homePath(role) && <WorkspacePage key={granted?.join()} role={role} granted={granted} analytics={sprint?.analytics} registerHeader={registerHeader} />}
  </AppLayout>
}

export default App
