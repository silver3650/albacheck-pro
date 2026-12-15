import { state, syncCurrentStoreRef, loadData, saveData, initCloudSync, scrollToPageTop, showToast } from './state/store.js';
import { getEmpDisplayInfo, formatPhoneInput } from './utils/helpers.js';
import {
  setGpsSimMode,
  updateGpsWidgetVisibility,
  handleGpsClockIn,
  handleGpsClockOut,
  handleSimulateEarlyClockOut,
  handleSimulate4hClockOut,
  updateLiveTimerTick
} from './ui/gps.js';
import { toggleEmpPaidStatus, updateWorkerNote, renderDashboard } from './ui/dashboard.js';
import {
  changeCalendarMonth,
  goCalendarToday,
  setCalFilterEmp,
  selectCalendarDate,
  renderCalendar,
  resetCalendarInlineForm,
  onCifEmpChange,
  onCifTimeChange,
  updateCifPreview,
  handleCalendarInlineSubmit,
  editCalendarRecord,
  deleteCalendarRecord
} from './ui/calendar.js';
import {
  renderEmployeesTab,
  openEmployeeModal,
  closeEmployeeModal,
  checkModalMinWage,
  handleContractUpload,
  removeTempContract,
  saveEmployeeForm,
  deleteCurrentEmployee,
  toggleEmployeeAccessBlock,
  openEmployeeContractViewer,
  openTempContractViewer,
  openImageViewer,
  closeImageViewer
} from './ui/employees.js';
import {
  renderPayrollTab,
  renderTaxTab,
  changeEmpTaxType,
  openPayslipModal,
  closePayslipModal,
  changeTaxReportMonth,
  formatTaxAmountInput,
  saveTaxMonthlySales,
  handleTaxReceiptUpload,
  removeTaxReceipt,
  openTaxReceiptViewer,
  exportTaxReportExcel,
  shareTaxReportToKakao,
  copyTaxSummaryText
} from './ui/payrollTax.js';
import {
  updateGuideSubTabUI,
  syncSimHours,
  syncSimCoreHours,
  setSimModel,
  renderHiringSimulator,
  setGuideCategory,
  onGuideSearchInput,
  toggleGuideItem,
  expandAllGuideItems,
  renderGuideWiki
} from './ui/guide.js';
import { isAdminAuthenticated, returnToAdminFromInspect } from './ui/admin.js';
import {
  applyPlatformFooterInfo,
  startKakaoOAuthLogin,
  switchKakaoAccount,
  resolveKakaoAuthSession,
  subscribeKakaoAuthChanges,
  handlePostKakaoOAuthReturn,
  getCurrentKakaoUser,
  openOnboardingPage,
  closeOnboardingPage,
  openBossLoginPanel,
  closeBossLoginPanel,
  backToBossKakaoAuth,
  submitBossKakaoAuth,
  startNewStoreFromBossLogin,
  loginAsBossStore,
  submitBossPhoneLogin,
  startBossKakaoSignup,
  backToOnboardingStep1,
  submitOnboardingStoreCreate,
  openBossSubRequestModal,
  closeBossSubRequestModal,
  updateBossSubRequestPreview,
  submitBossSubRequest,
  cancelBossSubRequest,
  openPlanGuideModal,
  closePlanGuideModal,
  selectPlanFromGuide,
  enterDemoAsBoss,
  getSavedWorkerSession,
  getSavedBossSession,
  getBossOwnedStores,
  getWorkerEmployedStores,
  logoutUser,
  openMobileMoreDrawer,
  closeMobileMoreDrawer,
  openAuthGateModal,
  closeAuthGateModal,
  loginAsBoss,
  loginAsWorker,
  switchWorkerEmployedStore,
  openBossSignupWizard,
  closeBossSignupWizard,
  submitBossSignupAndCreateStore,
  getInviteCodeFromUrl,
  findStoreByInviteCode,
  openInviteSignupModal,
  closeInviteSignupModal,
  backToWorkerKakaoAuth,
  submitWorkerKakaoAuth,
  lookupInviteCodeForWorker,
  updateInviteStoreCard,
  submitInviteSignup,
  openInviteShareModal,
  closeInviteShareModal,
  copyFormattedInviteMessage,
  openWorkerMyStoreModal,
  closeWorkerMyStoreModal,
  openStoreInfoModal,
  closeStoreInfoModal,
  onStoreBizTypeChange,
  useCurrentLocationForStore,
  saveStoreInfoForm,
  handleBizLicenseUpload,
  fillDemoBizLicenseOcr,
  approveAttendanceFull,
  rejectAttendanceExtra,
  openWorkerCorrectionModal,
  closeWorkerCorrectionModal,
  submitWorkerCorrection,
  quickForceCloseShift,
  openBossForceCloseModal,
  closeBossForceCloseModal,
  submitBossForceClose,
  openPartialApproveModal,
  closePartialApproveModal,
  applyQuickPartial,
  applyQuickPartialFull,
  updatePartialPreview,
  savePartialApproval,
  openResetConfirm,
  closeResetConfirm,
  executeResetData
} from './ui/modals.js';

// =========================================================================
// 매장 전환 · 사업장 규모 · 모드/탭 전환 컨트롤러
// =========================================================================

function switchActiveStore(storeId) {
  if (state.uiState.authRole === 'worker') return;
  if (!state.uiState.isAdminInspect && state.uiState.bossProfile) {
    const owned = getBossOwnedStores();
    if (owned.length > 0 && !owned.some(s => s.id === storeId)) {
      showToast('운영 중인 매장이 아니어서 전환할 수 없습니다.', 'warning');
      return;
    }
  }
  state.rootData.activeStoreId = storeId;
  syncCurrentStoreRef();
  state.uiState.calFilterEmpId = 'all';
  if (state.appData?.employees?.length > 0) {
    state.uiState.selectedWorkerId = state.appData.employees[0].id;
  }
  saveData();
  resetCalendarInlineForm();
  renderAll();
  scrollToPageTop();
  showToast(`🏪 [${state.appData.storeGps.name}] 매장으로 전환되었습니다.`, 'success');
}

function setWorkplaceSize(size) {
  if (!state.appData) return;
  state.appData.workplaceSize = size;
  saveData();
  renderAll();
  showToast(
    size === 'over5'
      ? '5인 이상 사업장(연장·야간 1.5배 가산)으로 변경되었습니다.'
      : '5인 미만 사업장으로 변경되었습니다.'
  );
}

function switchMode(mode) {
  if (state.uiState.authRole === 'worker' && mode === 'boss') {
    showToast('알바생 계정에서는 사장님 모드에 접근할 수 없습니다.', 'warning');
    return;
  }

  syncCurrentStoreRef();
  state.uiState.mode = mode;
  const isBossAccount = state.uiState.authRole === 'boss';
  const isBossView = isBossAccount && mode === 'boss';

  const authEmp = state.appData?.employees?.find(e => Number(e.id) === Number(state.uiState.authWorkerId));
  const roleIconEl = document.getElementById('header-role-icon');
  const userBadgeEl = document.getElementById('header-user-badge');
  if (roleIconEl) roleIconEl.textContent = isBossAccount ? '👔' : '🙋‍♂️';
  if (userBadgeEl) userBadgeEl.textContent = isBossAccount ? '사장님 계정' : `${authEmp ? authEmp.name : '알바생'}님`;

  const authGateBtn = document.getElementById('btn-header-auth-gate');
  if (authGateBtn) {
    authGateBtn.classList.toggle('hidden', !isBossAccount);
    authGateBtn.style.display = isBossAccount ? '' : 'none';
  }

  document.body.classList.toggle('boss-view', isBossView);
  document.body.classList.toggle('worker-view', !isBossView);

  const resetBtn = document.getElementById('btn-header-reset');
  if (resetBtn) {
    resetBtn.classList.toggle('sm:flex', isBossAccount);
    resetBtn.classList.add('hidden');
  }

  const bSwitcher = document.getElementById('boss-store-switcher');
  const wStoreBadge = document.getElementById('worker-store-badge');
  if (bSwitcher) {
    bSwitcher.classList.toggle('sm:flex', isBossAccount);
    bSwitcher.classList.add('hidden');
  }
  if (wStoreBadge) {
    wStoreBadge.classList.toggle('sm:flex', !isBossAccount);
    wStoreBadge.classList.add('hidden');
  }
  if (!isBossAccount && state.appData) {
    const wNameEl = document.getElementById('worker-store-name-text');
    if (wNameEl) wNameEl.textContent = state.appData.storeGps.name;
  }

  const switcher = document.getElementById('boss-mode-switcher');
  if (switcher) {
    if (isBossAccount) {
      switcher.classList.remove('hidden');
      const btnBoss = document.getElementById('btn-mode-boss');
      const btnWorker = document.getElementById('btn-mode-worker');
      if (btnBoss) {
        btnBoss.className = isBossView
          ? 'px-1.5 sm:px-3 py-1 rounded-lg text-[10px] sm:text-xs font-extrabold whitespace-nowrap transition-all bg-white text-brand-800 shadow-sm'
          : 'px-1.5 sm:px-3 py-1 rounded-lg text-[10px] sm:text-xs font-extrabold whitespace-nowrap transition-all text-slate-700';
      }
      if (btnWorker) {
        btnWorker.className = !isBossView
          ? 'px-1.5 sm:px-3 py-1 rounded-lg text-[10px] sm:text-xs font-extrabold whitespace-nowrap transition-all bg-white text-brand-800 shadow-sm'
          : 'px-1.5 sm:px-3 py-1 rounded-lg text-[10px] sm:text-xs font-extrabold whitespace-nowrap transition-all text-slate-700';
      }
    } else {
      switcher.classList.add('hidden');
    }
  }

  document.getElementById('worker-selector-bar')?.classList.toggle('hidden', isBossView);
  const wPrefix = document.getElementById('worker-bar-prefix');
  if (wPrefix) wPrefix.textContent = isBossAccount ? '알바뷰 미리보기:' : '접속 직원:';
  document.getElementById('worker-mode-select')?.classList.toggle('hidden', !isBossAccount);

  const fixedNameEl = document.getElementById('worker-fixed-name-label');
  if (fixedNameEl) {
    if (!isBossAccount && authEmp) {
      fixedNameEl.textContent = `${authEmp.name} (${authEmp.role})`;
      fixedNameEl.classList.remove('hidden');
      state.uiState.selectedWorkerId = authEmp.id;
    } else {
      fixedNameEl.classList.add('hidden');
    }
  }

  document.getElementById('sidebar-store-card')?.classList.toggle('hidden', !isBossView);
  const setTxt = (id, txt) => {
    const el = document.getElementById(id);
    if (el) el.textContent = txt;
  };
  setTxt('sidebar-title', isBossView ? '사장님 관리 메뉴' : '알바생 전용 메뉴');
  setTxt('nav-dash-label', isBossView ? '대시보드' : '내 근태 홈');
  setTxt('nav-cal-label', isBossView ? '근무 캘린더' : '내 근무 캘린더');
  setTxt('nav-emp-label', isBossView ? '직원 & 계약서' : '내 정보·계약서');
  setTxt('nav-dash-label-m', isBossView ? '홈' : '내 홈');
  setTxt('nav-cal-label-m', isBossView ? '캘린더' : '내 달력');
  setTxt('nav-emp-label-m', isBossView ? '직원·계약' : '내 계약');

  if (!isBossView) closeMobileMoreDrawer();

  syncBossOnlyNavVisibility(isBossView);

  if (!isBossView && BOSS_ONLY_TABS.has(state.uiState.activeTab)) {
    switchTab('dashboard');
  } else {
    resetCalendarInlineForm();
    renderAll();
    scrollToPageTop();
  }
}

const BOSS_ONLY_TABS = new Set(['payroll', 'tax', 'guide', 'more']);

function syncBossOnlyNavVisibility(isBossView) {
  document
    .querySelectorAll('.boss-only-nav, .nav-btn-pc[data-tab="payroll"], .nav-btn-pc[data-tab="tax"], .nav-btn-pc[data-tab="guide"], .nav-btn-mobile[data-tab="more"]')
    .forEach(el => {
      el.classList.add('boss-only-nav');
      el.classList.toggle('hidden', !isBossView);
      el.style.display = isBossView ? '' : 'none';
    });
}

function onWorkerModeSelectChange(val) {
  state.uiState.selectedWorkerId = Number(val);
  resetCalendarInlineForm();
  renderAll();
}

function switchTab(tabName) {
  if (isCurrentWorkerBlocked()) {
    renderBlockedWorkerScreen();
    return;
  }

  const isBossView = state.uiState.authRole === 'boss' && state.uiState.mode === 'boss';

  if (!isBossView && BOSS_ONLY_TABS.has(tabName)) {
    tabName = 'dashboard';
  }
  state.uiState.activeTab = tabName;

  document.querySelectorAll('.tab-content').forEach(sec => {
    sec.classList.toggle('hidden', sec.id !== `tab-${tabName}`);
  });

  document.querySelectorAll('.nav-btn-pc').forEach(btn => {
    const isBossOnly = BOSS_ONLY_TABS.has(btn.dataset.tab) || btn.classList.contains('boss-only-nav');
    const active = btn.dataset.tab === tabName;
    btn.className = active
      ? 'nav-btn-pc flex items-center justify-between px-4 py-3 rounded-xl text-sm font-extrabold transition-all bg-brand-50 text-brand-800 border border-brand-200'
      : 'nav-btn-pc flex items-center justify-between px-4 py-3 rounded-xl text-sm font-extrabold transition-all text-slate-700 hover:bg-slate-100 border border-transparent';
    if (isBossOnly) {
      btn.classList.add('boss-only-nav');
      btn.classList.toggle('hidden', !isBossView);
      btn.style.display = isBossView ? '' : 'none';
    }
  });

  document.querySelectorAll('.nav-btn-mobile').forEach(btn => {
    const isBossOnly = BOSS_ONLY_TABS.has(btn.dataset.tab) || btn.classList.contains('boss-only-nav');
    const isMoreHighlight = btn.dataset.tab === 'more' && ['payroll', 'tax', 'guide'].includes(tabName);
    const active = btn.dataset.tab === tabName || isMoreHighlight;
    btn.className = active
      ? 'nav-btn-mobile relative flex-1 flex flex-col items-center justify-center py-1 rounded-xl text-brand-700 font-extrabold'
      : 'nav-btn-mobile relative flex-1 flex flex-col items-center justify-center py-1 rounded-xl text-slate-500 font-bold';
    if (isBossOnly) {
      btn.classList.add('boss-only-nav');
      btn.classList.toggle('hidden', !isBossView);
      btn.style.display = isBossView ? '' : 'none';
    }
  });

  updateGpsWidgetVisibility();
  if (tabName === 'guide') updateGuideSubTabUI();
  scrollToPageTop();
}

function openGuideSubTab(sub) {
  const isBossView = state.uiState.authRole === 'boss' && state.uiState.mode === 'boss';
  if (!isBossView) return;
  state.uiState.guideSubTab = sub;
  if (state.uiState.activeTab !== 'guide') {
    switchTab('guide');
    return;
  }
  updateGuideSubTabUI();
}

function scrollToApprovalSection() {
  if (state.uiState.activeTab !== 'dashboard') switchTab('dashboard');
  setTimeout(() => {
    document.getElementById('boss-approval-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, 60);
}

// =========================================================================
// 퇴사(매장 접속 차단) 알바생 화면 제어
// =========================================================================

function isCurrentWorkerBlocked() {
  if (state.uiState.authRole !== 'worker' || !state.appData) return false;
  const emp = state.appData.employees.find(e => Number(e.id) === Number(state.uiState.authWorkerId));
  return Boolean(emp && emp.accessBlocked);
}

function renderBlockedWorkerScreen() {
  const blockedEl = document.getElementById('worker-blocked-screen');
  if (!blockedEl) return;

  const isBlocked = isCurrentWorkerBlocked();
  blockedEl.classList.toggle('hidden', !isBlocked);

  if (isBlocked) {
    document.getElementById('worker-gps-widget')?.classList.add('hidden');
    document.querySelectorAll('.tab-content').forEach(sec => sec.classList.add('hidden'));
    const storeName = state.appData?.storeGps?.name || '해당 매장';
    const bName = document.getElementById('blocked-store-name');
    const bTitle = document.getElementById('blocked-store-title');
    if (bName) bName.textContent = `🏪 ${storeName}`;
    if (bTitle) bTitle.textContent = `${storeName} 근무가 종료되었습니다`;
  } else {
    document.querySelectorAll('.tab-content').forEach(sec => {
      sec.classList.toggle('hidden', sec.id !== `tab-${state.uiState.activeTab}`);
    });
  }
}

// =========================================================================
// 마스터 렌더링 함수
// =========================================================================

function renderAll() {
  if (!state.appData) return;

  let bossVisibleStores = state.appData ? [state.appData] : [];
  if (state.uiState.isAdminInspect) {
    bossVisibleStores = state.rootData.stores || [];
  } else if (state.uiState.authRole === 'boss' && state.uiState.bossProfile) {
    const owned = getBossOwnedStores();
    if (owned.length > 0) bossVisibleStores = owned;
  }

  ['header-store-select', 'mobile-drawer-store-select'].forEach(selId => {
    const sel = document.getElementById(selId);
    if (sel) {
      sel.innerHTML = bossVisibleStores.map(s => `<option value="${s.id}">${s.storeGps.name}</option>`).join('');
      sel.value = state.appData.id;
    }
  });

  const multiWrap = document.getElementById('worker-multi-store-wrap');
  const multiSel = document.getElementById('worker-multi-store-select');
  if (multiWrap && multiSel) {
    if (state.uiState.authRole === 'worker') {
      const employedList = getWorkerEmployedStores();
      if (employedList.length > 1) {
        multiWrap.classList.remove('hidden');
        multiWrap.classList.add('flex');
        multiSel.innerHTML = employedList.map(({ store, emp }) =>
          `<option value="${store.id}">🏪 ${store.storeGps?.name || store.id} (${emp.role || '근무'})</option>`
        ).join('');
        multiSel.value = state.appData.id;
      } else {
        multiWrap.classList.add('hidden');
        multiWrap.classList.remove('flex');
      }
    } else {
      multiWrap.classList.add('hidden');
      multiWrap.classList.remove('flex');
    }
  }

  const sbName = document.getElementById('sidebar-store-name');
  const sbCode = document.getElementById('sidebar-store-code');
  if (sbName) sbName.textContent = state.appData.storeGps.name;
  if (sbCode) sbCode.textContent = `초대코드: ${state.appData.inviteCode} · 반경 ${state.appData.storeGps.radius}m`;

  const mSub = document.getElementById('mobile-header-sub');
  if (mSub) {
    const authEmp = state.appData.employees.find(e => Number(e.id) === Number(state.uiState.authWorkerId));
    mSub.textContent = state.uiState.authRole === 'boss'
      ? `${state.appData.storeGps.name} · ${state.appData.workplaceSize === 'over5' ? '5인 이상' : '5인 미만'}`
      : `${state.appData.storeGps.name} · ${authEmp ? authEmp.name : ''}님`;
  }

  const isOver5 = state.appData.workplaceSize === 'over5';
  const uBtn = document.getElementById('btn-size-under5-m');
  const oBtn = document.getElementById('btn-size-over5-m');
  if (uBtn) uBtn.className = !isOver5 ? 'px-2.5 py-1 rounded-lg text-xs font-extrabold bg-slate-900 text-white shadow-sm' : 'px-2.5 py-1 rounded-lg text-xs font-extrabold text-slate-600';
  if (oBtn) oBtn.className = isOver5 ? 'px-2.5 py-1 rounded-lg text-xs font-extrabold bg-slate-900 text-white shadow-sm' : 'px-2.5 py-1 rounded-lg text-xs font-extrabold text-slate-600';

  const wSel = document.getElementById('worker-mode-select');
  if (wSel) {
    wSel.innerHTML = state.appData.employees.map(e => `<option value="${e.id}">${getEmpDisplayInfo(e, state.appData.employees).uniqueName} (${e.role})</option>`).join('');
    if (!state.appData.employees.some(e => Number(e.id) === Number(state.uiState.selectedWorkerId)) && state.appData.employees.length > 0) {
      state.uiState.selectedWorkerId = state.appData.employees[0].id;
    }
    wSel.value = state.uiState.selectedWorkerId;
  }

  const pendingList = state.appData.attendances.filter(a => a.approvalStatus === 'pending' && !a.absent);
  const isBoss = state.uiState.mode === 'boss';
  document.getElementById('boss-pending-banner')?.classList.toggle('hidden', !isBoss || pendingList.length === 0);
  const cntTextEl = document.getElementById('boss-pending-count-text');
  if (cntTextEl) cntTextEl.textContent = `${pendingList.length}건`;

  document.querySelectorAll('.pending-badge-pc, .pending-badge-m').forEach(badge => {
    badge.textContent = pendingList.length;
    badge.classList.toggle('hidden', !isBoss || pendingList.length === 0);
  });

  if (isCurrentWorkerBlocked()) {
    renderBlockedWorkerScreen();
    return;
  }

  renderBlockedWorkerScreen();
  updateGpsWidgetVisibility();
  renderDashboard(pendingList);
  renderCalendar();
  renderEmployeesTab();
  renderPayrollTab();
  renderTaxTab();
  renderHiringSimulator();
  renderGuideWiki();
}

// =========================================================================
// HTML 인라인 핸들러용 전역 window 바인딩
// =========================================================================

Object.assign(window, {
  formatPhoneInput,

  // 이름·전화번호 회원가입 · 로그인 · 다중 근무지
  startKakaoOAuthLogin,
  switchKakaoAccount,
  openOnboardingPage,
  closeOnboardingPage,
  openBossLoginPanel,
  closeBossLoginPanel,
  backToBossKakaoAuth,
  submitBossKakaoAuth,
  startNewStoreFromBossLogin,
  loginAsBossStore: (storeId) => loginAsBossStore(storeId, switchMode),
  submitBossPhoneLogin: (e) => submitBossPhoneLogin(e, switchMode),
  startBossKakaoSignup: () => startBossKakaoSignup(switchMode),
  backToOnboardingStep1,
  submitOnboardingStoreCreate: (e) => submitOnboardingStoreCreate(e, switchMode),
  enterDemoAsBoss: () => enterDemoAsBoss(switchMode),
  logoutUser,

  // 구독 신청 · 요금제 비교
  openBossSubRequestModal,
  closeBossSubRequestModal,
  updateBossSubRequestPreview,
  submitBossSubRequest: (e) => submitBossSubRequest(e, renderAll),
  cancelBossSubRequest: () => cancelBossSubRequest(renderAll),
  openPlanGuideModal,
  closePlanGuideModal,
  selectPlanFromGuide,

  // 헤더 · 네비게이션 · 계정전환
  switchActiveStore,
  setWorkplaceSize,
  switchMode,
  onWorkerModeSelectChange,
  switchTab,
  openGuideSubTab,
  scrollToApprovalSection,
  openMobileMoreDrawer,
  closeMobileMoreDrawer,
  openAuthGateModal,
  closeAuthGateModal,
  loginAsBoss: () => loginAsBoss(switchMode),
  loginAsWorker: (storeId, empId) => loginAsWorker(storeId, empId, switchMode),
  switchWorkerEmployedStore: (storeId) => switchWorkerEmployedStore(storeId, switchMode),
  openBossSignupWizard,
  closeBossSignupWizard,
  submitBossSignupAndCreateStore: (e) => submitBossSignupAndCreateStore(e, switchMode),
  returnToAdminFromInspect,

  // 알바생 회원가입 · 초대 합류 · 공유 · 내 매장 정보
  openInviteSignupModal,
  closeInviteSignupModal,
  backToWorkerKakaoAuth,
  submitWorkerKakaoAuth,
  lookupInviteCodeForWorker,
  updateInviteStoreCard,
  submitInviteSignup: (e) => submitInviteSignup(e, switchMode),
  openInviteShareModal,
  closeInviteShareModal,
  copyFormattedInviteMessage,
  openWorkerMyStoreModal,
  closeWorkerMyStoreModal,

  // 매장 정보 & 사업자등록증 OCR
  openStoreInfoModal,
  closeStoreInfoModal,
  onStoreBizTypeChange,
  useCurrentLocationForStore,
  saveStoreInfoForm: (e) => saveStoreInfoForm(e, renderAll),
  handleBizLicenseUpload,
  fillDemoBizLicenseOcr,

  // GPS 출퇴근 & 누락 정정 요청 & 사장님 미퇴근 강제 마감
  setGpsSimMode,
  handleGpsClockIn: () => handleGpsClockIn(renderAll),
  handleGpsClockOut: () => handleGpsClockOut(renderAll),
  handleSimulateEarlyClockOut: () => handleSimulateEarlyClockOut(renderAll),
  handleSimulate4hClockOut: () => handleSimulate4hClockOut(renderAll),
  openWorkerCorrectionModal,
  closeWorkerCorrectionModal,
  submitWorkerCorrection: (e) => submitWorkerCorrection(e, renderAll),
  quickForceCloseShift: (empId) => quickForceCloseShift(empId, renderAll),
  openBossForceCloseModal,
  closeBossForceCloseModal,
  submitBossForceClose: (e) => submitBossForceClose(e, renderAll),

  // 대시보드 급여 지급 · 조기/연장 승인
  toggleEmpPaidStatus: (empId) => toggleEmpPaidStatus(empId, renderAll),
  updateWorkerNote: (attId, note) => updateWorkerNote(attId, note, renderAll),
  approveAttendanceFull: (attId) => approveAttendanceFull(attId, renderAll),
  rejectAttendanceExtra: (attId) => rejectAttendanceExtra(attId, renderAll),
  openPartialApproveModal,
  closePartialApproveModal,
  applyQuickPartial,
  applyQuickPartialFull,
  updatePartialPreview,
  savePartialApproval: (e) => savePartialApproval(e, renderAll),

  // 캘린더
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

  // 직원 & 필수서류 관리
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
  openImageViewer,
  closeImageViewer,

  // 급여 · 세무 · 가이드
  changeEmpTaxType: (empId, newType) => changeEmpTaxType(empId, newType, renderAll),
  openPayslipModal,
  closePayslipModal,
  changeTaxReportMonth: (ymVal) => changeTaxReportMonth(ymVal, renderAll),
  formatTaxAmountInput,
  saveTaxMonthlySales: (e) => saveTaxMonthlySales(e, renderAll),
  handleTaxReceiptUpload: (e) => handleTaxReceiptUpload(e, renderAll),
  removeTaxReceipt: (idx) => removeTaxReceipt(idx, renderAll),
  openTaxReceiptViewer,
  exportTaxReportExcel: (scope) => exportTaxReportExcel(scope, renderAll),
  shareTaxReportToKakao: (scope) => shareTaxReportToKakao(scope, renderAll),
  copyTaxSummaryText,
  syncSimHours,
  syncSimCoreHours,
  setSimModel,
  renderHiringSimulator,
  setGuideCategory,
  onGuideSearchInput,
  toggleGuideItem,
  expandAllGuideItems,

  // 데이터 초기화
  openResetConfirm,
  closeResetConfirm,
  executeResetData: () => executeResetData(switchMode)
});

// =========================================================================
// URL 진입 처리 (총괄관리자 점검 모드 · 알바생 초대링크 · 세션 복원)
// =========================================================================

function applyAdminInspectFromUrl() {
  try {
    const params = new URLSearchParams(window.location.search);
    const inspectStoreId = params.get('inspectStore');
    const targetTab = params.get('tab') || 'dashboard';
    if (!inspectStoreId || !isAdminAuthenticated()) return false;

    const targetStore = state.rootData?.stores?.find(s => s.id === inspectStoreId);
    if (!targetStore) return false;

    state.uiState.isAdminInspect = true;
    state.rootData.activeStoreId = targetStore.id;
    state.uiState.authRole = 'boss';
    syncCurrentStoreRef();
    closeOnboardingPage();
    switchMode('boss');

    const banner = document.getElementById('admin-inspect-banner');
    const nameEl = document.getElementById('admin-inspect-store-name');
    if (banner) banner.classList.remove('hidden');
    if (nameEl) nameEl.textContent = targetStore.storeGps?.name || targetStore.id;

    if (['dashboard', 'calendar', 'employees', 'payroll', 'tax', 'guide'].includes(targetTab)) {
      switchTab(targetTab);
    }
    return true;
  } catch (e) {
    console.warn('Admin inspect URL parse error:', e);
    return false;
  }
}

function applyInviteLinkEntryFromUrl() {
  try {
    const inviteCode = getInviteCodeFromUrl();
    if (!inviteCode) return false;

    const saved = getSavedWorkerSession();
    const matchedStore = findStoreByInviteCode(inviteCode);
    if (saved && matchedStore && saved.storeId === matchedStore.id) {
      const emp = matchedStore.employees.find(e => Number(e.id) === Number(saved.empId));
      if (emp) {
        state.uiState.workerProfile = {
          name: saved.name || emp.name,
          phone: saved.phone || emp.phone || ''
        };
        state.uiState.authRole = 'worker';
        state.uiState.authStoreId = matchedStore.id;
        state.uiState.authWorkerId = emp.id;
        state.uiState.selectedWorkerId = emp.id;
        syncCurrentStoreRef();
        closeOnboardingPage();
        switchMode('worker');
        return true;
      }
    }

    // 초대링크로 접속한 경우 이름·전화번호 회원가입 및 근무 매장 선택 모달 즉시 오픈
    state.uiState.authRole = 'guest';
    openInviteSignupModal(inviteCode);
    return true;
  } catch (e) {
    console.warn('Invite link entry error:', e);
    return false;
  }
}

function restoreSavedWorkerSessionIfAny() {
  try {
    const saved = getSavedWorkerSession();
    if (!saved) return false;
    const targetStore = state.rootData?.stores?.find(s => s.id === saved.storeId);
    const emp = targetStore?.employees?.find(e => Number(e.id) === Number(saved.empId));
    if (!targetStore || !emp) return false;

    state.uiState.workerProfile = {
      name: saved.name || emp.name,
      phone: saved.phone || emp.phone || ''
    };
    state.uiState.authRole = 'worker';
    state.uiState.authStoreId = targetStore.id;
    state.uiState.authWorkerId = emp.id;
    state.uiState.selectedWorkerId = emp.id;
    syncCurrentStoreRef();
    closeOnboardingPage();
    switchMode('worker');
    return true;
  } catch (e) {
    return false;
  }
}

function restoreSavedBossSessionIfAny() {
  try {
    const savedBoss = getSavedBossSession();
    if (!savedBoss) return false;

    state.uiState.bossProfile = savedBoss;

    const owned = getBossOwnedStores(savedBoss.ownerName, savedBoss.phone);
    if (owned.length === 0) return false;

    if (!owned.some(s => s.id === state.rootData.activeStoreId)) {
      state.rootData.activeStoreId = owned[0].id;
    }
    state.uiState.authRole = 'boss';
    syncCurrentStoreRef();
    closeOnboardingPage();
    switchMode('boss');
    return true;
  } catch (e) {
    return false;
  }
}

// =========================================================================
// 앱 부트스트랩 초기화
// =========================================================================

async function initApp() {
  try {
    const bootParams = new URLSearchParams(window.location.search);
    if (bootParams.get('mode') === 'signup') {
      const storeCode = bootParams.get('store');
      window.location.replace(storeCode ? `./signup.html?role=worker&store=${encodeURIComponent(storeCode)}` : './signup.html');
      return;
    }

    loadData();
    applyPlatformFooterInfo(state.rootData?.platformConfig);

    const onRealtimeUpdated = () => {
      applyPlatformFooterInfo(state.rootData?.platformConfig);
      if (applyAdminInspectFromUrl()) return;
      const inviteCode = getInviteCodeFromUrl();
      if (inviteCode && state.uiState.authRole === 'guest') {
        const matched = findStoreByInviteCode(inviteCode);
        if (matched) {
          const bannerName = document.getElementById('inv-url-store-name');
          if (bannerName) bannerName.textContent = matched.storeGps?.name || matched.id;
        }
        return;
      }
      if (state.uiState.authRole !== 'guest') {
        renderAll();
      }
    };

    subscribeKakaoAuthChanges();

    const authCheck = await resolveKakaoAuthSession();
    let cloudSyncedInBoot = false;

    if (authCheck.hasPendingIntent) {
      await initCloudSync(onRealtimeUpdated);
      cloudSyncedInBoot = true;
      const handled = handlePostKakaoOAuthReturn(switchMode);
      if (handled) {
        if (state.liveTimerInterval) clearInterval(state.liveTimerInterval);
        state.liveTimerInterval = setInterval(updateLiveTimerTick, 1000);
        return;
      }
    }

    const enteredInspect = applyAdminInspectFromUrl();
    const enteredInvite = !enteredInspect && applyInviteLinkEntryFromUrl();
    const restoredWorker = !enteredInspect && !enteredInvite && restoreSavedWorkerSessionIfAny();
    const restoredBoss = !enteredInspect && !enteredInvite && !restoredWorker && restoreSavedBossSessionIfAny();

    if (!enteredInspect && !enteredInvite && !restoredWorker && !restoredBoss) {
      state.uiState.authRole = 'guest';
      openOnboardingPage();
    }

    if (state.liveTimerInterval) clearInterval(state.liveTimerInterval);
    state.liveTimerInterval = setInterval(updateLiveTimerTick, 1000);

    if (!cloudSyncedInBoot) {
      initCloudSync(onRealtimeUpdated);
    }
  } catch (err) {
    console.error('Initialization error:', err);
  }
}

if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', initApp);
} else {
  initApp();
}