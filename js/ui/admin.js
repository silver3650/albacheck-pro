import { BUSINESS_REQUIRED_DOCS } from '../config/constants.js';
import {
  getDefaultPlatformConfig,
  normalizePlatformConfig,
  DEFAULT_TERMS_TEXT,
  DEFAULT_PRIVACY_TEXT
} from '../services/storage.js';
import { state, loadData, saveData, initCloudSync, showToast } from '../state/store.js';
import { fmtWon } from '../utils/helpers.js';
import { calculateMonthlyPayroll } from '../utils/laborEngine.js';

// =========================================================================
// 구독 플랜 카탈로그 및 총괄 관리자 설정
// =========================================================================

const PLAN_CATALOG = {
  starter: { code: 'starter', label: 'Starter', basePrice: 0, badgeCls: 'bg-slate-100 text-slate-700 border-slate-200' },
  pro: { code: 'pro', label: 'PRO', basePrice: 9900, badgeCls: 'bg-indigo-100 text-brand-800 border-indigo-200' },
  business: { code: 'business', label: 'Business', basePrice: 24900, badgeCls: 'bg-amber-100 text-amber-900 border-amber-300' }
};

// 총괄관리자 전용 계정 설정 (실제 배포 전 비밀번호를 원하는 값으로 변경하세요)
const ADMIN_CREDENTIALS = {
  id: 'admin',
  password: 'admin2026!'
};
const ADMIN_SESSION_KEY = 'albacheck_super_admin_auth';

const adminState = {
  activeTab: 'stores', // 'stores' | 'bosses' | 'workers' | 'legal'
  search: ''
};

function escapeHtmlAttr(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// =========================================================================
// 총괄 관리자 인증 및 세션 제어
// =========================================================================

/**
 * 현재 브라우저 세션이 총괄관리자로 인증되었는지 확인
 */
export function isAdminAuthenticated() {
  return sessionStorage.getItem(ADMIN_SESSION_KEY) === '1';
}

/**
 * 총괄관리자 로그인 폼 처리 (admin.html 전용)
 */
export function handleAdminLogin(e) {
  e.preventDefault();
  const idInput = document.getElementById('admin-login-id')?.value.trim() || '';
  const pwInput = document.getElementById('admin-login-pw')?.value || '';
  const errEl = document.getElementById('admin-login-error');

  if (idInput === ADMIN_CREDENTIALS.id && pwInput === ADMIN_CREDENTIALS.password) {
    sessionStorage.setItem(ADMIN_SESSION_KEY, '1');
    if (errEl) errEl.classList.add('hidden');
    showAdminAuthenticatedView();
    showToast('🛡️ 총괄 관리자 인증이 완료되었습니다.', 'success');
  } else {
    if (errEl) errEl.classList.remove('hidden');
    showToast('관리자 아이디 또는 비밀번호가 일치하지 않습니다.', 'error');
  }
}

/**
 * 총괄관리자 로그아웃 (admin.html 전용)
 */
export function logoutAdmin() {
  sessionStorage.removeItem(ADMIN_SESSION_KEY);
  document.getElementById('admin-page-overlay')?.classList.add('hidden');
  document.getElementById('admin-login-gate')?.classList.remove('hidden');
  const pwEl = document.getElementById('admin-login-pw');
  if (pwEl) pwEl.value = '';
  showToast('관리자 계정에서 로그아웃되었습니다.', 'info');
}

function showAdminAuthenticatedView() {
  document.getElementById('admin-login-gate')?.classList.add('hidden');
  document.getElementById('admin-page-overlay')?.classList.remove('hidden');
  renderAdminDashboard();
}

export async function refreshAdminData() {
  loadData();
  const ok = await initCloudSync(() => renderAdminDashboard());
  renderAdminDashboard();
  if (ok) {
    showToast('🔄 Supabase 최신 플랫폼 데이터를 불러왔습니다.', 'success');
  }
}

/**
 * admin.html 독립 페이지 진입점
 */
export function initAdminStandalonePage() {
  loadData();

  Object.assign(window, {
    handleAdminLogin,
    logoutAdmin,
    refreshAdminData,
    setAdminTab,
    setAdminSearch,
    enterStoreFromAdmin,
    openAdminSubModal,
    closeAdminSubModal,
    updateAdminSubPreview,
    applyQuickExtendMonths,
    applyQuickPromoPreset,
    saveAdminSubscription,
    approvePendingSubRequest,
    saveAdminLegalConfig,
    resetAdminLegalDefault
  });

  if (isAdminAuthenticated()) {
    showAdminAuthenticatedView();
  } else {
    document.getElementById('admin-login-gate')?.classList.remove('hidden');
    document.getElementById('admin-page-overlay')?.classList.add('hidden');
  }

  initCloudSync(() => {
    if (isAdminAuthenticated()) renderAdminDashboard();
  });
}

// =========================================================================
// 페이지 이동 · 탭 · 검색 제어
// =========================================================================

export function openAdminPage() {
  window.location.href = './admin.html';
}

export function closeAdminPage() {
  window.location.href = './index.html';
}

export function setAdminTab(tabName) {
  adminState.activeTab = tabName;
  renderAdminDashboard();
}

export function setAdminSearch(keyword) {
  adminState.search = (keyword || '').trim().toLowerCase();
  renderAdminDashboard();
}

/**
 * 관리자 리스트에서 특정 매장 클릭 시 index.html의 해당 매장으로 바로 진입 (점검 모드)
 */
export function enterStoreFromAdmin(storeId, targetTab = 'dashboard') {
  if (!isAdminAuthenticated()) return;
  const url = `./index.html?inspectStore=${encodeURIComponent(storeId)}&tab=${encodeURIComponent(targetTab)}`;
  window.location.href = url;
}

export function returnToAdminFromInspect() {
  window.location.href = './admin.html';
}

// =========================================================================
// 구독 플랜 정규화 · 청구액 계산 · 만료일 배지
// =========================================================================

/**
 * 매장 구독 정보 정규화 반환
 */
export function getStoreSubscription(st) {
  const raw = st?.subscription || st?.storeGps?._subscription || {};
  const plan = PLAN_CATALOG[raw.plan] ? raw.plan : 'starter';
  const promoType = ['none', 'free', 'percent', 'fixed'].includes(raw.promoType) ? raw.promoType : 'none';
  const promoValue = Number(raw.promoValue) || 0;
  return {
    plan,
    expiresAt: raw.expiresAt || '',
    promoType,
    promoValue,
    promoNote: raw.promoNote || '',
    pendingRequest: raw.pendingRequest || null,
    updatedAt: raw.updatedAt || ''
  };
}

/**
 * 프로모션(무료·할인) 반영 최종 월 청구 금액 계산
 */
export function calcSubscriptionBilling(sub) {
  const planInfo = PLAN_CATALOG[sub?.plan] || PLAN_CATALOG.starter;
  const basePrice = planInfo.basePrice;
  if (basePrice <= 0) {
    return { planInfo, basePrice: 0, discountAmount: 0, finalPrice: 0, hasPromo: false, promoBadge: '' };
  }

  let discountAmount = 0;
  let promoBadge = '';
  if (sub.promoType === 'free') {
    discountAmount = basePrice;
    promoBadge = '🎁 전액 무료';
  } else if (sub.promoType === 'percent') {
    const pct = Math.min(100, Math.max(0, Number(sub.promoValue) || 0));
    discountAmount = Math.round((basePrice * pct) / 100);
    if (pct > 0) promoBadge = `💸 ${pct}% 할인`;
  } else if (sub.promoType === 'fixed') {
    const amt = Math.max(0, Number(sub.promoValue) || 0);
    discountAmount = Math.min(basePrice, amt);
    if (discountAmount > 0) promoBadge = `🏷️ -${fmtWon(discountAmount)}`;
  }

  const finalPrice = Math.max(0, basePrice - discountAmount);
  const hasPromo = sub.promoType !== 'none' && discountAmount > 0;
  return { planInfo, basePrice, discountAmount, finalPrice, hasPromo, promoBadge };
}

/**
 * 만료일 상태 배지 HTML 반환
 */
function getExpiryStatusHtml(expiresAt, plan) {
  if (!expiresAt) {
    return plan === 'starter'
      ? `<span class="text-[11px] font-bold text-slate-400">무기한</span>`
      : `<span class="text-[11px] font-bold text-slate-500">만료일 미지정</span>`;
  }
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const exp = new Date(`${expiresAt}T00:00:00`);
  const diffDays = Math.ceil((exp - today) / (1000 * 60 * 60 * 24));
  if (diffDays < 0) {
    return `<span class="text-[11px] font-black text-rose-600">⚠️ 만료됨 (${expiresAt})</span>`;
  }
  if (diffDays <= 7) {
    return `<span class="text-[11px] font-black text-amber-700">⏰ D-${diffDays} (${expiresAt})</span>`;
  }
  return `<span class="text-[11px] font-bold text-slate-500">~ ${expiresAt}</span>`;
}

// =========================================================================
// 매장별 구독·프로모션 설정 모달
// =========================================================================

/**
 * 매장별 구독·프로모션 설정 모달 열기
 */
export function openAdminSubModal(storeId) {
  const st = state.rootData?.stores?.find(s => s.id === storeId);
  if (!st) return;
  const sub = getStoreSubscription(st);

  document.getElementById('adm-sub-store-id').value = st.id;
  document.getElementById('adm-sub-store-title').textContent = `${st.storeGps?.name || st.id} (${st.inviteCode})`;
  document.getElementById('adm-sub-plan').value = sub.plan;
  document.getElementById('adm-sub-expires').value = sub.expiresAt || '';
  document.getElementById('adm-sub-promo-type').value = sub.promoType;
  document.getElementById('adm-sub-promo-val').value = sub.promoValue || 0;
  document.getElementById('adm-sub-promo-note').value = sub.promoNote || '';

  const pendingBox = document.getElementById('adm-sub-pending-box');
  if (pendingBox) {
    if (sub.pendingRequest) {
      const req = sub.pendingRequest;
      pendingBox.classList.remove('hidden');
      pendingBox.innerHTML = `
        <div class="flex items-center justify-between gap-2">
          <span class="font-black text-rose-800">📩 사장님 구독 신청 대기 중</span>
          <button type="button" onclick="approvePendingSubRequest('${st.id}')" class="px-3 py-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-black shadow-sm">✅ 신청 내용 즉시 승인</button>
        </div>
        <div class="font-bold text-slate-800">희망 플랜: <strong class="text-brand-800">${String(req.plan || '').toUpperCase()}</strong> ${req.months ? `(${req.months}개월)` : ''} · 입금자: ${req.depositor || '-'} (${req.phone || '-'})</div>
        ${req.memo ? `<div class="text-[11px] text-slate-600">💬 메모: ${req.memo}</div>` : ''}
      `;
    } else {
      pendingBox.classList.add('hidden');
      pendingBox.innerHTML = '';
    }
  }

  updateAdminSubPreview();
  document.getElementById('admin-sub-modal')?.classList.remove('hidden');
}

/**
 * 사장님의 구독 신청을 원클릭으로 즉시 승인 (등급 변경 + 만료일 자동 연장)
 */
export function approvePendingSubRequest(storeId) {
  const st = state.rootData?.stores?.find(s => s.id === storeId);
  if (!st) return;
  const sub = getStoreSubscription(st);
  const req = sub.pendingRequest;
  if (!req) return;

  let nextExpiresAt = '';
  if (req.plan !== 'starter') {
    const baseDate = sub.expiresAt ? new Date(`${sub.expiresAt}T00:00:00`) : new Date();
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const startFrom = baseDate > today ? baseDate : today;
    startFrom.setMonth(startFrom.getMonth() + (Number(req.months) || 1));
    nextExpiresAt = `${startFrom.getFullYear()}-${String(startFrom.getMonth() + 1).padStart(2, '0')}-${String(startFrom.getDate()).padStart(2, '0')}`;
  }

  st.subscription = {
    plan: PLAN_CATALOG[req.plan] ? req.plan : 'pro',
    expiresAt: nextExpiresAt,
    promoType: 'none',
    promoValue: 0,
    promoNote: req.memo ? `신청 승인 (${req.memo})` : '',
    pendingRequest: null,
    updatedAt: new Date().toISOString()
  };

  saveData();
  closeAdminSubModal();
  renderAdminDashboard();
  showToast(`✅ [${st.storeGps?.name}] ${String(req.plan).toUpperCase()} 구독 신청이 승인되었습니다!`, 'success');
}

export function closeAdminSubModal() {
  document.getElementById('admin-sub-modal')?.classList.add('hidden');
}

/**
 * 빠른 만료일 연장 (+N개월 / 0이면 초기화)
 */
export function applyQuickExtendMonths(months) {
  const expInput = document.getElementById('adm-sub-expires');
  if (!expInput) return;
  if (!months) {
    expInput.value = '';
    updateAdminSubPreview();
    return;
  }
  const baseDate = expInput.value ? new Date(`${expInput.value}T00:00:00`) : new Date();
  baseDate.setMonth(baseDate.getMonth() + months);
  const y = baseDate.getFullYear();
  const m = String(baseDate.getMonth() + 1).padStart(2, '0');
  const d = String(baseDate.getDate()).padStart(2, '0');
  expInput.value = `${y}-${m}-${d}`;
  updateAdminSubPreview();
}

/**
 * 원클릭 프로모션 프리셋 적용
 */
export function applyQuickPromoPreset(promoType, promoValue, extendMonths, note) {
  const planEl = document.getElementById('adm-sub-plan');
  if (promoType !== 'none' && planEl && planEl.value === 'starter') {
    planEl.value = 'pro';
  }
  document.getElementById('adm-sub-promo-type').value = promoType;
  document.getElementById('adm-sub-promo-val').value = promoValue || 0;
  document.getElementById('adm-sub-promo-note').value = note || '';
  if (typeof extendMonths === 'number') {
    const today = new Date();
    today.setMonth(today.getMonth() + extendMonths);
    const y = today.getFullYear();
    const m = String(today.getMonth() + 1).padStart(2, '0');
    const d = String(today.getDate()).padStart(2, '0');
    document.getElementById('adm-sub-expires').value = `${y}-${m}-${d}`;
  }
  updateAdminSubPreview();
}

/**
 * 모달 내 프로모션 입력 UI 및 최종 청구액 실시간 미리보기 갱신
 */
export function updateAdminSubPreview() {
  const plan = document.getElementById('adm-sub-plan')?.value || 'starter';
  const expiresAt = document.getElementById('adm-sub-expires')?.value || '';
  const promoType = document.getElementById('adm-sub-promo-type')?.value || 'none';
  const promoValue = Number(document.getElementById('adm-sub-promo-val')?.value) || 0;

  const valWrap = document.getElementById('adm-sub-promo-val-wrap');
  const valLabel = document.getElementById('adm-sub-promo-val-label');
  if (valWrap && valLabel) {
    const showVal = promoType === 'percent' || promoType === 'fixed';
    valWrap.classList.toggle('opacity-40', !showVal);
    document.getElementById('adm-sub-promo-val').disabled = !showVal;
    valLabel.textContent = promoType === 'percent' ? '할인율 (% · 0~100)' : promoType === 'fixed' ? '할인 금액 (원)' : '할인 수치 (미사용)';
  }

  const billing = calcSubscriptionBilling({ plan, expiresAt, promoType, promoValue });
  const box = document.getElementById('adm-sub-preview-box');
  if (!box) return;

  box.innerHTML = `
    <div class="flex items-center justify-between">
      <span class="text-slate-400 font-bold">선택 플랜 정상가</span>
      <span class="font-bold tabular-nums">${fmtWon(billing.basePrice)} / 월</span>
    </div>
    <div class="flex items-center justify-between">
      <span class="text-amber-300 font-bold">수기 프로모션 할인</span>
      <span class="font-black text-amber-300 tabular-nums">-${fmtWon(billing.discountAmount)} ${billing.promoBadge ? `(${billing.promoBadge})` : ''}</span>
    </div>
    <div class="pt-2 border-t border-slate-700 flex items-center justify-between text-sm">
      <span class="font-black text-white">최종 월 청구 구독료</span>
      <span class="text-lg font-black text-emerald-400 tabular-nums">${fmtWon(billing.finalPrice)} / 월</span>
    </div>
    <div class="text-[11px] text-slate-400 font-semibold">만료일: ${expiresAt || '미지정(무기한)'}</div>
  `;
}

/**
 * 매장별 구독 등급·만료일·프로모션 저장 (로컬 + Supabase 자동 동기화)
 */
export function saveAdminSubscription(e) {
  e.preventDefault();
  const storeId = document.getElementById('adm-sub-store-id').value;
  const st = state.rootData?.stores?.find(s => s.id === storeId);
  if (!st) return;

  const plan = document.getElementById('adm-sub-plan').value || 'starter';
  const expiresAt = document.getElementById('adm-sub-expires').value || '';
  const promoType = document.getElementById('adm-sub-promo-type').value || 'none';
  const promoValue = Number(document.getElementById('adm-sub-promo-val').value) || 0;
  const promoNote = document.getElementById('adm-sub-promo-note').value.trim();

  st.subscription = {
    plan,
    expiresAt,
    promoType,
    promoValue: (promoType === 'percent' || promoType === 'fixed') ? promoValue : (promoType === 'free' ? 100 : 0),
    promoNote,
    pendingRequest: null,
    updatedAt: new Date().toISOString()
  };

  saveData();
  closeAdminSubModal();
  renderAdminDashboard();
  const billing = calcSubscriptionBilling(st.subscription);
  showToast(`✅ [${st.storeGps?.name}] ${billing.planInfo.label} (월 ${fmtWon(billing.finalPrice)}) 저장 완료!`, 'success');
}

// =========================================================================
// 이용약관 · 개인정보 처리방침 · 사업자 정보 텍스트 편집 및 저장
// =========================================================================

export function saveAdminLegalConfig(e) {
  e.preventDefault();
  if (!state.rootData) return;

  const updated = normalizePlatformConfig({
    companyName: document.getElementById('adm-legal-company')?.value,
    ceoName: document.getElementById('adm-legal-ceo')?.value,
    bizNumber: document.getElementById('adm-legal-bizno')?.value,
    address: document.getElementById('adm-legal-address')?.value,
    supportContact: document.getElementById('adm-legal-contact')?.value,
    effectiveDate: document.getElementById('adm-legal-date')?.value,
    termsTitle: document.getElementById('adm-legal-terms-title')?.value,
    termsText: document.getElementById('adm-legal-terms-text')?.value,
    privacyTitle: document.getElementById('adm-legal-privacy-title')?.value,
    privacyText: document.getElementById('adm-legal-privacy-text')?.value,
    updatedAt: new Date().toISOString()
  });

  state.rootData.platformConfig = updated;
  saveData();
  renderAdminDashboard();
  showToast('✅ 이용약관·개인정보 처리방침 및 사업자 정보가 저장되었습니다! (즉시 반영)', 'success');
}

export function resetAdminLegalDefault(target = 'all') {
  const def = getDefaultPlatformConfig();
  if (target === 'terms' || target === 'all') {
    const tEl = document.getElementById('adm-legal-terms-text');
    const titleEl = document.getElementById('adm-legal-terms-title');
    if (tEl) tEl.value = DEFAULT_TERMS_TEXT;
    if (titleEl) titleEl.value = def.termsTitle;
  }
  if (target === 'privacy' || target === 'all') {
    const pEl = document.getElementById('adm-legal-privacy-text');
    const titleEl = document.getElementById('adm-legal-privacy-title');
    if (pEl) pEl.value = DEFAULT_PRIVACY_TEXT;
    if (titleEl) titleEl.value = def.privacyTitle;
  }
  showToast('기본 표준 문구를 불러왔습니다. 하단 [저장하기] 버튼을 눌러 반영해 주세요.', 'info');
}

// =========================================================================
// 플랫폼 전체 통계 계산 및 관리자 대시보드 렌더링
// =========================================================================

/**
 * 전체 매장·사장님·알바생·인건비·업종별·구독(MRR) 통계 계산
 */
function computePlatformStats() {
  const stores = state.rootData?.stores || [];
  let totalEmployees = 0;
  let activeEmployees = 0;
  let blockedEmployees = 0;
  let totalAttendances = 0;
  let totalEstimatedPayroll = 0;
  let totalMrr = 0;
  let totalPromoDiscount = 0;
  let promoStoreCount = 0;
  const planCounts = { starter: 0, pro: 0, business: 0 };
  const bizCounts = {};
  const ownerMap = new Map();

  stores.forEach(st => {
    const g = st.storeGps || {};
    const bizType = g.bizType || 'general';
    bizCounts[bizType] = (bizCounts[bizType] || 0) + 1;

    const sub = getStoreSubscription(st);
    const billing = calcSubscriptionBilling(sub);
    planCounts[sub.plan] = (planCounts[sub.plan] || 0) + 1;
    totalMrr += billing.finalPrice;
    totalPromoDiscount += billing.discountAmount;
    if (billing.hasPromo) promoStoreCount += 1;

    const emps = st.employees || [];
    const atts = st.attendances || [];
    totalAttendances += atts.length;

    let storeActive = 0;
    emps.forEach(emp => {
      totalEmployees += 1;
      if (emp.accessBlocked) {
        blockedEmployees += 1;
      } else {
        activeEmployees += 1;
        storeActive += 1;
      }
      const calc = calculateMonthlyPayroll(st, emp, 2026, 12);
      totalEstimatedPayroll += (calc.grossPay + calc.bossBurden);
    });

    const ownerName = (g.ownerName || '미등록 대표').trim();
    const phone = (g.phone || '-').trim();
    const ownerKey = `${ownerName}__${phone}`;

    if (!ownerMap.has(ownerKey)) {
      ownerMap.set(ownerKey, {
        ownerName,
        phone,
        stores: [],
        totalStaff: 0,
        activeStaff: 0,
        totalMonthlyBilling: 0,
        highestPlan: 'starter'
      });
    }
    const ownerEntry = ownerMap.get(ownerKey);
    ownerEntry.stores.push(st);
    ownerEntry.totalStaff += emps.length;
    ownerEntry.activeStaff += storeActive;
    ownerEntry.totalMonthlyBilling += billing.finalPrice;
    const rank = { starter: 0, pro: 1, business: 2 };
    if (rank[sub.plan] > rank[ownerEntry.highestPlan]) {
      ownerEntry.highestPlan = sub.plan;
    }
  });

  const ownersList = Array.from(ownerMap.values());

  return {
    totalStores: stores.length,
    totalOwners: ownersList.length,
    ownersList,
    totalEmployees,
    activeEmployees,
    blockedEmployees,
    totalAttendances,
    totalEstimatedPayroll,
    totalMrr,
    totalPromoDiscount,
    promoStoreCount,
    planCounts,
    bizCounts
  };
}

/**
 * 관리자 대시보드 전체 렌더링
 */
export function renderAdminDashboard() {
  const overlay = document.getElementById('admin-page-overlay');
  if (!overlay || overlay.classList.contains('hidden')) return;

  const stats = computePlatformStats();
  const stores = state.rootData?.stores || [];
  const q = adminState.search;

  // 1. KPI 통계 카드 업데이트
  const setTxt = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  };
  setTxt('adm-kpi-stores', `${stats.totalStores}개`);
  setTxt('adm-kpi-owners', `${stats.totalOwners}명`);
  setTxt('adm-kpi-workers', `${stats.totalEmployees}명`);
  setTxt('adm-kpi-workers-sub', `재직 ${stats.activeEmployees}명 · 퇴사 ${stats.blockedEmployees}명`);
  setTxt('adm-kpi-payroll', fmtWon(stats.totalEstimatedPayroll));
  setTxt('adm-kpi-atts', `누적 근태 ${stats.totalAttendances}건`);
  setTxt('adm-kpi-mrr', fmtWon(stats.totalMrr));
  setTxt('adm-kpi-mrr-sub', `프로모션 할인·면제 총 ${fmtWon(stats.totalPromoDiscount)}/월`);
  setTxt('adm-kpi-plan-dist', `Starter ${stats.planCounts.starter} · PRO ${stats.planCounts.pro} · Business ${stats.planCounts.business}`);
  setTxt('adm-kpi-promo-count', `${stats.promoStoreCount}개`);

  // 업종 분포 배지 렌더링
  const bizDistEl = document.getElementById('adm-biz-distribution');
  if (bizDistEl) {
    const entries = Object.entries(stats.bizCounts);
    bizDistEl.innerHTML = entries.length === 0
      ? `<span class="text-xs text-slate-400 font-bold">등록된 매장이 없습니다.</span>`
      : entries.map(([key, cnt]) => {
          const info = BUSINESS_REQUIRED_DOCS[key] || BUSINESS_REQUIRED_DOCS.general;
          const pct = stats.totalStores > 0 ? Math.round((cnt / stats.totalStores) * 100) : 0;
          return `
            <div class="px-3 py-1.5 rounded-xl bg-slate-800 border border-slate-700 text-xs font-bold text-slate-200 flex items-center gap-2">
              <span>${info.label}</span>
              <span class="px-1.5 py-0.5 rounded bg-brand-600 text-white text-[10px] font-black">${cnt}개 (${pct}%)</span>
            </div>
          `;
        }).join('');
  }

  // 2. 탭 버튼 활성화 스타일
  ['stores', 'bosses', 'workers', 'legal'].forEach(t => {
    const btn = document.getElementById(`adm-tab-btn-${t}`);
    if (!btn) return;
    btn.className = adminState.activeTab === t
      ? 'px-4 py-2.5 rounded-xl text-xs sm:text-sm font-black bg-brand-600 text-white shadow-sm transition-all'
      : 'px-4 py-2.5 rounded-xl text-xs sm:text-sm font-extrabold bg-slate-100 hover:bg-slate-200 text-slate-700 transition-all';
  });

  const searchInput = document.getElementById('adm-search-input');
  if (searchInput) {
    searchInput.classList.toggle('hidden', adminState.activeTab === 'legal');
  }

  // 3. 탭별 리스트 콘텐츠 렌더링
  const contentEl = document.getElementById('adm-list-container');
  if (!contentEl) return;

  if (adminState.activeTab === 'legal') {
    const cfg = normalizePlatformConfig(state.rootData?.platformConfig);
    const updatedLabel = cfg.updatedAt
      ? `마지막 저장: ${new Date(cfg.updatedAt).toLocaleString('ko-KR')}`
      : '아직 수정 내역 없음 (기본 표준 문구 사용 중)';

    contentEl.innerHTML = `
      <form onsubmit="saveAdminLegalConfig(event)" class="p-4 sm:p-6 space-y-6 bg-white">
        <div class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
          <div>
            <h2 class="text-base sm:text-lg font-black text-slate-900">📜 서비스 이용약관 · 개인정보 처리방침 · 사업자 정보 편집</h2>
            <p class="text-xs font-semibold text-slate-500 mt-0.5">여기서 수정 후 저장하면 <strong>terms.html · privacy.html · 메인 푸터</strong>에 실시간으로 반영됩니다. (${updatedLabel})</p>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <a href="./terms.html" target="_blank" rel="noopener noreferrer" class="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-black">📄 이용약관 보기 ↗</a>
            <a href="./privacy.html" target="_blank" rel="noopener noreferrer" class="px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-brand-800 text-xs font-black">🔒 처리방침 보기 ↗</a>
          </div>
        </div>

        <!-- 1. 공통 사업자 및 하단 푸터 정보 -->
        <div class="p-4 sm:p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
          <div class="text-xs sm:text-sm font-black text-slate-800">1. 사업자 및 고객센터 공통 정보 (약관 하단 · 사이트 푸터 자동 반영)</div>
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label class="block text-[11px] font-extrabold text-slate-600 mb-1">상호명 *</label>
              <input type="text" id="adm-legal-company" required value="${escapeHtmlAttr(cfg.companyName)}" class="w-full px-3 py-2 text-xs sm:text-sm font-bold border-2 border-slate-300 rounded-xl bg-white" />
            </div>
            <div>
              <label class="block text-[11px] font-extrabold text-slate-600 mb-1">대표자명 *</label>
              <input type="text" id="adm-legal-ceo" required value="${escapeHtmlAttr(cfg.ceoName)}" class="w-full px-3 py-2 text-xs sm:text-sm font-bold border-2 border-slate-300 rounded-xl bg-white" />
            </div>
            <div>
              <label class="block text-[11px] font-extrabold text-slate-600 mb-1">사업자등록번호 *</label>
              <input type="text" id="adm-legal-bizno" required value="${escapeHtmlAttr(cfg.bizNumber)}" class="w-full px-3 py-2 text-xs sm:text-sm font-bold border-2 border-slate-300 rounded-xl bg-white tabular-nums" />
            </div>
            <div class="sm:col-span-2">
              <label class="block text-[11px] font-extrabold text-slate-600 mb-1">사업장 주소 *</label>
              <input type="text" id="adm-legal-address" required value="${escapeHtmlAttr(cfg.address)}" class="w-full px-3 py-2 text-xs sm:text-sm font-bold border-2 border-slate-300 rounded-xl bg-white" />
            </div>
            <div>
              <label class="block text-[11px] font-extrabold text-slate-600 mb-1">고객센터 이메일 / 연락처</label>
              <input type="text" id="adm-legal-contact" value="${escapeHtmlAttr(cfg.supportContact)}" class="w-full px-3 py-2 text-xs sm:text-sm font-bold border-2 border-slate-300 rounded-xl bg-white" />
            </div>
            <div>
              <label class="block text-[11px] font-extrabold text-slate-600 mb-1">약관·방침 시행일자</label>
              <input type="date" id="adm-legal-date" value="${escapeHtmlAttr(cfg.effectiveDate)}" class="w-full px-3 py-2 text-xs sm:text-sm font-bold border-2 border-slate-300 rounded-xl bg-white" />
            </div>
          </div>
        </div>

        <!-- 2. 서비스 이용약관 텍스트 편집 -->
        <div class="p-4 sm:p-5 rounded-2xl bg-indigo-50/40 border-2 border-indigo-200 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="text-xs sm:text-sm font-black text-brand-900">2. 서비스 이용약관 본문 (terms.html)</div>
            <button type="button" onclick="resetAdminLegalDefault('terms')" class="px-2.5 py-1 rounded-lg bg-white hover:bg-indigo-100 border border-indigo-300 text-brand-700 text-[11px] font-black">기본 표준 문구 불러오기</button>
          </div>
          <div>
            <label class="block text-[11px] font-extrabold text-slate-600 mb-1">문서 제목</label>
            <input type="text" id="adm-legal-terms-title" required value="${escapeHtmlAttr(cfg.termsTitle)}" class="w-full px-3 py-2 text-xs sm:text-sm font-bold border-2 border-slate-300 rounded-xl bg-white" />
          </div>
          <div>
            <label class="block text-[11px] font-extrabold text-slate-600 mb-1">본문 내용 (제1조, 제2조 등 조항 제목은 줄 첫머리에 입력하면 자동 강조됩니다)</label>
            <textarea id="adm-legal-terms-text" rows="13" required class="w-full p-3.5 text-xs sm:text-sm font-medium leading-relaxed border-2 border-slate-300 rounded-2xl bg-white focus:border-brand-600 focus:outline-none">${escapeHtmlAttr(cfg.termsText)}</textarea>
          </div>
        </div>

        <!-- 3. 개인정보 처리방침 텍스트 편집 -->
        <div class="p-4 sm:p-5 rounded-2xl bg-emerald-50/40 border-2 border-emerald-200 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="text-xs sm:text-sm font-black text-emerald-950">3. 개인정보 처리방침 본문 (privacy.html)</div>
            <button type="button" onclick="resetAdminLegalDefault('privacy')" class="px-2.5 py-1 rounded-lg bg-white hover:bg-emerald-100 border border-emerald-300 text-emerald-800 text-[11px] font-black">기본 표준 문구 불러오기</button>
          </div>
          <div>
            <label class="block text-[11px] font-extrabold text-slate-600 mb-1">문서 제목</label>
            <input type="text" id="adm-legal-privacy-title" required value="${escapeHtmlAttr(cfg.privacyTitle)}" class="w-full px-3 py-2 text-xs sm:text-sm font-bold border-2 border-slate-300 rounded-xl bg-white" />
          </div>
          <div>
            <label class="block text-[11px] font-extrabold text-slate-600 mb-1">본문 내용 (줄바꿈 그대로 반영되며, 제1조/제2조 등 조항 제목은 자동 강조됩니다)</label>
            <textarea id="adm-legal-privacy-text" rows="13" required class="w-full p-3.5 text-xs sm:text-sm font-medium leading-relaxed border-2 border-slate-300 rounded-2xl bg-white focus:border-brand-600 focus:outline-none">${escapeHtmlAttr(cfg.privacyText)}</textarea>
          </div>
        </div>

        <div class="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
          <button type="submit" class="px-6 py-3.5 rounded-2xl bg-brand-600 hover:bg-brand-700 text-white text-sm font-black shadow-md transition-all">
            💾 약관 · 방침 · 사업자 정보 저장하기 (실시간 반영)
          </button>
        </div>
      </form>
    `;
    return;
  }

  if (adminState.activeTab === 'stores') {
    const filteredStores = stores.filter(st => {
      if (!q) return true;
      const g = st.storeGps || {};
      return `${g.name || ''} ${g.ownerName || ''} ${g.bizNumber || ''} ${g.address || ''} ${st.inviteCode || ''}`.toLowerCase().includes(q);
    });

    if (filteredStores.length === 0) {
      contentEl.innerHTML = `<div class="py-12 text-center text-sm font-bold text-slate-400">검색 조건에 맞는 매장이 없습니다.</div>`;
      return;
    }

    contentEl.innerHTML = `
      <div class="overflow-x-auto">
        <table class="w-full text-xs sm:text-sm text-left">
          <thead class="bg-slate-50 text-slate-600 text-xs font-black border-y border-slate-200">
            <tr>
              <th class="py-3 px-4">매장명 / 주소</th>
              <th class="py-3 px-4">대표자 / 연락처</th>
              <th class="py-3 px-4">구독 등급 · 만료일 · 프로모션</th>
              <th class="py-3 px-4 text-center">직원 현황</th>
              <th class="py-3 px-4 text-right">12월 인건비</th>
              <th class="py-3 px-4 text-center">관리 · 점검</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            ${filteredStores.map(st => {
              const g = st.storeGps || {};
              const bizInfo = BUSINESS_REQUIRED_DOCS[g.bizType || 'general'] || BUSINESS_REQUIRED_DOCS.general;
              const emps = st.employees || [];
              const blockedCnt = emps.filter(e => e.accessBlocked).length;
              const activeCnt = emps.length - blockedCnt;
              const storeCost = emps.reduce((acc, emp) => {
                const c = calculateMonthlyPayroll(st, emp, 2026, 12);
                return acc + c.grossPay + c.bossBurden;
              }, 0);
              const sub = getStoreSubscription(st);
              const billing = calcSubscriptionBilling(sub);

              return `
                <tr onclick="enterStoreFromAdmin('${st.id}', 'dashboard')" class="hover:bg-indigo-50/60 cursor-pointer transition-colors">
                  <td class="py-3.5 px-4">
                    <div class="font-black text-slate-900 text-sm hover:text-brand-700">${g.name || '이름 없는 매장'}</div>
                    <div class="text-[11px] font-semibold text-slate-500 mt-0.5">${bizInfo.label} · ${st.inviteCode}</div>
                  </td>
                  <td class="py-3.5 px-4">
                    <div class="font-black text-slate-900">${g.ownerName || '-'}</div>
                    <div class="text-[11px] font-semibold text-slate-500 tabular-nums">${g.phone || '-'}</div>
                  </td>
                  <td class="py-3.5 px-4">
                    <div class="flex flex-wrap items-center gap-1.5">
                      <span class="px-2 py-0.5 rounded-lg border text-[11px] font-black ${billing.planInfo.badgeCls}">${billing.planInfo.label}</span>
                      <span class="font-black text-slate-900 tabular-nums text-xs">${fmtWon(billing.finalPrice)}/월</span>
                      ${billing.hasPromo ? `<span class="text-[11px] text-slate-400 line-through tabular-nums">${fmtWon(billing.basePrice)}</span>` : ''}
                      ${billing.promoBadge ? `<span class="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px] font-black">${billing.promoBadge}</span>` : ''}
                      ${sub.pendingRequest ? `<span class="px-1.5 py-0.5 rounded bg-amber-200 text-amber-950 border border-amber-400 text-[10px] font-black">📩 ${String(sub.pendingRequest.plan || '').toUpperCase()} 신청대기</span>` : ''}
                    </div>
                    <div class="mt-0.5 flex flex-wrap items-center gap-2">
                      ${getExpiryStatusHtml(sub.expiresAt, sub.plan)}
                      ${sub.promoNote ? `<span class="text-[10px] font-bold text-amber-800 truncate max-w-[180px]" title="${sub.promoNote}">· ${sub.promoNote}</span>` : ''}
                    </div>
                  </td>
                  <td class="py-3.5 px-4 text-center">
                    <span class="font-black text-slate-900">${activeCnt}명</span>
                    ${blockedCnt > 0 ? `<span class="text-[11px] font-bold text-slate-500 block">퇴사 ${blockedCnt}명</span>` : ''}
                  </td>
                  <td class="py-3.5 px-4 text-right font-black tabular-nums text-slate-900">${fmtWon(storeCost)}</td>
                  <td class="py-3.5 px-4 text-center">
                    <div class="flex items-center justify-center gap-1.5">
                      ${sub.pendingRequest ? `
                        <button type="button" onclick="event.stopPropagation(); approvePendingSubRequest('${st.id}')" class="px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black transition-colors whitespace-nowrap">
                          ✅ 신청승인
                        </button>
                      ` : ''}
                      <button type="button" onclick="event.stopPropagation(); openAdminSubModal('${st.id}')" class="px-2.5 py-1.5 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-950 text-xs font-black transition-colors whitespace-nowrap">
                        ⚙️ 구독·프로모션
                      </button>
                      <button type="button" onclick="event.stopPropagation(); enterStoreFromAdmin('${st.id}', 'dashboard')" class="px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-brand-600 text-white text-xs font-black transition-colors whitespace-nowrap">
                        들어가기 →
                      </button>
                    </div>
                  </td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;
  } else if (adminState.activeTab === 'bosses') {
    const filteredOwners = stats.ownersList.filter(o => {
      if (!q) return true;
      const storeNames = o.stores.map(s => s.storeGps?.name || '').join(' ');
      return `${o.ownerName} ${o.phone} ${storeNames}`.toLowerCase().includes(q);
    });

    if (filteredOwners.length === 0) {
      contentEl.innerHTML = `<div class="py-12 text-center text-sm font-bold text-slate-400">검색 조건에 맞는 사장님 회원이 없습니다.</div>`;
      return;
    }

    contentEl.innerHTML = `
      <div class="overflow-x-auto">
        <table class="w-full text-xs sm:text-sm text-left">
          <thead class="bg-slate-50 text-slate-600 text-xs font-black border-y border-slate-200">
            <tr>
              <th class="py-3 px-4">대표자 성명</th>
              <th class="py-3 px-4">연락처</th>
              <th class="py-3 px-4">보유 매장 (클릭 시 이동)</th>
              <th class="py-3 px-4 text-center">소속 알바생</th>
              <th class="py-3 px-4 text-center">구독 등급 · 월 청구액</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            ${filteredOwners.map(o => {
              const pInfo = PLAN_CATALOG[o.highestPlan] || PLAN_CATALOG.starter;
              return `
                <tr class="hover:bg-slate-50">
                  <td class="py-3.5 px-4 font-black text-slate-900">${o.ownerName}</td>
                  <td class="py-3.5 px-4 font-bold text-slate-600 tabular-nums">${o.phone}</td>
                  <td class="py-3.5 px-4">
                    <div class="flex flex-wrap gap-1.5">
                      ${o.stores.map(st => `
                        <button type="button" onclick="enterStoreFromAdmin('${st.id}', 'dashboard')" class="px-2.5 py-1 rounded-xl bg-indigo-50 hover:bg-brand-600 hover:text-white text-brand-800 border border-indigo-200 text-xs font-black transition-colors">
                          🏪 ${st.storeGps?.name || st.id}
                        </button>
                      `).join('')}
                    </div>
                  </td>
                  <td class="py-3.5 px-4 text-center font-black text-slate-900">${o.totalStaff}명 <span class="text-[11px] font-bold text-emerald-700">(재직 ${o.activeStaff})</span></td>
                  <td class="py-3.5 px-4 text-center">
                    <span class="px-2.5 py-1 rounded-full border text-[11px] font-black ${pInfo.badgeCls}">${pInfo.label}</span>
                    <div class="text-[11px] font-black text-slate-700 tabular-nums mt-0.5">${fmtWon(o.totalMonthlyBilling)}/월</div>
                  </td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;
  } else {
    const allWorkers = [];
    stores.forEach(st => {
      (st.employees || []).forEach(emp => {
        allWorkers.push({ store: st, emp });
      });
    });

    const filteredWorkers = allWorkers.filter(({ store, emp }) => {
      if (!q) return true;
      return `${emp.name} ${emp.phone || ''} ${emp.role || ''} ${store.storeGps?.name || ''}`.toLowerCase().includes(q);
    });

    if (filteredWorkers.length === 0) {
      contentEl.innerHTML = `<div class="py-12 text-center text-sm font-bold text-slate-400">검색 조건에 맞는 알바생 회원이 없습니다.</div>`;
      return;
    }

    contentEl.innerHTML = `
      <div class="overflow-x-auto">
        <table class="w-full text-xs sm:text-sm text-left">
          <thead class="bg-slate-50 text-slate-600 text-xs font-black border-y border-slate-200">
            <tr>
              <th class="py-3 px-4">알바생 / 직책</th>
              <th class="py-3 px-4">소속 매장</th>
              <th class="py-3 px-4">연락처</th>
              <th class="py-3 px-4 text-right">시급 / 계약</th>
              <th class="py-3 px-4 text-center">접속 상태</th>
              <th class="py-3 px-4 text-center">서류</th>
              <th class="py-3 px-4 text-center">확인</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            ${filteredWorkers.map(({ store, emp }) => {
              const isBlocked = Boolean(emp.accessBlocked);
              return `
                <tr class="hover:bg-slate-50">
                  <td class="py-3.5 px-4">
                    <div class="font-black text-slate-900">${emp.name}</div>
                    <div class="text-[11px] font-semibold text-slate-500">${emp.role || '-'}</div>
                  </td>
                  <td class="py-3.5 px-4 font-extrabold text-brand-800">${store.storeGps?.name || store.id}</td>
                  <td class="py-3.5 px-4 font-bold text-slate-600 tabular-nums">${emp.phone || '-'}</td>
                  <td class="py-3.5 px-4 text-right">
                    <div class="font-black tabular-nums text-slate-900">${fmtWon(emp.hourlyWage)}</div>
                    <div class="text-[11px] font-semibold text-slate-500">주 ${emp.weeklyContractHours || 0}h</div>
                  </td>
                  <td class="py-3.5 px-4 text-center">
                    ${isBlocked
                      ? `<span class="px-2.5 py-1 rounded-full bg-slate-100 text-slate-600 text-[11px] font-black">👋 근무종료</span>`
                      : `<span class="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-black">✅ 재직중</span>`
                    }
                  </td>
                  <td class="py-3.5 px-4 text-center font-extrabold text-slate-700">${(emp.contracts || []).length}장</td>
                  <td class="py-3.5 px-4 text-center">
                    <button type="button" onclick="enterStoreFromAdmin('${store.id}', 'employees')" class="px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-slate-900 hover:text-white text-slate-800 text-xs font-black transition-colors">
                      매장열기
                    </button>
                  </td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;
  }
}