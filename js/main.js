import { state, syncCurrentStoreRef, loadData, saveData, initCloudSync, scrollToPageTop, showToast } from './state/store.js';
import { getEmpDisplayInfo, formatPhoneInput } from './utils/helpers.js';
import { setGpsSimMode, updateGpsWidgetVisibility, handleGpsClockIn, handleGpsClockOut, handleSimulateEarlyClockOut, handleSimulate4hClockOut, updateLiveTimerTick } from './ui/gps.js';
import { toggleEmpPaidStatus, updateWorkerNote, renderDashboard } from './ui/dashboard.js';
import { changeCalendarMonth, goCalendarToday, setCalFilterEmp, selectCalendarDate, renderCalendar, resetCalendarInlineForm, onCifEmpChange, onCifTimeChange, updateCifPreview, handleCalendarInlineSubmit, editCalendarRecord, deleteCalendarRecord } from './ui/calendar.js';
import { renderEmployeesTab, openEmployeeModal, closeEmployeeModal, checkModalMinWage, handleContractUpload, removeTempContract, saveEmployeeForm, deleteCurrentEmployee, toggleEmployeeAccessBlock, openEmployeeContractViewer, openTempContractViewer, closeImageViewer } from './ui/employees.js';
import { renderPayrollTab, renderTaxTab, changeEmpTaxType, openPayslipModal, closePayslipModal } from './ui/payrollTax.js';
import { updateGuideSubTabUI, syncSimHours, syncSimCoreHours, setSimModel, renderHiringSimulator, setGuideCategory, onGuideSearchInput, toggleGuideItem, expandAllGuideItems, renderGuideWiki } from './ui/guide.js';
import { openOnboardingPage, closeOnboardingPage, startBossKakaoSignup, backToOnboardingStep1, submitOnboardingStoreCreate, openBossSubRequestModal, closeBossSubRequestModal, updateBossSubRequestPreview, submitBossSubRequest, cancelBossSubRequest, openPlanGuideModal, closePlanGuideModal, selectPlanFromGuide, enterDemoAsBoss, shouldShowOnboardingOnBoot, getSavedWorkerSession, hasWorkerDeviceLock, logoutUser, openMobileMoreDrawer, closeMobileMoreDrawer, openAuthGateModal, closeAuthGateModal, loginAsBoss, loginAsWorker, openBossSignupWizard, closeBossSignupWizard, submitBossSignupAndCreateStore, getInviteCodeFromUrl, findStoreByInviteCode, openInviteSignupModal, closeInviteSignupModal, updateInviteStoreCard, submitInviteSignup, openInviteShareModal, closeInviteShareModal, copyFormattedInviteMessage, openWorkerMyStoreModal, closeWorkerMyStoreModal, openStoreInfoModal, closeStoreInfoModal, onStoreBizTypeChange, useCurrentLocationForStore, saveStoreInfoForm, handleBizLicenseUpload, fillDemoBizLicenseOcr, approveAttendanceFull, rejectAttendanceExtra, openWorkerCorrectionModal, closeWorkerCorrectionModal, submitWorkerCorrection, quickForceCloseShift, openBossForceCloseModal, closeBossForceCloseModal, submitBossForceClose, openPartialApproveModal, closePartialApproveModal, applyQuickPartial, applyQuickPartialFull, updatePartialPreview, savePartialApproval, openResetConfirm, closeResetConfirm, executeResetData } from './ui/modals.js';
import { isAdminAuthenticated, returnToAdminFromInspect } from './ui/admin.js';

const BOSS_ONLY_TABS = ['payroll', 'tax', 'guide', 'more'];

/**
 * 현재 로그인한 알바생이 퇴사(접속 차단) 상태인지 확인
 */
function isCurrentWorkerBlocked() {
  if (state.uiState.authRole !== 'worker') return false;
  const authEmp = state.appData?.employees?.find(e => Number(e.id) === Number(state.uiState.authWorkerId));
  return Boolean(authEmp && authEmp.accessBlocked);
}

/**
 * 퇴사(차단) 처리된 알바생이면 매장 데이터 화면을 모두 숨기고 차단 안내 화면만 표시
 */
function applyBlockedWorkerGuard() {
  const blocked = isCurrentWorkerBlocked();
  const blockedSec = document.getElementById('worker-blocked-screen');
  if (blockedSec) {
    blockedSec.classList.toggle('hidden', !blocked);
    if (blocked && state.appData) {
      const nameEl = document.getElementById('blocked-store-name');
      const titleEl = document.getElementById('blocked-store-title');
      if (nameEl) nameEl.textContent = state.appData.storeGps.name;
      if (titleEl) titleEl.textContent = `[${state.appData.storeGps.name}] 매장 접속이 차단되었습니다`;
    }
  }
  if (blocked) {
    document.getElementById('worker-gps-widget')?.classList.add('hidden');
    document.getElementById('worker-selector-bar')?.classList.add('hidden');
    document.querySelectorAll('.tab-content').forEach(sec => sec.classList.add('hidden'));
  }
  return blocked;
}

/**
 * 역할(사장님 vs 알바생)에 따라 사장님 전용 메뉴(급여·세무·노무가이드·전체메뉴) 노출 제어
 */
function applyRoleMenuVisibility(isBossView) {
  document.querySelectorAll('.nav-btn-pc, .nav-btn-mobile').forEach(btn => {
    const isBossOnly = BOSS_ONLY_TABS.includes(btn.dataset.tab) || btn.classList.contains('boss-only-nav');
    if (isBossOnly) {
      btn.classList.toggle('hidden', !isBossView);
      btn.style.display = isBossView ? '' : 'none';
    }
  });
}

export function renderAll() {
  if (!state.appData) return;

  ['header-store-select', 'mobile-dash-store-select'].forEach(selId => {
    const sel = document.getElementById(selId);
    if (sel) {
      sel.innerHTML = state.rootData.stores.map(s => `<option value="${s.id}">${s.storeGps.name}</option>`).join('');
      sel.value = state.appData.id;
    }
  });

  const sbName = document.getElementById('sidebar-store-name');
  const sbCode = document.getElementById('sidebar-store-code');
  if (sbName) sbName.textContent = state.appData.storeGps.name;
  if (sbCode) sbCode.textContent = `초대코드: ${state.appData.inviteCode} · 반경 ${state.appData.storeGps.radius}m`;

  const mSub = document.getElementById('mobile-header-sub');
  if (mSub) {
    const authEmp = state.appData.employees.find(e => e.id === state.uiState.authWorkerId);
    mSub.textContent = state.uiState.authRole === 'boss'
      ? `${state.appData.storeGps.name}`
      : `${state.appData.storeGps.name} · ${authEmp ? authEmp.name : ''}`;
  }

  const isOver5 = state.appData.workplaceSize === 'over5';
  ['', '-m'].forEach(suffix => {
    const uBtn = document.getElementById(`btn-size-under5${suffix}`);
    const oBtn = document.getElementById(`btn-size-over5${suffix}`);
    if (uBtn) uBtn.className = !isOver5 ? 'px-2.5 py-1 rounded-lg text-xs font-extrabold bg-slate-900 text-white shadow-sm' : 'px-2.5 py-1 rounded-lg text-xs font-extrabold text-slate-600';
    if (oBtn) oBtn.className = isOver5 ? 'px-2.5 py-1 rounded-lg text-xs font-extrabold bg-slate-900 text-white shadow-sm' : 'px-2.5 py-1 rounded-lg text-xs font-extrabold text-slate-600';
  });

  const wSel = document.getElementById('worker-mode-select');
  if (wSel) {
    wSel.innerHTML = state.appData.employees.map(e => `<option value="${e.id}">${getEmpDisplayInfo(e, state.appData.employees).uniqueName} (${e.role})</option>`).join('');
    if (!state.appData.employees.some(e => e.id === state.uiState.selectedWorkerId) && state.appData.employees.length > 0) {
      state.uiState.selectedWorkerId = state.appData.employees[0].id;
    }
    wSel.value = state.uiState.selectedWorkerId;
  }

  const pendingList = state.appData.attendances.filter(a => a.approvalStatus === 'pending' && !a.absent);
  const isBoss = state.uiState.authRole === 'boss' && state.uiState.mode === 'boss';
  document.getElementById('boss-pending-banner').classList.toggle('hidden', !isBoss || pendingList.length === 0);
  document.getElementById('boss-pending-count-text').textContent = `${pendingList.length}건`;

  document.querySelectorAll('.pending-badge-pc, .pending-badge-m').forEach(badge => {
    badge.textContent = pendingList.length;
    badge.classList.toggle('hidden', !isBoss || pendingList.length === 0);
  });

  updateGpsWidgetVisibility();
  renderDashboard(pendingList);
  renderCalendar();
  renderEmployeesTab();
  renderPayrollTab();
  renderTaxTab();
  renderHiringSimulator();
  renderGuideWiki();
  applyBlockedWorkerGuard();
}

export function switchActiveStore(storeId) {
  if (state.uiState.authRole === 'worker') return;
  state.rootData.activeStoreId = storeId;
  syncCurrentStoreRef();
  state.uiState.calFilterEmpId = 'all';
  if (state.appData.employees.length > 0) state.uiState.selectedWorkerId = state.appData.employees[0].id;
  saveData();
  resetCalendarInlineForm();
  renderAll();
  scrollToPageTop();
  showToast(`🏪 [${state.appData.storeGps.name}] 매장으로 전환되었습니다.`, 'success');
}

export function setWorkplaceSize(size) {
  state.appData.workplaceSize = size;
  saveData();
  renderAll();
  showToast(size === 'over5' ? '5인 이상 사업장(연장·야간 1.5배 가산)으로 변경되었습니다.' : '5인 미만 사업장으로 변경되었습니다.');
}

export function switchMode(mode) {
  if (state.uiState.authRole === 'worker' && mode === 'boss') {
    showToast('알바생 계정에서는 사장님 모드에 접근할 수 없습니다.', 'warning');
    return;
  }

  syncCurrentStoreRef();
  state.uiState.mode = mode;
  const isBossAccount = state.uiState.authRole === 'boss';
  const isBossView = isBossAccount && mode === 'boss';

  const authEmp = state.appData?.employees.find(e => e.id === state.uiState.authWorkerId);
  document.getElementById('header-role-icon').textContent = isBossAccount ? '👔' : '🙋‍♂️';
  document.getElementById('header-user-badge').textContent = isBossAccount ? '사장님 계정' : `${authEmp ? authEmp.name : '알바생'}님`;

  // 알바생 로그인 시 계정전환(사장님 계정 접근) 버튼 완전 숨김
  const authGateBtn = document.getElementById('btn-header-auth-gate');
  if (authGateBtn) {
    authGateBtn.classList.toggle('hidden', !isBossAccount);
    authGateBtn.style.display = isBossAccount ? '' : 'none';
  }

  const wpSizeEl = document.getElementById('header-workplace-size');
  if (wpSizeEl) {
    wpSizeEl.classList.toggle('lg:flex', isBossView);
    wpSizeEl.classList.add('hidden');
  }

  const resetBtn = document.getElementById('btn-header-reset');
  if (resetBtn) {
    resetBtn.classList.toggle('sm:flex', isBossView);
    resetBtn.classList.add('hidden');
  }

  const bSwitcher = document.getElementById('boss-store-switcher');
  const wStoreBadge = document.getElementById('worker-store-badge');
  if (bSwitcher) { bSwitcher.classList.toggle('sm:flex', isBossView); bSwitcher.classList.add('hidden'); }
  if (wStoreBadge) { wStoreBadge.classList.toggle('sm:flex', !isBossView); wStoreBadge.classList.add('hidden'); }
  if (!isBossView && state.appData) {
    const targetEmp = state.appData.employees.find(e => e.id === state.uiState.selectedWorkerId) || authEmp;
    document.getElementById('worker-store-name-text').textContent = state.appData.storeGps.name;
    if (targetEmp) state.uiState.selectedWorkerId = targetEmp.id;
  }

  const switcher = document.getElementById('boss-mode-switcher');
  if (isBossAccount) {
    switcher.classList.remove('hidden');
    document.getElementById('btn-mode-boss').className = isBossView
      ? 'px-2 sm:px-3 py-1 rounded-lg text-[11px] sm:text-xs font-extrabold transition-all bg-white text-brand-800 shadow-sm'
      : 'px-2 sm:px-3 py-1 rounded-lg text-[11px] sm:text-xs font-extrabold transition-all text-slate-700';
    document.getElementById('btn-mode-worker').className = !isBossView
      ? 'px-2 sm:px-3 py-1 rounded-lg text-[11px] sm:text-xs font-extrabold transition-all bg-white text-brand-800 shadow-sm'
      : 'px-2 sm:px-3 py-1 rounded-lg text-[11px] sm:text-xs font-extrabold transition-all text-slate-700';
  } else {
    switcher.classList.add('hidden');
  }

  document.getElementById('worker-selector-bar').classList.toggle('hidden', isBossView);
  document.getElementById('worker-bar-prefix').textContent = isBossAccount ? '알바뷰 미리보기:' : '접속 직원:';
  document.getElementById('worker-mode-select').classList.toggle('hidden', !isBossAccount);
  const fixedNameEl = document.getElementById('worker-fixed-name-label');
  if (!isBossAccount && authEmp) {
    fixedNameEl.textContent = `${authEmp.name} (${authEmp.role})`;
    fixedNameEl.classList.remove('hidden');
    state.uiState.selectedWorkerId = authEmp.id;
  } else {
    fixedNameEl.classList.add('hidden');
  }

  document.getElementById('sidebar-store-card').classList.toggle('hidden', !isBossView);
  document.getElementById('sidebar-title').textContent = isBossView ? '사장님 관리 메뉴' : '알바생 전용 메뉴';
  document.getElementById('nav-dash-label').textContent = isBossView ? '대시보드' : '내 근태 홈';
  document.getElementById('nav-cal-label').textContent = isBossView ? '근무 캘린더' : '내 근무 캘린더';
  document.getElementById('nav-emp-label').textContent = isBossView ? '직원 & 계약서' : '내 정보·계약서';
  document.getElementById('nav-dash-label-m').textContent = isBossView ? '홈' : '내 홈';
  document.getElementById('nav-cal-label-m').textContent = isBossView ? '캘린더' : '내 달력';
  document.getElementById('nav-emp-label-m').textContent = isBossView ? '직원·계약' : '내 계약';

  applyRoleMenuVisibility(isBossView);

  if (!isBossView) {
    document.getElementById('mobile-more-drawer')?.classList.add('hidden');
  }

  if (!isBossView && ['payroll', 'tax', 'guide'].includes(state.uiState.activeTab)) {
    state.uiState.activeTab = 'dashboard';
  }

  resetCalendarInlineForm();
  renderAll();
  if (!applyBlockedWorkerGuard()) {
    document.querySelectorAll('.tab-content').forEach(sec => {
      sec.classList.toggle('hidden', sec.id !== `tab-${state.uiState.activeTab}`);
    });
  }
  scrollToPageTop();
}

export function onWorkerModeSelectChange(val) {
  state.uiState.selectedWorkerId = Number(val);
  resetCalendarInlineForm();
  renderAll();
}

export function switchTab(tabName) {
  if (applyBlockedWorkerGuard()) {
    showToast('🚫 퇴사 처리된 매장의 메뉴에는 접근할 수 없습니다.', 'warning');
    return;
  }
  const isBossView = state.uiState.authRole === 'boss' && state.uiState.mode === 'boss';
  if (!isBossView && ['payroll', 'tax', 'guide'].includes(tabName)) {
    tabName = 'dashboard';
  }
  state.uiState.activeTab = tabName;
  document.querySelectorAll('.tab-content').forEach(sec => {
    sec.classList.toggle('hidden', sec.id !== `tab-${tabName}`);
  });

  document.querySelectorAll('.nav-btn-pc').forEach(btn => {
    const active = btn.dataset.tab === tabName;
    const bossCls = BOSS_ONLY_TABS.includes(btn.dataset.tab) ? ' boss-only-nav' : '';
    btn.className = active
      ? `nav-btn-pc${bossCls} flex items-center justify-between px-4 py-3 rounded-xl text-sm font-extrabold transition-all bg-brand-50 text-brand-800 border border-brand-200`
      : `nav-btn-pc${bossCls} flex items-center justify-between px-4 py-3 rounded-xl text-sm font-extrabold transition-all text-slate-700 hover:bg-slate-100 border border-transparent`;
  });

  document.querySelectorAll('.nav-btn-mobile').forEach(btn => {
    const isMoreHighlight = btn.dataset.tab === 'more' && ['payroll', 'tax', 'guide'].includes(tabName);
    const active = btn.dataset.tab === tabName || isMoreHighlight;
    const bossCls = BOSS_ONLY_TABS.includes(btn.dataset.tab) ? ' boss-only-nav' : '';
    btn.className = active
      ? `nav-btn-mobile${bossCls} relative flex-1 flex flex-col items-center justify-center py-1 rounded-xl text-brand-700 font-extrabold`
      : `nav-btn-mobile${bossCls} relative flex-1 flex flex-col items-center justify-center py-1 rounded-xl text-slate-500 font-bold`;
  });

  applyRoleMenuVisibility(isBossView);
  updateGpsWidgetVisibility();
  if (tabName === 'calendar') {
    resetCalendarInlineForm();
    renderCalendar();
  }
  if (tabName === 'guide') updateGuideSubTabUI();
  scrollToPageTop();
}

export function scrollToApprovalSection() {
  if (state.uiState.activeTab !== 'dashboard') switchTab('dashboard');
  setTimeout(() => document.getElementById('boss-approval-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
}

export function openGuideSubTab(sub) {
  state.uiState.guideSubTab = sub;
  if (state.uiState.activeTab !== 'guide') { switchTab('guide'); return; }
  updateGuideSubTabUI();
}

Object.assign(window, {
  formatPhoneInput,
  openOnboardingPage,
  closeOnboardingPage,
  startBossKakaoSignup: () => startBossKakaoSignup(switchMode),
  backToOnboardingStep1,
  submitOnboardingStoreCreate: (e) => submitOnboardingStoreCreate(e, switchMode),
  openBossSubRequestModal,
  closeBossSubRequestModal,
  updateBossSubRequestPreview,
  submitBossSubRequest: (e) => submitBossSubRequest(e, renderAll),
  cancelBossSubRequest: () => cancelBossSubRequest(renderAll),
  openPlanGuideModal,
  closePlanGuideModal,
  selectPlanFromGuide,
  enterDemoAsBoss: () => enterDemoAsBoss(switchMode),
  logoutUser,
  switchActiveStore,
  setWorkplaceSize,
  switchMode,
  onWorkerModeSelectChange,
  switchTab,
  scrollToApprovalSection,
  openMobileMoreDrawer,
  closeMobileMoreDrawer,
  openAuthGateModal,
  closeAuthGateModal,
  loginAsBoss: () => loginAsBoss(switchMode),
  loginAsWorker: (storeId, empId) => loginAsWorker(storeId, empId, switchMode),
  openBossSignupWizard,
  closeBossSignupWizard,
  submitBossSignupAndCreateStore: (e) => submitBossSignupAndCreateStore(e, switchMode),
  openInviteSignupModal,
  closeInviteSignupModal,
  updateInviteStoreCard,
  submitInviteSignup: (e) => submitInviteSignup(e, switchMode),
  openInviteShareModal,
  closeInviteShareModal,
  copyFormattedInviteMessage,
  openWorkerMyStoreModal,
  closeWorkerMyStoreModal,
  openStoreInfoModal,
  closeStoreInfoModal,
  onStoreBizTypeChange,
  useCurrentLocationForStore,
  saveStoreInfoForm: (e) => saveStoreInfoForm(e, renderAll),
  handleBizLicenseUpload,
  fillDemoBizLicenseOcr,
  approveAttendanceFull: (attId) => approveAttendanceFull(attId, renderAll),
  rejectAttendanceExtra: (attId) => rejectAttendanceExtra(attId, renderAll),
  openWorkerCorrectionModal,
  closeWorkerCorrectionModal,
  submitWorkerCorrection: (e) => submitWorkerCorrection(e, renderAll),
  quickForceCloseShift: (empId) => quickForceCloseShift(empId, renderAll),
  openBossForceCloseModal,
  closeBossForceCloseModal,
  submitBossForceClose: (e) => submitBossForceClose(e, renderAll),
  openPartialApproveModal,
  closePartialApproveModal,
  applyQuickPartial,
  applyQuickPartialFull,
  updatePartialPreview,
  savePartialApproval: (e) => savePartialApproval(e, renderAll),
  updateWorkerNote: (attId, note) => updateWorkerNote(attId, note, renderAll),
  toggleEmpPaidStatus: (empId) => toggleEmpPaidStatus(empId, renderAll),
  setGpsSimMode,
  handleGpsClockIn: () => handleGpsClockIn(renderAll),
  handleGpsClockOut: () => handleGpsClockOut(renderAll),
  handleSimulateEarlyClockOut: () => handleSimulateEarlyClockOut(renderAll),
  handleSimulate4hClockOut: () => handleSimulate4hClockOut(renderAll),
  changeCalendarMonth,
  goCalendarToday,
  setCalFilterEmp,
  selectCalendarDate,
  resetCalendarInlineForm,
  onCifEmpChange,
  onCifTimeChange,
  updateCifPreview,
  handleCalendarInlineSubmit: (e) => handleCalendarInlineSubmit(e, renderAll),
  editCalendarRecord,
  deleteCalendarRecord: (attId) => deleteCalendarRecord(attId, renderAll),
  openEmployeeModal,
  closeEmployeeModal,
  checkModalMinWage,
  handleContractUpload,
  removeTempContract,
  saveEmployeeForm: (e) => saveEmployeeForm(e, renderAll),
  deleteCurrentEmployee: () => deleteCurrentEmployee(renderAll),
  toggleEmployeeAccessBlock: (empId) => toggleEmployeeAccessBlock(empId, renderAll),
  openEmployeeContractViewer,
  openTempContractViewer,
  closeImageViewer,
  changeEmpTaxType: (empId, newType) => changeEmpTaxType(empId, newType, renderAll),
  openPayslipModal,
  closePayslipModal,
  openGuideSubTab,
  syncSimHours,
  syncSimCoreHours,
  setSimModel,
  renderHiringSimulator,
  setGuideCategory,
  onGuideSearchInput,
  toggleGuideItem,
  expandAllGuideItems,
  openResetConfirm,
  closeResetConfirm,
  executeResetData: () => executeResetData(switchMode),
  returnToAdminFromInspect
});

function applyAdminInspectFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const inspectStoreId = params.get('inspectStore');
  const inspectTab = params.get('tab') || 'dashboard';
  if (!inspectStoreId || !isAdminAuthenticated()) return false;

  const targetStore = state.rootData?.stores?.find(s => s.id === inspectStoreId);
  if (!targetStore) return false;

  state.rootData.activeStoreId = targetStore.id;
  state.uiState.authRole = 'boss';
  syncCurrentStoreRef();
  switchMode('boss');
  switchTab(inspectTab);

  const banner = document.getElementById('admin-inspect-banner');
  const nameEl = document.getElementById('admin-inspect-store-name');
  if (nameEl) nameEl.textContent = targetStore.storeGps?.name || targetStore.id;
  if (banner) banner.classList.remove('hidden');
  return true;
}

function applyInviteLinkEntryFromUrl() {
  const inviteCode = getInviteCodeFromUrl();
  if (!inviteCode) return false;

  state.uiState.authRole = 'guest';
  openInviteSignupModal(inviteCode);
  return true;
}

function restoreSavedWorkerSessionIfAny() {
  const saved = getSavedWorkerSession();
  if (!saved) return false;
  const targetStore = state.rootData?.stores?.find(s => s.id === saved.storeId);
  const targetEmp = targetStore?.employees?.find(e => Number(e.id) === Number(saved.empId));
  if (!targetStore || !targetEmp) return false;

  state.uiState.authRole = 'worker';
  state.uiState.authStoreId = targetStore.id;
  state.uiState.authWorkerId = targetEmp.id;
  state.uiState.selectedWorkerId = targetEmp.id;
  syncCurrentStoreRef();
  switchMode('worker');
  return true;
}

function initApp() {
  try {
    loadData();
    const enteredInspect = applyAdminInspectFromUrl();
    const enteredInvite = !enteredInspect && applyInviteLinkEntryFromUrl();
    const restoredWorker = !enteredInspect && !enteredInvite && restoreSavedWorkerSessionIfAny();

    if (!enteredInspect && !enteredInvite && !restoredWorker) {
      if (hasWorkerDeviceLock()) {
        // 알바생 전용 기기에서 로그아웃 상태라면 사장님 모드로 진입하지 않고 알바생 전용 시작화면만 표시
        state.uiState.authRole = 'guest';
        openOnboardingPage();
      } else {
        switchMode('boss');
        if (shouldShowOnboardingOnBoot()) {
          openOnboardingPage();
        }
      }
    }
    if (state.liveTimerInterval) clearInterval(state.liveTimerInterval);
    state.liveTimerInterval = setInterval(updateLiveTimerTick, 1000);

    // Supabase 클라우드 DB 비동기 초기 동기화 및 Realtime 구독
    initCloudSync(() => {
      if (applyAdminInspectFromUrl()) return;
      const inviteCode = getInviteCodeFromUrl();
      if (inviteCode) {
        const matched = findStoreByInviteCode(inviteCode);
        if (matched && state.uiState.authRole === 'guest') {
          openInviteSignupModal(inviteCode);
        }
        return;
      }
      if (state.uiState.authRole === 'guest' && hasWorkerDeviceLock()) {
        if (!restoreSavedWorkerSessionIfAny()) {
          openOnboardingPage();
        }
        return;
      }
      renderAll();
    });
  } catch (err) {
    console.error('Initialization error:', err);
  }
}

if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', initApp);
} else {
  initApp();
}