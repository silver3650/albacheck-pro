import { EMP_COLORS, LEGAL_MIN_WAGE_2026, TODAY_STR, BUSINESS_REQUIRED_DOCS } from '../config/constants.js';
import { getSupabaseClient, isSupabaseConfigured } from '../config/supabaseConfig.js';
import { StorageService } from '../services/storage.js';
import { state, syncCurrentStoreRef, saveData, showToast } from '../state/store.js';
import {
  getEmpColor,
  getEmpDisplayInfo,
  timeToMin,
  minToTime,
  calcStayHours,
  calcLegalBreakMin,
  fmtWon,
  formatKoreanPhone,
  getTodayLocalStr,
  formatKoreanDateTimeLabel
} from '../utils/helpers.js';
import { makeAtt } from '../utils/laborEngine.js';
import { getStoreSubscription } from './admin.js';

// =========================================================================
// 세션 키 · 카카오 OAuth 상태 변수
// =========================================================================

let tempBizLicenseDataUrl = null;
let planGuideContext = 'store_create'; // 'onboarding' | 'store_create' | 'request'

const ONBOARDED_KEY = 'albacheck_pro_onboarded_v1';
const WORKER_DEVICE_INVITE_KEY = 'albacheck_pro_worker_invite_code_v1';
const WORKER_SESSION_KEY = 'albacheck_pro_worker_session_v1';
const BOSS_SESSION_KEY = 'albacheck_pro_boss_session_v1';
const KAKAO_OAUTH_INTENT_KEY = 'albacheck_pro_kakao_oauth_intent_v1';
const KAKAO_PROFILE_MAP_KEY = 'albacheck_pro_kakao_profile_map_v1';

// 현재 카카오 로그인 진행 중인 임시 인증 상태
let pendingBossAuth = null;   // { ownerName, phone, authUserId, kakaoNickname, kakaoEmail }
let pendingWorkerAuth = null; // { name, phone, authUserId, kakaoNickname, kakaoEmail }
let pendingInviteTargetStoreId = null;
let authStateListenerRegistered = false;

function normalizePhoneDigits(phone) {
  return String(phone || '').replace(/\D/g, '');
}

// =========================================================================
// 실제 카카오 OAuth (Supabase Auth) 헬퍼 함수
// =========================================================================

/**
 * Supabase Auth의 카카오 user 객체에서 닉네임·이메일·전화번호 정규화 추출
 */
function extractKakaoUserInfo(user) {
  if (!user) return null;
  const meta = user.user_metadata || {};
  const nickname = String(
    meta.name || meta.full_name || meta.nickname || meta.preferred_username || meta.user_name || ''
  ).trim();
  const email = String(user.email || meta.email || '').trim();

  // 카카오 비즈앱에서 전화번호 동의항목이 켜져 있는 경우 (+82 10-xxxx-xxxx -> 010-xxxx-xxxx)
  let rawPhone = String(meta.phone_number || user.phone || '').trim();
  if (rawPhone.startsWith('+82')) {
    rawPhone = '0' + rawPhone.replace(/^\+82[\s-]*/, '');
  }
  const formattedPhone = formatKoreanPhone(rawPhone);
  const phone = normalizePhoneDigits(formattedPhone).length >= 8 ? formattedPhone : '';

  return {
    id: user.id,
    nickname,
    email,
    phone,
    avatarUrl: meta.avatar_url || meta.picture || ''
  };
}

/**
 * 현재 인증된 실제 카카오 OAuth 사용자 반환
 */
export function getCurrentKakaoUser() {
  return state.uiState.kakaoAuthUser || null;
}

/**
 * 카카오 user.id별 최초 1회 연결된 프로필(성명·연락처) 로컬 캐시 조회/저장
 */
function loadSavedKakaoProfile(authUserId, role) {
  if (!authUserId) return null;
  try {
    const raw = localStorage.getItem(KAKAO_PROFILE_MAP_KEY);
    const map = raw ? JSON.parse(raw) : {};
    return map[`${role}_${authUserId}`] || null;
  } catch (e) {
    return null;
  }
}

function saveKakaoProfile(authUserId, role, profile) {
  if (!authUserId) return;
  try {
    const raw = localStorage.getItem(KAKAO_PROFILE_MAP_KEY);
    const map = raw ? JSON.parse(raw) : {};
    map[`${role}_${authUserId}`] = { ...profile, updatedAt: new Date().toISOString() };
    localStorage.setItem(KAKAO_PROFILE_MAP_KEY, JSON.stringify(map));
  } catch (e) { /* ignore */ }
}

/**
 * 카카오 OAuth 리다이렉트 전 로그인 역할(boss/worker)과 초대코드 저장
 */
function savePendingKakaoIntent(role, inviteCode = null) {
  const payload = {
    role: role === 'worker' ? 'worker' : 'boss',
    inviteCode: inviteCode || getInviteCodeFromUrl() || null,
    ts: Date.now()
  };
  try {
    sessionStorage.setItem(KAKAO_OAUTH_INTENT_KEY, JSON.stringify(payload));
    localStorage.setItem(KAKAO_OAUTH_INTENT_KEY, JSON.stringify(payload));
  } catch (e) { /* ignore */ }
}

export function getPendingKakaoIntent() {
  try {
    const raw = sessionStorage.getItem(KAKAO_OAUTH_INTENT_KEY) || localStorage.getItem(KAKAO_OAUTH_INTENT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    // 15분 이상 지난 오래된 의도는 무시
    if (!parsed || (Date.now() - (parsed.ts || 0)) > 15 * 60 * 1000) {
      clearPendingKakaoIntent();
      return null;
    }
    return parsed;
  } catch (e) {
    return null;
  }
}

export function clearPendingKakaoIntent() {
  try {
    sessionStorage.removeItem(KAKAO_OAUTH_INTENT_KEY);
    localStorage.removeItem(KAKAO_OAUTH_INTENT_KEY);
  } catch (e) { /* ignore */ }
}

/**
 * 실제 카카오 OAuth 로그인 시작 (Supabase signInWithOAuth)
 * @param {'boss'|'worker'} role
 * @param {object} options
 */
export async function startKakaoOAuthLogin(role = 'boss', options = {}) {
  const supabase = getSupabaseClient();
  if (!isSupabaseConfigured() || !supabase) {
    showToast('⚠️ Supabase 연결이 미설정되어 로컬 입력 모드로 진행합니다.', 'warning');
    return false;
  }

  const inviteCode = options.inviteCode || getInviteCodeFromUrl() || null;
  savePendingKakaoIntent(role, inviteCode);

  const baseUrl = `${window.location.origin}${window.location.pathname}`;
  const redirectTo = inviteCode ? `${baseUrl}?store=${encodeURIComponent(inviteCode)}` : baseUrl;

  showToast('💬 카카오톡 로그인 화면으로 이동합니다...', 'info');

  try {
    const oauthOptions = { redirectTo };
    if (options.forcePrompt) {
      oauthOptions.queryParams = { prompt: 'login' };
    }
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'kakao',
      options: oauthOptions
    });
    if (error) throw error;
    return true;
  } catch (err) {
    clearPendingKakaoIntent();
    console.error('Kakao OAuth signIn error:', err);
    showToast(`❌ 카카오 로그인 시작 실패: ${err?.message || 'Supabase Kakao Provider 설정을 확인해 주세요.'}`, 'error');
    return false;
  }
}

/**
 * 다른 카카오 계정으로 재인증 (현재 세션 로그아웃 후 카카오 로그인 재호출)
 */
export async function switchKakaoAccount(role = 'boss') {
  const supabase = getSupabaseClient();
  if (supabase) {
    try {
      await supabase.auth.signOut();
    } catch (e) { /* ignore */ }
  }
  state.uiState.kakaoAuthUser = null;
  pendingBossAuth = null;
  pendingWorkerAuth = null;
  await startKakaoOAuthLogin(role, { forcePrompt: true });
}

/**
 * 페이지 로드 시 URL의 OAuth 콜백(code / access_token / error) 및 기존 Supabase 세션 확인
 */
export async function resolveKakaoAuthSession() {
  const params = new URLSearchParams(window.location.search);
  const hashParams = new URLSearchParams((window.location.hash || '').replace(/^#/, ''));
  const oauthError = params.get('error') || hashParams.get('error');
  const oauthErrorDesc = params.get('error_description') || hashParams.get('error_description');
  const hasOAuthCodeOrToken = Boolean(
    params.get('code') || hashParams.get('access_token') || hashParams.get('refresh_token')
  );

  // URL에 에러가 돌아온 경우 안내 후 주소창 정리
  if (oauthError) {
    clearPendingKakaoIntent();
    cleanOAuthParamsFromUrl();
    showToast(`⚠️ 카카오 로그인이 완료되지 않았습니다: ${oauthErrorDesc || oauthError}`, 'warning');
    return { user: null, isOAuthCallback: false, hasPendingIntent: false };
  }

  const supabase = getSupabaseClient();
  if (!isSupabaseConfigured() || !supabase) {
    state.uiState.kakaoAuthUser = null;
    return { user: null, isOAuthCallback: false, hasPendingIntent: false };
  }

  try {
    const { data, error } = await supabase.auth.getSession();
    if (error) {
      console.warn('Supabase getSession error:', error);
    }
    const sessionUser = data?.session?.user || null;
    const kakaoInfo = extractKakaoUserInfo(sessionUser);
    state.uiState.kakaoAuthUser = kakaoInfo;

    if (hasOAuthCodeOrToken) {
      cleanOAuthParamsFromUrl();
    }

    const pendingIntent = getPendingKakaoIntent();
    return {
      user: kakaoInfo,
      isOAuthCallback: hasOAuthCodeOrToken,
      hasPendingIntent: Boolean(pendingIntent && kakaoInfo)
    };
  } catch (err) {
    console.error('resolveKakaoAuthSession error:', err);
    return { user: null, isOAuthCallback: false, hasPendingIntent: false };
  }
}

/**
 * Supabase Auth 상태 변경 리스너 등록 (OAuth 비동기 토큰 교환 대응)
 */
export function subscribeKakaoAuthChanges(onSignedIn) {
  if (authStateListenerRegistered) return;
  const supabase = getSupabaseClient();
  if (!isSupabaseConfigured() || !supabase) return;

  authStateListenerRegistered = true;
  supabase.auth.onAuthStateChange((event, session) => {
    const kakaoInfo = extractKakaoUserInfo(session?.user || null);
    state.uiState.kakaoAuthUser = kakaoInfo;

    if (event === 'SIGNED_IN' && kakaoInfo && getPendingKakaoIntent()) {
      cleanOAuthParamsFromUrl();
      if (typeof onSignedIn === 'function') {
        onSignedIn(kakaoInfo);
      }
    } else if (event === 'SIGNED_OUT') {
      state.uiState.kakaoAuthUser = null;
    }
  });
}

/**
 * 주소창에서 OAuth 콜백 파라미터(code, #access_token 등)만 깔끔하게 제거 (초대코드 ?store= 유지)
 */
function cleanOAuthParamsFromUrl() {
  try {
    if (!window.history?.replaceState) return;
    const url = new URL(window.location.href);
    ['code', 'error', 'error_code', 'error_description'].forEach(k => url.searchParams.delete(k));
    const cleanSearch = url.searchParams.toString();
    const cleanUrl = `${url.pathname}${cleanSearch ? `?${cleanSearch}` : ''}`;
    window.history.replaceState({}, document.title, cleanUrl);
  } catch (e) { /* ignore */ }
}

/**
 * 카카오 OAuth 복귀 직후 역할별(사장님/알바생) 후속 화면 자동 라우팅
 */
export function handlePostKakaoOAuthReturn(switchMode) {
  const kakaoUser = getCurrentKakaoUser();
  const intent = getPendingKakaoIntent();
  if (!kakaoUser || !intent) return false;

  clearPendingKakaoIntent();

  if (intent.role === 'boss') {
    const boundStores = getBossOwnedStores(null, null, kakaoUser.id);
    const savedProf = loadSavedKakaoProfile(kakaoUser.id, 'boss');
    const resolvedName = savedProf?.ownerName || boundStores[0]?.storeGps?.ownerName || kakaoUser.nickname || '';
    const resolvedPhone = savedProf?.phone || boundStores[0]?.storeGps?.ownerPhone || boundStores[0]?.storeGps?.phone || kakaoUser.phone || '';

    openOnboardingPage();
    document.getElementById('ob-step-1')?.classList.add('hidden');
    document.getElementById('ob-boss-login-panel')?.classList.remove('hidden');

    // 이미 카카오 ID와 연결된 매장이나 저장된 프로필이 있으면 곧바로 매장 선택 화면 표시
    if (boundStores.length > 0 || (resolvedName && normalizePhoneDigits(resolvedPhone).length >= 8)) {
      pendingBossAuth = {
        ownerName: resolvedName || '사장님',
        phone: resolvedPhone,
        authUserId: kakaoUser.id,
        kakaoNickname: kakaoUser.nickname,
        kakaoEmail: kakaoUser.email
      };
      renderBossOwnedStoresStep();
      const totalOwned = getBossOwnedStores(pendingBossAuth.ownerName, pendingBossAuth.phone, kakaoUser.id).length;
      showToast(
        totalOwned > 0
          ? `✅ 카카오 인증 완료! 운영 중인 매장 ${totalOwned}곳을 불러왔습니다.`
          : `✅ 카카오 인증 완료! 아래에서 첫 운영 매장을 생성해 보세요.`,
        'success'
      );
    } else {
      // 최초 1회 대표자 성명·연락처 연결 화면 표시
      renderBossKakaoOAuthBox();
      document.getElementById('ob-boss-auth-step')?.classList.remove('hidden');
      document.getElementById('ob-boss-stores-step')?.classList.add('hidden');
      const nameInput = document.getElementById('ob-boss-login-name');
      const phoneInput = document.getElementById('ob-boss-login-phone');
      if (nameInput && !nameInput.value) nameInput.value = kakaoUser.nickname || '';
      if (phoneInput && !phoneInput.value) phoneInput.value = kakaoUser.phone || '';
      showToast(`✅ 카카오 본인 인증 완료! 최초 1회 대표자 성명과 연락처를 연결해 주세요.`, 'success');
    }
    return true;
  }

  // 알바생 카카오 OAuth 복귀 처리
  const inviteCode = intent.inviteCode || getInviteCodeFromUrl();
  const boundWorkers = getWorkerEmployedStores(null, null, kakaoUser.id);
  const savedWorkerProf = loadSavedKakaoProfile(kakaoUser.id, 'worker');
  const resolvedName = savedWorkerProf?.name || boundWorkers[0]?.emp?.name || kakaoUser.nickname || '';
  const resolvedPhone = savedWorkerProf?.phone || boundWorkers[0]?.emp?.phone || kakaoUser.phone || '';

  openInviteSignupModal(inviteCode, { skipAutoOAuth: true });

  if (boundWorkers.length > 0 || (resolvedName && normalizePhoneDigits(resolvedPhone).length >= 8)) {
    pendingWorkerAuth = {
      name: resolvedName || '알바생',
      phone: resolvedPhone,
      authUserId: kakaoUser.id,
      kakaoNickname: kakaoUser.nickname,
      kakaoEmail: kakaoUser.email
    };
    renderWorkerEmployedStoresStep();
    const cnt = getWorkerEmployedStores(pendingWorkerAuth.name, pendingWorkerAuth.phone, kakaoUser.id).length;
    showToast(
      cnt > 0
        ? `✅ 카카오 인증 완료! 근무 중인 매장 ${cnt}곳을 불러왔습니다.`
        : `✅ 카카오 인증 완료! 초대받은 매장에 합류해 주세요.`,
      'success'
    );
  } else {
    renderWorkerKakaoOAuthBox();
    const nameEl = document.getElementById('inv-auth-name');
    const phoneEl = document.getElementById('inv-auth-phone');
    if (nameEl && !nameEl.value) nameEl.value = kakaoUser.nickname || '';
    if (phoneEl && !phoneEl.value) phoneEl.value = kakaoUser.phone || '';
    showToast(`✅ 카카오 본인 인증 완료! 최초 1회 성명과 휴대폰 번호를 연결해 주세요.`, 'success');
  }
  return true;
}

/**
 * 사장님 로그인 모달 내 카카오 OAuth 인증 상태 UI 동적 렌더링
 */
function renderBossKakaoOAuthBox() {
  const stepEl = document.getElementById('ob-boss-auth-step');
  if (!stepEl) return;

  const formEl = stepEl.querySelector('form');
  const descEl = stepEl.querySelector('p');
  const kakaoUser = getCurrentKakaoUser();
  const cloudEnabled = isSupabaseConfigured() && Boolean(getSupabaseClient());

  let box = document.getElementById('ob-kakao-oauth-box');
  if (!box) {
    box = document.createElement('div');
    box.id = 'ob-kakao-oauth-box';
    stepEl.prepend(box);
  }

  if (!cloudEnabled) {
    box.className = 'p-2.5 rounded-xl bg-slate-100 border border-slate-200 text-[11px] font-bold text-slate-600';
    box.innerHTML = `ℹ️ 로컬 테스트 모드입니다. (Supabase 연결 시 실제 카카오 OAuth 인증이 실행됩니다)`;
    if (formEl) formEl.classList.remove('hidden');
    if (descEl) descEl.classList.remove('hidden');
    return;
  }

  if (!kakaoUser) {
    // 실제 카카오 인증 전: 수동 입력 폼을 숨기고 실제 카카오 OAuth 버튼만 노출
    box.className = 'space-y-3';
    box.innerHTML = `
      <div class="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-xs font-bold text-amber-950 leading-relaxed">
        🔒 <strong>실제 카카오톡 본인 인증</strong>을 통해 안전하게 내 운영 매장을 불러옵니다.
      </div>
      <button type="button" onclick="startKakaoOAuthLogin('boss')" class="w-full py-3.5 rounded-2xl bg-kakao-yellow hover:brightness-95 text-kakao-brown font-black text-sm shadow-md flex items-center justify-center gap-2">
        <i class="fa-solid fa-comment text-base"></i> 카카오톡으로 사장님 본인 인증하기 →
      </button>
    `;
    if (formEl) formEl.classList.add('hidden');
    if (descEl) descEl.classList.add('hidden');
  } else {
    // 실제 카카오 인증 완료 후: 인증 배지 표시 + 최초 1회 대표자 성명/연락처 연결 폼 표시
    const displayLabel = kakaoUser.nickname || kakaoUser.email || '카카오 회원';
    box.className = 'p-3 rounded-2xl bg-emerald-50 border-2 border-emerald-300 space-y-1.5';
    box.innerHTML = `
      <div class="flex items-center justify-between gap-2">
        <span class="text-xs font-black text-emerald-900 truncate">✅ 카카오 인증됨: ${displayLabel}</span>
        <button type="button" onclick="switchKakaoAccount('boss')" class="text-[11px] font-black text-brand-700 underline shrink-0">다른 카카오 계정</button>
      </div>
      <div class="text-[11px] font-semibold text-emerald-800">
        최초 1회 대표자 성명과 연락처를 입력하면 내 카카오 계정에 운영 매장이 영구 연결됩니다.
      </div>
    `;
    if (formEl) formEl.classList.remove('hidden');
    if (descEl) descEl.classList.add('hidden');
  }
}

/**
 * 알바생 로그인/초대 모달 내 카카오 OAuth 인증 상태 UI 동적 렌더링
 */
function renderWorkerKakaoOAuthBox() {
  const stepEl = document.getElementById('inv-step-kakao-auth');
  if (!stepEl) return;

  const formEl = stepEl.querySelector('form');
  const descEl = stepEl.querySelector('p');
  const kakaoUser = getCurrentKakaoUser();
  const cloudEnabled = isSupabaseConfigured() && Boolean(getSupabaseClient());

  let box = document.getElementById('inv-kakao-oauth-box');
  if (!box) {
    box = document.createElement('div');
    box.id = 'inv-kakao-oauth-box';
    stepEl.prepend(box);
  }

  if (!cloudEnabled) {
    box.className = 'p-2.5 rounded-xl bg-slate-100 border border-slate-200 text-[11px] font-bold text-slate-600';
    box.innerHTML = `ℹ️ 로컬 테스트 모드입니다. (Supabase 연결 시 실제 카카오 OAuth 인증이 실행됩니다)`;
    if (formEl) formEl.classList.remove('hidden');
    if (descEl) descEl.classList.remove('hidden');
    return;
  }

  if (!kakaoUser) {
    // 실제 카카오 인증 전: 1클릭 실제 카카오 OAuth 버튼 노출
    box.className = 'space-y-3';
    box.innerHTML = `
      <div class="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-xs font-bold text-amber-950 leading-relaxed">
        🔒 <strong>카카오톡 본인 인증</strong> 후 내가 근무 중인 매장 확인 및 초대 매장 합류를 진행합니다.
      </div>
      <div class="flex gap-2">
        <button type="button" onclick="closeInviteSignupModal()" class="flex-1 py-2.5 rounded-xl bg-slate-200 font-extrabold text-sm">취소</button>
        <button type="button" onclick="startKakaoOAuthLogin('worker')" class="flex-[2] py-3 rounded-xl bg-kakao-yellow hover:brightness-95 text-kakao-brown font-black text-sm shadow-md flex items-center justify-center gap-1.5">
          <i class="fa-solid fa-comment"></i> 카카오톡 본인 인증하기 →
        </button>
      </div>
    `;
    if (formEl) formEl.classList.add('hidden');
    if (descEl) descEl.classList.add('hidden');
  } else {
    // 실제 카카오 인증 완료 후: 인증 배지 표시 + 최초 1회 성명/휴대폰 연결 폼 표시
    const displayLabel = kakaoUser.nickname || kakaoUser.email || '카카오 회원';
    box.className = 'p-3 rounded-2xl bg-emerald-50 border-2 border-emerald-300 space-y-1.5';
    box.innerHTML = `
      <div class="flex items-center justify-between gap-2">
        <span class="text-xs font-black text-emerald-900 truncate">✅ 카카오 인증됨: ${displayLabel}</span>
        <button type="button" onclick="switchKakaoAccount('worker')" class="text-[11px] font-black text-brand-700 underline shrink-0">다른 카카오 계정</button>
      </div>
      <div class="text-[11px] font-semibold text-emerald-800">
        최초 1회 본인 성명과 휴대폰 번호를 연결하면 다음부터 원클릭으로 근무 매장에 접속됩니다.
      </div>
    `;
    if (formEl) formEl.classList.remove('hidden');
    if (descEl) descEl.classList.add('hidden');
  }
}

// =========================================================================
// 로컬 세션 조회 · 본인 매장/근무지 필터링 (authUserId 보안 검증 포함)
// =========================================================================

export function getSavedWorkerSession() {
  try {
    const raw = localStorage.getItem(WORKER_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return (parsed && parsed.storeId && parsed.empId) ? parsed : null;
  } catch (e) {
    return null;
  }
}

export function getSavedBossSession() {
  try {
    const raw = localStorage.getItem(BOSS_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return (parsed && (parsed.ownerName || parsed.phone || parsed.authUserId || parsed.isDemo)) ? parsed : null;
  } catch (e) {
    return null;
  }
}

export function hasWorkerDeviceLock() {
  try {
    return Boolean(localStorage.getItem(WORKER_DEVICE_INVITE_KEY));
  } catch (e) {
    return false;
  }
}

/**
 * 사장님 본인(카카오 authUserId · 성명 · 연락처)이 실제 운영하는 매장만 엄격히 필터링
 */
export function getBossOwnedStores(ownerName = null, phone = null, authUserId = null) {
  const stores = state.rootData?.stores || [];
  const profile = (ownerName || phone || authUserId)
    ? { ownerName: ownerName || '', phone: phone || '', authUserId: authUserId || null }
    : state.uiState.bossProfile;

  if (!profile) return [];
  if (profile.isDemo) {
    const demoStores = stores.filter(st => {
      const g = st.storeGps || {};
      return st.id === 'store-1' || (g.ownerName || '').trim() === '김사장';
    });
    return demoStores.length > 0 ? demoStores : stores.slice(0, 1);
  }

  const effectiveAuthId = profile.authUserId || state.uiState.kakaoAuthUser?.id || null;
  const inputName = (profile.ownerName || '').trim();
  const inputDigits = normalizePhoneDigits(profile.phone);

  return stores.filter(st => {
    const g = st.storeGps || {};
    const stOwnerAuthId = g.ownerAuthId || null;

    // 1. 카카오 고유 authUserId가 매장에 바인딩되어 있는 경우 (최우선 보안 검증)
    if (stOwnerAuthId) {
      if (effectiveAuthId && stOwnerAuthId === effectiveAuthId) return true;
      // 다른 카카오 계정에 이미 소유권이 묶인 매장은 타인이 번호를 입력해도 절대 접근 불가
      if (effectiveAuthId && stOwnerAuthId !== effectiveAuthId) return false;
      if (!effectiveAuthId) return false;
    }

    // 2. 아직 카카오 authUserId가 연결되지 않은 기존 매장은 연락처/대표자명 일치 시 허용
    const stOwnerName = (g.ownerName || '').trim();
    const stPhoneDigits = normalizePhoneDigits(g.phone);
    const stOwnerPhoneDigits = normalizePhoneDigits(g.ownerPhone);

    if (inputDigits.length >= 8) {
      if (stOwnerPhoneDigits && stOwnerPhoneDigits === inputDigits) return true;
      if (stPhoneDigits && stPhoneDigits === inputDigits) return true;
    }

    if (inputName && stOwnerName && stOwnerName === inputName) {
      if (stOwnerPhoneDigits && inputDigits.length >= 8 && stOwnerPhoneDigits !== inputDigits) return false;
      if (stPhoneDigits.startsWith('010') && inputDigits.length >= 8 && stPhoneDigits !== inputDigits) return false;
      return true;
    }

    return false;
  });
}

/**
 * 알바생 본인(카카오 authUserId · 성명 · 휴대폰)이 실제로 근무 등록된 매장 목록만 필터링
 */
export function getWorkerEmployedStores(name = null, phone = null, authUserId = null) {
  const stores = state.rootData?.stores || [];
  const profile = (name || phone || authUserId)
    ? { name: name || '', phone: phone || '', authUserId: authUserId || null }
    : state.uiState.workerProfile;

  if (!profile) return [];
  const effectiveAuthId = profile.authUserId || state.uiState.kakaoAuthUser?.id || null;
  const inputName = (profile.name || '').trim();
  const inputDigits = normalizePhoneDigits(profile.phone);
  const results = [];

  stores.forEach(st => {
    const authMap = st.storeGps?.workerAuthMap || {};
    let matchedEmp = null;

    // 1. 카카오 authUserId로 이미 연결된 직원 우선 탐색
    if (effectiveAuthId) {
      matchedEmp = (st.employees || []).find(emp => authMap[String(emp.id)] === effectiveAuthId) || null;
    }

    // 2. 미연결 직원 중 성명·휴대폰 일치 항목 탐색 (타인 카카오 계정에 묶인 직원은 제외)
    if (!matchedEmp && (inputName || inputDigits.length >= 8)) {
      matchedEmp = (st.employees || []).find(emp => {
        const boundAuthId = authMap[String(emp.id)] || null;
        if (boundAuthId && effectiveAuthId && boundAuthId !== effectiveAuthId) return false;

        const empName = (emp.name || '').trim();
        const empDigits = normalizePhoneDigits(emp.phone);

        if (inputDigits.length >= 8 && empDigits.length >= 8) {
          if (empDigits === inputDigits) {
            return !inputName || empName === inputName;
          }
          return false;
        }

        if (inputName && empName === inputName && empDigits.length < 8) {
          return true;
        }
        return false;
      }) || null;
    }

    if (matchedEmp) {
      results.push({ store: st, emp: matchedEmp });
    }
  });

  return results;
}

// =========================================================================
// 사업자등록증 OCR 인식 · 자동매핑 헬퍼
// =========================================================================

function cleanOcrValue(rawVal, extraPrefixRegex = null) {
  let val = String(rawVal || '').trim();
  if (extraPrefixRegex) {
    val = val.replace(extraPrefixRegex, '').trim();
  }
  const bracketLabelRe = /^[\(\[\{]\s*(?:단\s*체\s*명|법\s*인\s*명|상\s*호\s*명?|대\s*표\s*자|성\s*명|본\s*점|사\s*업\s*장)\s*[\)\]\}]\s*[:：\-|·]?\s*/i;
  while (bracketLabelRe.test(val)) {
    val = val.replace(bracketLabelRe, '').trim();
  }
  val = val.replace(/^[:：\-|·\s]+/, '').trim();
  return val;
}

function detectBizTypeFromOcr(rawText, lines) {
  let kindStartIdx = lines.findIndex(l => /사\s*업\s*의\s*종\s*류|업\s*태|종\s*목/.test(l));
  let kindLines = [];
  if (kindStartIdx !== -1) {
    for (let i = kindStartIdx; i < lines.length; i++) {
      const line = lines[i];
      if (i > kindStartIdx && /발\s*급\s*사\s*유|공\s*동\s*사\s*업\s*자|세\s*무\s*서\s*장|국\s*세\s*청/.test(line)) {
        break;
      }
      kindLines.push(line);
    }
  }

  const kindText = kindLines.length > 0 ? kindLines.join(' ') : rawText;
  const compactKind = kindText.replace(/\s+/g, ' ').trim();

  const bizStatusMatch = compactKind.match(/업\s*태\s*[:：]?\s*([^종\n]{1,40})/);
  const bizItemMatch = compactKind.match(/종\s*목\s*[:：]?\s*([^\n]{1,60})/);
  const detectedSummary = [
    bizStatusMatch ? `업태: ${cleanOcrValue(bizStatusMatch[1])}` : '',
    bizItemMatch ? `종목: ${cleanOcrValue(bizItemMatch[1])}` : ''
  ].filter(Boolean).join(' / ');

  const isFoodService = /(?:일반\s*음식|휴게\s*음식|숙박\s*및\s*음식|음식점업?|커피\s*전문|카페|치킨|한식|중식|일식|양식|분식|제과점|베이커리|주점|호프|식당|패스트푸드|디저트\s*카페)/i.test(compactKind);
  const isFoodWholesaleOrMfgOnly = /(?:제조업?|도매업?|전자상거래|통신판매)/.test(compactKind) && !/(?:음식점|카페|커피\s*전문|식당|휴게음식|일반음식)/.test(compactKind);
  if (isFoodService && !isFoodWholesaleOrMfgOnly) {
    return { bizType: 'food', detectedSummary };
  }

  if (/(?:학원|교습소|교습|교육\s*서비스|스터디\s*카페|독서실|보습|어학원)/i.test(compactKind)) {
    return { bizType: 'academy', detectedSummary };
  }

  const isExplicitOfflineRetail = /(?:편의점|슈퍼마켓|슈퍼|대형\s*마트|마트|잡화점|문구점|철물점|화원|꽃집|식료품\s*소매|의류\s*소매|화장품\s*소매|소매점)/i.test(compactKind);
  const hasNonRetailPrimary = /(?:제조업?|도매|전자상거래|통신판매|무역|수출입|소프트웨어|정보통신|서비스업?|건설|운수|부동산|임대|사회복지|보건|의료|컨설팅|전문\s*과학|연구|개발)/i.test(compactKind);
  const isPureRetail = /소매업?/.test(compactKind) && !hasNonRetailPrimary;

  if (isExplicitOfflineRetail || isPureRetail) {
    return { bizType: 'retail', detectedSummary };
  }

  return { bizType: 'general', detectedSummary };
}

function parseBizLicenseText(rawText) {
  const text = String(rawText || '').replace(/\r/g, '\n');
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);

  let bizNumber = '';
  const bizMatch = text.match(/(\d{3}\s*[-–]\s*\d{2}\s*[-–]\s*\d{5})/);
  if (bizMatch) bizNumber = bizMatch[1].replace(/\s+/g, '');

  const extractAfter = (regex) => {
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(regex);
      if (m && m[1]) {
        const val = m[1].trim();
        if (val) return val;
      }
      if (regex.test(lines[i]) && lines[i + 1]) {
        const nextLine = lines[i + 1].trim();
        if (nextLine && !/(?:등\s*록\s*번\s*호|대\s*표\s*자|개\s*업\s*연\s*월\s*일|소\s*재\s*지)/.test(nextLine)) {
          return nextLine;
        }
      }
    }
    return '';
  };

  const rawStoreName = extractAfter(/(?:법\s*인\s*명|상\s*호\s*명?|단\s*체\s*명)(?:\s*\([^)]*\))?\s*[:：\-|]?\s*(.*)$/);
  const storeName = cleanOcrValue(
    rawStoreName,
    /^(?:법\s*인\s*명|상\s*호\s*명?|단\s*체\s*명)\s*/i
  );

  const rawOwnerName = extractAfter(/(?:대\s*표\s*자|성\s*명)(?:\s*\([^)]*\))?\s*[:：\-|]?\s*([가-힣a-zA-Z\s]{2,20})/);
  const ownerName = cleanOcrValue(
    rawOwnerName,
    /^(?:대\s*표\s*자|성\s*명)\s*/i
  );

  const rawAddress = extractAfter(/(?:사\s*업\s*장\s*소\s*재\s*지|본\s*점\s*소\s*재\s*지|소\s*재\s*지)\s*[:：\-|]?\s*(.*)$/);
  const address = cleanOcrValue(
    rawAddress,
    /^(?:사\s*업\s*장\s*소\s*재\s*지|본\s*점\s*소\s*재\s*지|소\s*재\s*지)\s*/i
  );

  const { bizType, detectedSummary } = detectBizTypeFromOcr(text, lines);

  return { storeName, ownerName, bizNumber, address, bizType, detectedSummary };
}

function applyParsedBizLicenseToForm(prefix, parsed = {}, previewUrl = null) {
  tempBizLicenseDataUrl = previewUrl || tempBizLicenseDataUrl;
  const setIfVal = (id, val) => {
    const el = document.getElementById(id);
    if (el && val) el.value = val;
  };

  setIfVal(prefix === 'ob' ? 'ob-store-name' : 'sg-name', parsed.storeName);
  setIfVal(`${prefix}-owner`, parsed.ownerName);
  setIfVal(`${prefix}-bizno`, parsed.bizNumber);
  setIfVal(`${prefix}-address`, parsed.address);
  if (parsed.bizType) {
    setIfVal(`${prefix}-biz-type`, parsed.bizType);
    if (prefix === 'sg') onStoreBizTypeChange();
  }

  const bizInfo = BUSINESS_REQUIRED_DOCS[parsed.bizType || 'general'] || BUSINESS_REQUIRED_DOCS.general;
  const statusEl = document.getElementById(`${prefix}-ocr-status`);
  if (statusEl) {
    statusEl.classList.remove('hidden');
    statusEl.innerHTML = `
      <div class="flex items-center gap-2.5">
        ${previewUrl ? `<img src="${previewUrl}" alt="사업자등록증" class="w-12 h-14 object-cover rounded-lg border border-slate-300 shrink-0" />` : ''}
        <div class="text-emerald-800 font-black text-xs leading-snug space-y-0.5 min-w-0">
          <div>✅ 사업자등록증 첨부 및 자동매핑 완료</div>
          <div class="text-[11px] font-bold text-indigo-800 truncate">자동 분류 업종: ${bizInfo.label}</div>
          ${parsed.detectedSummary ? `<div class="text-[10px] font-semibold text-slate-500 truncate">${parsed.detectedSummary}</div>` : ''}
          <div class="text-[11px] font-semibold text-slate-600">인식된 내용을 확인하고 연락처를 직접 입력해 주세요.</div>
        </div>
      </div>
    `;
  }
}

export function handleBizLicenseUpload(event, prefix = 'sg') {
  const file = event.target?.files?.[0];
  if (!file) return;

  const statusEl = document.getElementById(`${prefix}-ocr-status`);
  if (statusEl) {
    statusEl.classList.remove('hidden');
    statusEl.innerHTML = `<div class="text-brand-700 font-black text-xs">🔄 사업자등록증 이미지 압축 및 OCR 분석 중...</div>`;
  }

  const reader = new FileReader();
  reader.onload = (e) => {
    const img = new Image();
    img.onload = async () => {
      try {
        const canvas = document.createElement('canvas');
        const maxW = 1200;
        let w = img.width;
        let h = img.height;
        if (w > maxW) {
          h = Math.round((h * maxW) / w);
          w = maxW;
        }
        canvas.width = w;
        canvas.height = h;
        canvas.getContext('2d').drawImage(img, 0, 0, w, h);
        const compressedUrl = canvas.toDataURL('image/jpeg', 0.8);
        tempBizLicenseDataUrl = compressedUrl;

        if (window.Tesseract && typeof window.Tesseract.recognize === 'function') {
          const result = await window.Tesseract.recognize(compressedUrl, 'kor+eng');
          const parsed = parseBizLicenseText(result?.data?.text || '');
          applyParsedBizLicenseToForm(prefix, parsed, compressedUrl);
          showToast('📄 사업자등록증 OCR 자동매핑이 완료되었습니다. 연락처를 직접 입력해 주세요!', 'success');
        } else {
          applyParsedBizLicenseToForm(prefix, {}, compressedUrl);
          showToast('📄 사업자등록증 이미지가 첨부되었습니다. 정보를 확인해 주세요.', 'info');
        }
      } catch (err) {
        console.warn('Biz license OCR error:', err);
        applyParsedBizLicenseToForm(prefix, {}, tempBizLicenseDataUrl);
        showToast('이미지는 첨부되었으나 자동 인식에 실패했습니다. 직접 입력해 주세요.', 'warning');
      }
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
  event.target.value = '';
}

export function fillDemoBizLicenseOcr(prefix = 'sg') {
  const demoParsed = {
    storeName: '모닝브루 위례점',
    ownerName: '김사장',
    bizNumber: '312-45-67890',
    address: '경기도 성남시 수정구 위례광장로 210, 102호',
    bizType: 'food'
  };
  applyParsedBizLicenseToForm(prefix, demoParsed, null);
  showToast('⚡ 샘플 사업자등록증 OCR 정보가 채워졌습니다. 연락처만 직접 입력해 주세요!', 'success');
}

// =========================================================================
// 신규 매장 초기 구독 객체 생성 헬퍼
// =========================================================================

function buildInitialSubscriptionFromChoice(choice, ownerName, phone) {
  const nowIso = new Date().toISOString();
  if (choice === 'pro_trial') {
    const exp = new Date();
    exp.setDate(exp.getDate() + 30);
    const expiresAt = `${exp.getFullYear()}-${String(exp.getMonth() + 1).padStart(2, '0')}-${String(exp.getDate()).padStart(2, '0')}`;
    return {
      plan: 'pro',
      expiresAt,
      promoType: 'free',
      promoValue: 100,
      promoNote: '신규 개설 PRO 30일 무료체험',
      pendingRequest: null,
      updatedAt: nowIso
    };
  }
  if (choice === 'pro' || choice === 'business') {
    return {
      plan: 'starter',
      expiresAt: '',
      promoType: 'none',
      promoValue: 0,
      promoNote: '',
      pendingRequest: {
        plan: choice,
        months: 1,
        depositor: ownerName || '사장님',
        phone: phone || '',
        memo: '매장 개설 시 구독 신청',
        requestedAt: nowIso
      },
      updatedAt: nowIso
    };
  }
  return {
    plan: 'starter',
    expiresAt: '',
    promoType: 'none',
    promoValue: 0,
    promoNote: '',
    pendingRequest: null,
    updatedAt: nowIso
  };
}

// =========================================================================
// 전용 시작/로그인 페이지 (사장님 · 알바생 실제 카카오 OAuth 로그인)
// =========================================================================

export function openOnboardingPage(options = null) {
  tempBizLicenseDataUrl = null;
  pendingBossAuth = null;
  document.getElementById('ob-step-1')?.classList.remove('hidden');
  document.getElementById('ob-boss-login-panel')?.classList.add('hidden');
  document.getElementById('ob-step-2')?.classList.add('hidden');
  const ocrBox = document.getElementById('ob-ocr-status');
  if (ocrBox) { ocrBox.classList.add('hidden'); ocrBox.innerHTML = ''; }

  const isWorkerOnly = Boolean(
    options === true ||
    (options && typeof options === 'object' && options.workerOnly) ||
    getInviteCodeFromUrl()
  );

  const badgeEl = document.getElementById('ob-top-badge');
  const titleEl = document.getElementById('ob-main-title');
  const descEl = document.getElementById('ob-main-desc');
  const bossBtn = document.getElementById('btn-ob-boss-signup');
  const workerBtn = document.getElementById('btn-ob-worker-start');
  const featureEl = document.getElementById('ob-feature-list');
  const demoWrap = document.getElementById('ob-demo-wrap');

  if (isWorkerOnly) {
    if (badgeEl) badgeEl.textContent = '🙋‍♂️ 알바생 전용 · 다중 근무지 지원';
    if (titleEl) titleEl.textContent = '알바체크 PRO 알바생 로그인';
    if (descEl) {
      descEl.innerHTML = `<strong>카카오톡 간편 로그인</strong>으로 본인 인증 후<br/>내가 근무 중인 매장을 선택해 출퇴근을 기록하세요.`;
    }
    if (bossBtn) {
      bossBtn.classList.add('hidden');
      bossBtn.style.display = 'none';
    }
    if (demoWrap) {
      demoWrap.classList.add('hidden');
      demoWrap.style.display = 'none';
    }
    if (workerBtn) {
      workerBtn.className = 'w-full py-4 px-5 rounded-2xl bg-kakao-yellow hover:brightness-95 text-kakao-brown font-black text-sm sm:text-base shadow-md transition-all flex items-center justify-center gap-2';
      workerBtn.innerHTML = `<i class="fa-solid fa-comment text-lg"></i> 카카오톡으로 알바생 간편 로그인`;
    }
    if (featureEl) {
      featureEl.innerHTML = `
        <div>✅ 매장 반경 내 스마트폰 1초 GPS 출근·퇴근 체크</div>
        <div>✅ 내 근무 캘린더와 이번 주 주휴수당 달성 현황 실시간 확인</div>
        <div>✅ 월별 예상 실수령액과 법정 임금명세서·근로계약서 열람</div>
      `;
    }
  } else {
    if (badgeEl) badgeEl.textContent = '2026 근로기준법 · 주휴수당 · 4대보험';
    if (titleEl) titleEl.textContent = '알바체크 PRO 시작하기';
    if (descEl) {
      descEl.innerHTML = `<strong>카카오톡 간편 로그인</strong>으로 본인 인증 후<br/>내가 운영하거나 근무하는 매장을 선택해 바로 이용하세요.`;
    }
    if (bossBtn) {
      bossBtn.classList.remove('hidden');
      bossBtn.style.display = '';
    }
    if (demoWrap) {
      demoWrap.classList.remove('hidden');
      demoWrap.style.display = '';
    }
    if (workerBtn) {
      workerBtn.className = 'w-full py-3.5 px-5 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white font-black text-xs sm:text-sm transition-all flex items-center justify-center gap-2';
      workerBtn.innerHTML = `🙋‍♂️ 알바생 카카오톡 간편 로그인`;
    }
    if (featureEl) {
      featureEl.innerHTML = `
        <div>✅ GPS 반경 내 출퇴근 & 미협의 조기출근 자동 제한</div>
        <div>✅ 주 15시간 주휴수당·4대보험·임금명세서 원클릭</div>
        <div>✅ 업종별 필수서류(근로계약서·보건증) 자동 압축보관</div>
      `;
    }
  }

  const page = document.getElementById('onboarding-page');
  if (page) {
    page.classList.remove('hidden');
    page.scrollTop = 0;
  }
}

export function closeOnboardingPage() {
  document.getElementById('onboarding-page')?.classList.add('hidden');
}

/**
 * 사장님 카카오톡 간편 로그인 시작
 * - Supabase 연결 시 실제 카카오 OAuth가 미인증 상태이면 즉시 카카오 로그인 창으로 이동
 * - 이미 카카오 인증이 완료된 경우 연결된 매장 선택 또는 최초 1회 프로필 연결 표시
 */
export function openBossLoginPanel() {
  const cloudEnabled = isSupabaseConfigured() && Boolean(getSupabaseClient());
  const kakaoUser = getCurrentKakaoUser();

  if (cloudEnabled && !kakaoUser) {
    startKakaoOAuthLogin('boss');
    return;
  }

  document.getElementById('ob-step-1')?.classList.add('hidden');
  document.getElementById('ob-boss-login-panel')?.classList.remove('hidden');

  if (kakaoUser) {
    const boundStores = getBossOwnedStores(null, null, kakaoUser.id);
    const savedProf = loadSavedKakaoProfile(kakaoUser.id, 'boss');
    const resolvedName = savedProf?.ownerName || boundStores[0]?.storeGps?.ownerName || kakaoUser.nickname || '';
    const resolvedPhone = savedProf?.phone || boundStores[0]?.storeGps?.ownerPhone || boundStores[0]?.storeGps?.phone || kakaoUser.phone || '';

    if (boundStores.length > 0 || (resolvedName && normalizePhoneDigits(resolvedPhone).length >= 8)) {
      pendingBossAuth = {
        ownerName: resolvedName || '사장님',
        phone: resolvedPhone,
        authUserId: kakaoUser.id,
        kakaoNickname: kakaoUser.nickname,
        kakaoEmail: kakaoUser.email
      };
      renderBossOwnedStoresStep();
      return;
    }
  }

  renderBossKakaoOAuthBox();
  document.getElementById('ob-boss-auth-step')?.classList.remove('hidden');
  document.getElementById('ob-boss-stores-step')?.classList.add('hidden');

  const nameInput = document.getElementById('ob-boss-login-name');
  const phoneInput = document.getElementById('ob-boss-login-phone');
  if (nameInput) nameInput.value = pendingBossAuth?.ownerName || kakaoUser?.nickname || state.uiState.bossProfile?.ownerName || '';
  if (phoneInput) phoneInput.value = pendingBossAuth?.phone || kakaoUser?.phone || state.uiState.bossProfile?.phone || '';
}

export function closeBossLoginPanel() {
  document.getElementById('ob-boss-login-panel')?.classList.add('hidden');
  document.getElementById('ob-step-1')?.classList.remove('hidden');
}

export function backToBossKakaoAuth() {
  renderBossKakaoOAuthBox();
  document.getElementById('ob-boss-stores-step')?.classList.add('hidden');
  document.getElementById('ob-boss-auth-step')?.classList.remove('hidden');
}

function renderBossOwnedStoresStep() {
  if (!pendingBossAuth) return;
  const kakaoUser = getCurrentKakaoUser();
  const authId = pendingBossAuth.authUserId || kakaoUser?.id || null;
  const ownedStores = getBossOwnedStores(pendingBossAuth.ownerName, pendingBossAuth.phone, authId);

  const summaryEl = document.getElementById('ob-boss-auth-summary');
  if (summaryEl) {
    const kakaoBadge = kakaoUser ? '💬 카카오 인증 · ' : '👔 ';
    summaryEl.textContent = `${kakaoBadge}${pendingBossAuth.ownerName} 사장님${pendingBossAuth.phone ? ` (${pendingBossAuth.phone})` : ''}`;
  }

  const listEl = document.getElementById('ob-boss-store-list');
  if (listEl) {
    if (ownedStores.length === 0) {
      listEl.innerHTML = `
        <div class="p-4 rounded-2xl bg-slate-50 border-2 border-dashed border-slate-300 text-center space-y-1">
          <div class="text-xs font-black text-slate-700">등록된 운영 매장이 아직 없습니다.</div>
          <div class="text-[11px] font-semibold text-slate-500">아래 버튼을 눌러 내 첫 매장을 간편하게 생성해 보세요!</div>
        </div>
      `;
    } else {
      listEl.innerHTML = ownedStores.map(st => `
        <button type="button" onclick="loginAsBossStore('${st.id}')" class="w-full px-3.5 py-3 rounded-2xl border-2 border-slate-200 hover:border-brand-500 bg-white hover:bg-indigo-50/70 flex items-center justify-between text-left transition-all shadow-sm">
          <div class="min-w-0">
            <div class="text-sm font-black text-slate-900 truncate">🏪 ${st.storeGps?.name || st.id}</div>
            <div class="text-[11px] font-bold text-slate-500 truncate">${st.storeGps?.address || '주소 미등록'} · 직원 ${(st.employees || []).length}명</div>
          </div>
          <span class="text-xs font-black text-brand-700 shrink-0 ml-2">운영 입장 →</span>
        </button>
      `).join('');
    }
  }

  document.getElementById('ob-boss-auth-step')?.classList.add('hidden');
  document.getElementById('ob-boss-stores-step')?.classList.remove('hidden');
}

export function submitBossKakaoAuth(e) {
  e.preventDefault();
  const cloudEnabled = isSupabaseConfigured() && Boolean(getSupabaseClient());
  const kakaoUser = getCurrentKakaoUser();

  if (cloudEnabled && !kakaoUser) {
    startKakaoOAuthLogin('boss');
    return;
  }

  const nameEl = document.getElementById('ob-boss-login-name');
  const phoneEl = document.getElementById('ob-boss-login-phone');
  const ownerName = (nameEl?.value || '').trim();
  const phone = formatKoreanPhone(phoneEl?.value || '');
  if (phoneEl) phoneEl.value = phone;

  if (!ownerName || normalizePhoneDigits(phone).length < 8) {
    showToast('대표자 성명과 올바른 연락처 번호를 입력해 주세요.', 'warning');
    return;
  }

  const authUserId = kakaoUser?.id || null;
  pendingBossAuth = {
    ownerName,
    phone,
    authUserId,
    kakaoNickname: kakaoUser?.nickname || '',
    kakaoEmail: kakaoUser?.email || ''
  };

  if (authUserId) {
    saveKakaoProfile(authUserId, 'boss', { ownerName, phone });
  }

  renderBossOwnedStoresStep();
  const ownedCount = getBossOwnedStores(ownerName, phone, authUserId).length;
  showToast(
    ownedCount > 0
      ? `💬 카카오 계정 연결 완료! 운영 중인 매장 ${ownedCount}곳을 불러왔습니다.`
      : `💬 카카오 계정 연결 완료! 새 운영 매장을 생성해 시작해 보세요.`,
    'success'
  );
}

export function submitBossPhoneLogin(e) {
  submitBossKakaoAuth(e);
}

export function startNewStoreFromBossLogin() {
  const kakaoUser = getCurrentKakaoUser();
  if (pendingBossAuth || kakaoUser) {
    state.uiState.bossProfile = {
      ownerName: pendingBossAuth?.ownerName || kakaoUser?.nickname || '',
      phone: pendingBossAuth?.phone || kakaoUser?.phone || '',
      authUserId: pendingBossAuth?.authUserId || kakaoUser?.id || null,
      kakaoEmail: kakaoUser?.email || '',
      isDemo: false
    };
    try {
      localStorage.setItem(BOSS_SESSION_KEY, JSON.stringify(state.uiState.bossProfile));
    } catch (e) { /* ignore */ }
  }
  closeOnboardingPage();
  openStoreInfoModal(true);
}

export function loginAsBossStore(storeId, switchMode) {
  const target = state.rootData?.stores?.find(s => s.id === storeId);
  if (!target) return;

  const kakaoUser = getCurrentKakaoUser();
  const authUserId = pendingBossAuth?.authUserId || kakaoUser?.id || state.uiState.bossProfile?.authUserId || null;

  const bossProfile = pendingBossAuth
    ? {
        ownerName: pendingBossAuth.ownerName,
        phone: pendingBossAuth.phone,
        authUserId,
        kakaoEmail: kakaoUser?.email || '',
        isDemo: false
      }
    : (state.uiState.bossProfile || {
        ownerName: target.storeGps?.ownerName || kakaoUser?.nickname || '사장님',
        phone: target.storeGps?.ownerPhone || target.storeGps?.phone || kakaoUser?.phone || '',
        authUserId,
        kakaoEmail: kakaoUser?.email || '',
        isDemo: false
      });

  const allowed = getBossOwnedStores(bossProfile.ownerName, bossProfile.phone, bossProfile.authUserId);
  if (!bossProfile.isDemo && allowed.length > 0 && !allowed.some(s => s.id === target.id)) {
    showToast('운영 권한이 없는 매장에는 접근할 수 없습니다.', 'error');
    return;
  }

  // 최초 접속 시 카카오 고유 ID를 매장 소유권에 안전하게 영구 바인딩
  if (authUserId && !bossProfile.isDemo) {
    if (!target.storeGps) target.storeGps = {};
    if (!target.storeGps.ownerAuthId) {
      target.storeGps.ownerAuthId = authUserId;
    }
    if (kakaoUser?.email && !target.storeGps.ownerKakaoEmail) {
      target.storeGps.ownerKakaoEmail = kakaoUser.email;
    }
    saveKakaoProfile(authUserId, 'boss', {
      ownerName: bossProfile.ownerName,
      phone: bossProfile.phone
    });
  }

  localStorage.setItem(ONBOARDED_KEY, '1');
  try {
    localStorage.removeItem(WORKER_SESSION_KEY);
    localStorage.removeItem(WORKER_DEVICE_INVITE_KEY);
    localStorage.setItem(BOSS_SESSION_KEY, JSON.stringify(bossProfile));
  } catch (e) { /* ignore */ }

  state.uiState.bossProfile = bossProfile;
  state.uiState.workerProfile = null;
  state.rootData.activeStoreId = target.id;
  state.uiState.authRole = 'boss';
  syncCurrentStoreRef();
  saveData();
  closeOnboardingPage();
  closeAuthGateModal();
  if (typeof switchMode === 'function') switchMode('boss');
  showToast(`👔 [${target.storeGps?.name}] 사장님 계정으로 로그인되었습니다.`, 'success');
}

export function startBossKakaoSignup() {
  openBossLoginPanel();
}

export function backToOnboardingStep1() {
  document.getElementById('ob-step-2')?.classList.add('hidden');
  document.getElementById('ob-boss-login-panel')?.classList.add('hidden');
  document.getElementById('ob-step-1')?.classList.remove('hidden');
}

export function submitOnboardingStoreCreate(e, switchMode) {
  e.preventDefault();
  const phoneEl = document.getElementById('ob-phone');
  const phoneErr = document.getElementById('ob-phone-error');
  const phone = formatKoreanPhone(phoneEl?.value || '');
  if (phoneEl) phoneEl.value = phone;

  if (normalizePhoneDigits(phone).length < 8) {
    if (phoneErr) phoneErr.classList.remove('hidden');
    if (phoneEl) {
      phoneEl.classList.add('border-rose-500', 'bg-rose-50');
      phoneEl.focus();
    }
    showToast('휴대폰 번호를 정확히 입력해 주세요.', 'warning');
    return;
  }

  const kakaoUser = getCurrentKakaoUser();
  const authUserId = kakaoUser?.id || state.uiState.bossProfile?.authUserId || null;
  const ownerName = document.getElementById('ob-owner')?.value.trim() || '사장님';
  const storeName = document.getElementById('ob-store-name')?.value.trim() || '새 매장';
  const bizType = document.getElementById('ob-biz-type')?.value || 'food';
  const workplaceSize = document.getElementById('ob-size')?.value || 'under5';
  const bizNumber = document.getElementById('ob-bizno')?.value.trim() || '';
  const address = document.getElementById('ob-address')?.value.trim() || '';
  const planChoice = document.getElementById('ob-plan')?.value || 'pro_trial';

  const randCode = 'SHOP-' + Math.floor(1000 + Math.random() * 9000);
  const newStoreId = 'store-' + Date.now();
  const initialSub = buildInitialSubscriptionFromChoice(planChoice, ownerName, phone);

  state.rootData.stores.push({
    id: newStoreId,
    inviteCode: randCode,
    workplaceSize,
    storeGps: {
      name: storeName,
      bizType,
      ownerName,
      ownerPhone: phone,
      ownerAuthId: authUserId,
      ownerKakaoEmail: kakaoUser?.email || '',
      bizNumber,
      phone,
      address,
      lat: 37.444916,
      lng: 127.138868,
      radius: 100,
      bizLicenseImg: tempBizLicenseDataUrl || null
    },
    subscription: initialSub,
    employees: [],
    attendances: [],
    activeShifts: {}
  });

  const bossProfile = {
    ownerName,
    phone,
    authUserId,
    kakaoEmail: kakaoUser?.email || '',
    isDemo: false
  };
  if (authUserId) saveKakaoProfile(authUserId, 'boss', { ownerName, phone });

  state.uiState.bossProfile = bossProfile;
  state.uiState.workerProfile = null;
  state.uiState.authRole = 'boss';
  state.rootData.activeStoreId = newStoreId;

  localStorage.setItem(ONBOARDED_KEY, '1');
  try {
    localStorage.removeItem(WORKER_SESSION_KEY);
    localStorage.setItem(BOSS_SESSION_KEY, JSON.stringify(bossProfile));
  } catch (err) { /* ignore */ }

  syncCurrentStoreRef();
  saveData();
  closeOnboardingPage();
  if (typeof switchMode === 'function') switchMode('boss');
  showToast(`🎉 [${storeName}] 매장이 개설되었습니다! (초대코드: ${randCode})`, 'success');
}

export function enterDemoAsBoss(switchMode) {
  const demoProfile = { ownerName: '김사장', phone: '031-752-8890', isDemo: true };
  localStorage.setItem(ONBOARDED_KEY, '1');
  try {
    localStorage.removeItem(WORKER_SESSION_KEY);
    localStorage.removeItem(WORKER_DEVICE_INVITE_KEY);
    localStorage.setItem(BOSS_SESSION_KEY, JSON.stringify(demoProfile));
  } catch (e) { /* ignore */ }
  state.uiState.bossProfile = demoProfile;
  state.uiState.workerProfile = null;
  state.uiState.authRole = 'boss';
  state.rootData.activeStoreId = state.rootData?.stores?.[0]?.id || 'store-1';
  syncCurrentStoreRef();
  closeOnboardingPage();
  if (typeof switchMode === 'function') switchMode('boss');
  showToast('👀 샘플 매장(케어카페 성남점) 체험 모드로 입장했습니다.', 'info');
}

export function shouldShowOnboardingOnBoot() {
  return !localStorage.getItem(ONBOARDED_KEY);
}

let lastLogoutAt = 0;

export async function logoutUser() {
  const now = Date.now();
  if (now - lastLogoutAt < 500) return;
  lastLogoutAt = now;

  const wasWorker = state.uiState.authRole === 'worker';

  // 실제 Supabase Kakao OAuth 세션도 함께 로그아웃 처리
  const supabase = getSupabaseClient();
  if (supabase) {
    try {
      await supabase.auth.signOut();
    } catch (e) {
      console.warn('Supabase signOut error:', e);
    }
  }

  try {
    localStorage.removeItem(ONBOARDED_KEY);
    localStorage.removeItem(WORKER_SESSION_KEY);
    localStorage.removeItem(BOSS_SESSION_KEY);
    localStorage.removeItem(WORKER_DEVICE_INVITE_KEY);
    clearPendingKakaoIntent();
  } catch (e) {
    console.warn('localStorage remove error:', e);
  }

  pendingBossAuth = null;
  pendingWorkerAuth = null;
  pendingInviteTargetStoreId = null;
  state.uiState.kakaoAuthUser = null;
  state.uiState.bossProfile = null;
  state.uiState.workerProfile = null;

  closeAuthGateModal();
  closeMobileMoreDrawer();
  closeBossSignupWizard();
  document.getElementById('invite-signup-modal')?.classList.add('hidden');
  document.getElementById('store-gps-modal')?.classList.add('hidden');
  closeBossSubRequestModal();
  closePlanGuideModal();
  document.getElementById('worker-blocked-screen')?.classList.add('hidden');
  document.getElementById('admin-inspect-banner')?.classList.add('hidden');

  if (window.history?.replaceState && window.location.search) {
    window.history.replaceState({}, document.title, window.location.pathname);
  }

  state.uiState.authRole = 'guest';
  openOnboardingPage({ workerOnly: wasWorker });
  window.scrollTo({ top: 0, behavior: 'instant' });
  showToast('🚪 카카오 로그아웃이 완료되었습니다. 다시 로그인해 주세요.', 'info');
}

// =========================================================================
// 사장님 구독 신청 및 요금제·서비스 비교 모달
// =========================================================================

export function openBossSubRequestModal() {
  if (!state.appData) return;
  const sub = getStoreSubscription(state.appData);
  const g = state.appData.storeGps || {};

  const noticeEl = document.getElementById('bsr-pending-notice');
  if (noticeEl) {
    if (sub.pendingRequest) {
      const req = sub.pendingRequest;
      noticeEl.classList.remove('hidden');
      noticeEl.innerHTML = `
        <div class="flex items-center justify-between gap-2">
          <span>⏳ <strong>${String(req.plan || '').toUpperCase()} (${req.months || 1}개월)</strong> 신청 검토 중</span>
          <button type="button" onclick="cancelBossSubRequest()" class="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-black">신청 취소</button>
        </div>
        <div class="text-[11px] text-amber-900">입금자: ${req.depositor || '-'} · 연락처: ${req.phone || '-'}</div>
      `;
    } else {
      noticeEl.classList.add('hidden');
      noticeEl.innerHTML = '';
    }
  }

  const planEl = document.getElementById('bsr-plan');
  const monthsEl = document.getElementById('bsr-months');
  const depEl = document.getElementById('bsr-depositor');
  const phoneEl = document.getElementById('bsr-phone');
  const memoEl = document.getElementById('bsr-memo');

  if (planEl) planEl.value = sub.pendingRequest?.plan || (sub.plan === 'business' ? 'business' : 'pro');
  if (monthsEl) monthsEl.value = String(sub.pendingRequest?.months || 1);
  if (depEl) depEl.value = sub.pendingRequest?.depositor || g.ownerName || '';
  if (phoneEl) phoneEl.value = sub.pendingRequest?.phone || g.ownerPhone || g.phone || '';
  if (memoEl) memoEl.value = sub.pendingRequest?.memo || '';

  updateBossSubRequestPreview();
  document.getElementById('boss-sub-request-modal')?.classList.remove('hidden');
}

export function closeBossSubRequestModal() {
  document.getElementById('boss-sub-request-modal')?.classList.add('hidden');
}

export function updateBossSubRequestPreview() {
  const plan = document.getElementById('bsr-plan')?.value || 'pro';
  const months = Number(document.getElementById('bsr-months')?.value) || 1;
  const monthsWrap = document.getElementById('bsr-months-wrap');
  if (monthsWrap) monthsWrap.classList.toggle('hidden', plan === 'starter');

  const unitPrice = plan === 'business' ? 24900 : plan === 'pro' ? 9900 : 0;
  const totalPrice = unitPrice * months;
  const box = document.getElementById('bsr-summary-box');
  if (!box) return;

  if (plan === 'starter') {
    box.innerHTML = `
      <div class="font-black text-emerald-300">Starter 무료 플랜 전환 신청</div>
      <div class="text-slate-300">관리자 승인 즉시 월 0원 무료 플랜으로 전환됩니다.</div>
    `;
  } else {
    box.innerHTML = `
      <div class="flex items-center justify-between">
        <span class="text-slate-400 font-bold">신청 플랜 · 기간</span>
        <span class="font-black text-white">${plan.toUpperCase()} · ${months}개월</span>
      </div>
      <div class="flex items-center justify-between pt-1 border-t border-slate-700">
        <span class="font-black text-amber-300">예상 결제 금액</span>
        <span class="text-base font-black text-emerald-400 tabular-nums">${fmtWon(totalPrice)}</span>
      </div>
      <div class="text-[11px] text-slate-400">신청 접수 후 관리자 확인 시 즉시 등급 및 만료일이 반영됩니다.</div>
    `;
  }
}

export function submitBossSubRequest(e, renderAll) {
  e.preventDefault();
  if (!state.appData) return;
  const plan = document.getElementById('bsr-plan')?.value || 'pro';
  const months = plan === 'starter' ? 0 : (Number(document.getElementById('bsr-months')?.value) || 1);
  const depositor = document.getElementById('bsr-depositor')?.value.trim() || '';
  const phone = formatKoreanPhone(document.getElementById('bsr-phone')?.value || '');
  const memo = document.getElementById('bsr-memo')?.value.trim() || '';

  const curSub = getStoreSubscription(state.appData);
  state.appData.subscription = {
    ...curSub,
    pendingRequest: {
      plan,
      months,
      depositor,
      phone,
      memo,
      requestedAt: new Date().toISOString()
    },
    updatedAt: new Date().toISOString()
  };

  saveData();
  closeBossSubRequestModal();
  if (typeof renderAll === 'function') renderAll();
  showToast(`📩 [${plan.toUpperCase()}] 구독 신청이 접수되었습니다!`, 'success');
}

export function cancelBossSubRequest(renderAll) {
  if (!state.appData) return;
  const curSub = getStoreSubscription(state.appData);
  state.appData.subscription = {
    ...curSub,
    pendingRequest: null,
    updatedAt: new Date().toISOString()
  };
  saveData();
  closeBossSubRequestModal();
  if (typeof renderAll === 'function') renderAll();
  showToast('구독 신청이 취소되었습니다.', 'info');
}

export function openPlanGuideModal(context = 'store_create') {
  planGuideContext = context;
  const trialBtn = document.getElementById('btn-guide-pro-trial');
  if (trialBtn) {
    trialBtn.classList.toggle('hidden', context === 'request');
  }
  document.getElementById('plan-guide-modal')?.classList.remove('hidden');
}

export function closePlanGuideModal() {
  document.getElementById('plan-guide-modal')?.classList.add('hidden');
}

export function selectPlanFromGuide(planChoice) {
  if (planGuideContext === 'onboarding') {
    const sel = document.getElementById('ob-plan');
    if (sel) sel.value = planChoice;
  } else if (planGuideContext === 'request') {
    const reqModal = document.getElementById('boss-sub-request-modal');
    if (reqModal && reqModal.classList.contains('hidden')) {
      openBossSubRequestModal();
    }
    const sel = document.getElementById('bsr-plan');
    if (sel) sel.value = planChoice === 'pro_trial' ? 'pro' : planChoice;
    updateBossSubRequestPreview();
  } else {
    const sel = document.getElementById('sg-plan');
    if (sel) sel.value = planChoice;
  }
  closePlanGuideModal();
  showToast('✅ 선택한 요금제가 적용되었습니다.', 'success');
}

// =========================================================================
// 모바일 전체메뉴 & 사장님 계정전환 게이트 모달
// =========================================================================

export function openMobileMoreDrawer() {
  if (!(state.uiState.authRole === 'boss' && state.uiState.mode === 'boss')) {
    return;
  }
  if (state.appData) {
    const g = state.appData.storeGps || {};
    const sub = document.getElementById('drawer-store-subtitle');
    if (sub) {
      sub.textContent = `${g.name || ''} · 초대코드 ${state.appData.inviteCode}${g.bizNumber ? ` · 사업자 ${g.bizNumber}` : ''}`;
    }
  }
  document.getElementById('mobile-more-drawer')?.classList.remove('hidden');
}

export function closeMobileMoreDrawer() {
  document.getElementById('mobile-more-drawer')?.classList.add('hidden');
}

export function openAuthGateModal() {
  const listEl = document.getElementById('auth-worker-list');
  if (!listEl || !state.rootData) return;

  const ownedStores = getBossOwnedStores();
  const visibleStores = ownedStores.length > 0 ? ownedStores : (state.appData ? [state.appData] : []);

  let html = '';
  visibleStores.forEach(store => {
    html += `<div class="text-[11px] font-black text-brand-700 pt-1">🏪 ${store.storeGps.name} (코드: ${store.inviteCode})</div>`;
    html += (store.employees || []).map(emp => {
      const col = getEmpColor(emp);
      const disp = getEmpDisplayInfo(emp, store.employees);
      const isCurrent = state.uiState.authRole === 'worker' && state.uiState.authStoreId === store.id && state.uiState.authWorkerId === emp.id;
      const isBlocked = Boolean(emp.accessBlocked);
      return `
        <button onclick="loginAsWorker('${store.id}', ${emp.id})" class="w-full p-2.5 rounded-2xl border-2 ${isCurrent ? 'border-emerald-600 bg-emerald-50' : isBlocked ? 'border-slate-200 bg-slate-50' : 'border-slate-200 hover:border-brand-400 bg-white'} text-left transition-all flex items-center justify-between">
          <div class="flex items-center gap-2.5">
            <div class="w-8 h-8 rounded-xl ${col.bg} ${col.text} font-black text-xs flex items-center justify-center border ${col.border} shrink-0">${disp.avatarText}</div>
            <div>
              <div class="font-black text-slate-900 text-xs">${disp.uniqueName} <span class="text-[11px] font-bold text-slate-500">(${emp.role})</span></div>
              <div class="text-[10px] font-semibold text-slate-500">${store.storeGps.name} ${isBlocked ? '· 근무 종료' : '소속'}</div>
            </div>
          </div>
          <span class="text-xs font-extrabold ${isBlocked ? 'text-slate-500' : isCurrent ? 'text-emerald-700' : 'text-brand-600'}">${isBlocked ? '근무종료' : isCurrent ? '접속중' : '로그인 →'}</span>
        </button>
      `;
    }).join('');
  });

  listEl.innerHTML = html || `<div class="py-4 text-center text-xs font-bold text-slate-400">등록된 직원이 없습니다.</div>`;
  document.getElementById('auth-gate-modal')?.classList.remove('hidden');
}

export function closeAuthGateModal() {
  document.getElementById('auth-gate-modal')?.classList.add('hidden');
}

export function loginAsBoss(switchMode) {
  localStorage.setItem(ONBOARDED_KEY, '1');
  try {
    localStorage.removeItem(WORKER_SESSION_KEY);
    localStorage.removeItem(WORKER_DEVICE_INVITE_KEY);
  } catch (e) { /* ignore */ }
  state.uiState.authRole = 'boss';
  syncCurrentStoreRef();
  closeAuthGateModal();
  closeOnboardingPage();
  if (typeof switchMode === 'function') switchMode('boss');
  showToast('👔 사장님 계정으로 접속되었습니다.', 'success');
}

export function loginAsWorker(storeId, empId, switchMode) {
  const targetStore = state.rootData.stores.find(s => s.id === storeId);
  const emp = targetStore?.employees.find(e => Number(e.id) === Number(empId));
  if (!targetStore || !emp) return;

  const kakaoUser = getCurrentKakaoUser();
  const authUserId = pendingWorkerAuth?.authUserId || kakaoUser?.id || state.uiState.workerProfile?.authUserId || null;
  const workerProfile = {
    name: pendingWorkerAuth?.name || emp.name,
    phone: pendingWorkerAuth?.phone || emp.phone || '',
    authUserId
  };

  // 실제 카카오 인증으로 로그인한 경우 해당 직원 ID에 카카오 user.id 영구 바인딩
  if (authUserId) {
    if (!targetStore.storeGps) targetStore.storeGps = {};
    const prevMap = targetStore.storeGps.workerAuthMap || {};
    if (prevMap[String(emp.id)] !== authUserId) {
      targetStore.storeGps.workerAuthMap = { ...prevMap, [String(emp.id)]: authUserId };
      saveData();
    }
    saveKakaoProfile(authUserId, 'worker', { name: workerProfile.name, phone: workerProfile.phone });
  }

  localStorage.setItem(ONBOARDED_KEY, '1');
  try {
    localStorage.removeItem(BOSS_SESSION_KEY);
    localStorage.setItem(WORKER_SESSION_KEY, JSON.stringify({
      storeId: targetStore.id,
      empId: emp.id,
      name: workerProfile.name,
      phone: workerProfile.phone,
      authUserId
    }));
  } catch (e) { /* ignore */ }

  state.uiState.bossProfile = null;
  state.uiState.workerProfile = workerProfile;
  state.uiState.authRole = 'worker';
  state.uiState.authStoreId = targetStore.id;
  state.uiState.authWorkerId = emp.id;
  state.uiState.selectedWorkerId = emp.id;
  syncCurrentStoreRef();
  closeAuthGateModal();
  closeOnboardingPage();
  document.getElementById('invite-signup-modal')?.classList.add('hidden');
  if (typeof switchMode === 'function') switchMode('worker');
  if (emp.accessBlocked) {
    showToast(`💐 [${targetStore.storeGps.name}] 근무가 종료된 매장입니다. 그동안 수고 많으셨습니다.`, 'info');
  } else {
    showToast(`🙋‍♂️ [${targetStore.storeGps.name}] ${emp.name}님 전용 화면입니다.`, 'success');
  }
}

export function switchWorkerEmployedStore(storeId, switchMode) {
  if (state.uiState.authRole !== 'worker') return;
  const employed = getWorkerEmployedStores();
  const target = employed.find(item => item.store.id === storeId);
  if (!target) {
    showToast('근무 중인 매장이 아니어서 전환할 수 없습니다.', 'warning');
    return;
  }
  loginAsWorker(target.store.id, target.emp.id, switchMode);
}

// =========================================================================
// 사장님 회원가입 위자드 (매장 생성 모달로 통합 연결)
// =========================================================================

export function openBossSignupWizard() {
  closeAuthGateModal();
  openStoreInfoModal(true);
}

export function closeBossSignupWizard() {
  document.getElementById('boss-signup-modal')?.classList.add('hidden');
}

export function submitBossSignupAndCreateStore(e, switchMode) {
  e.preventDefault();
  submitOnboardingStoreCreate(e, switchMode);
}

// =========================================================================
// 알바생 카카오 간편 로그인 · 내 근무 매장 선택 · 초대 합류 모달
// =========================================================================

export function getInviteCodeFromUrl() {
  try {
    const params = new URLSearchParams(window.location.search);
    const code = (params.get('store') || '').trim().toUpperCase();
    return code || null;
  } catch (e) {
    return null;
  }
}

export function findStoreByInviteCode(code) {
  if (!code || !state.rootData?.stores) return null;
  const upper = String(code).trim().toUpperCase();
  return state.rootData.stores.find(s => String(s.inviteCode || '').trim().toUpperCase() === upper) || null;
}

export function openInviteSignupModal(inviteCodeOverride = null, options = {}) {
  const urlCode = inviteCodeOverride || getInviteCodeFromUrl();
  const cloudEnabled = isSupabaseConfigured() && Boolean(getSupabaseClient());
  const kakaoUser = getCurrentKakaoUser();

  // 초대링크 없이 온보딩 버튼에서 직접 알바생 로그인을 눌렀고, 아직 카카오 미인증이면 바로 카카오 OAuth 이동
  if (!urlCode && !options.skipAutoOAuth && cloudEnabled && !kakaoUser) {
    startKakaoOAuthLogin('worker');
    return;
  }

  closeAuthGateModal();
  closeOnboardingPage();

  const matchedStore = findStoreByInviteCode(urlCode);
  pendingInviteTargetStoreId = matchedStore ? matchedStore.id : null;

  const banner = document.getElementById('inv-url-invite-banner');
  if (banner) {
    if (matchedStore) {
      banner.classList.remove('hidden');
      document.getElementById('inv-url-code-badge').textContent = matchedStore.inviteCode;
      document.getElementById('inv-url-store-name').textContent = matchedStore.storeGps?.name || matchedStore.id;
    } else if (urlCode) {
      banner.classList.remove('hidden');
      document.getElementById('inv-url-code-badge').textContent = urlCode;
      document.getElementById('inv-url-store-name').textContent = '초대 매장 정보를 불러오는 중...';
    } else {
      banner.classList.add('hidden');
    }
  }

  const bankEl = document.getElementById('inv-bank');
  const accEl = document.getElementById('inv-account');
  const manualCodeEl = document.getElementById('inv-manual-code-input');
  if (bankEl) bankEl.value = '';
  if (accEl) accEl.value = '';
  if (manualCodeEl) manualCodeEl.value = '';

  // 이미 카카오 인증이 완료되었고 근무 매장 또는 저장된 프로필이 있으면 곧바로 매장 선택 단계로 이동
  if (kakaoUser) {
    const boundWorkers = getWorkerEmployedStores(null, null, kakaoUser.id);
    const savedProf = loadSavedKakaoProfile(kakaoUser.id, 'worker');
    const resolvedName = savedProf?.name || boundWorkers[0]?.emp?.name || kakaoUser.nickname || '';
    const resolvedPhone = savedProf?.phone || boundWorkers[0]?.emp?.phone || kakaoUser.phone || '';

    if (boundWorkers.length > 0 || (resolvedName && normalizePhoneDigits(resolvedPhone).length >= 8)) {
      pendingWorkerAuth = {
        name: resolvedName || '알바생',
        phone: resolvedPhone,
        authUserId: kakaoUser.id,
        kakaoNickname: kakaoUser.nickname,
        kakaoEmail: kakaoUser.email
      };
      document.getElementById('invite-signup-modal')?.classList.remove('hidden');
      renderWorkerEmployedStoresStep();
      return;
    }
  }

  renderWorkerKakaoOAuthBox();
  document.getElementById('inv-step-kakao-auth')?.classList.remove('hidden');
  document.getElementById('inv-step-store-select')?.classList.add('hidden');

  const nameEl = document.getElementById('inv-auth-name');
  const phoneEl = document.getElementById('inv-auth-phone');
  if (nameEl) nameEl.value = pendingWorkerAuth?.name || kakaoUser?.nickname || state.uiState.workerProfile?.name || '';
  if (phoneEl) phoneEl.value = pendingWorkerAuth?.phone || kakaoUser?.phone || state.uiState.workerProfile?.phone || '';

  document.getElementById('invite-signup-modal')?.classList.remove('hidden');
}

export function closeInviteSignupModal() {
  document.getElementById('invite-signup-modal')?.classList.add('hidden');
  if (state.uiState.authRole === 'guest') {
    openOnboardingPage({ workerOnly: Boolean(getInviteCodeFromUrl()) });
  }
}

export function backToWorkerKakaoAuth() {
  renderWorkerKakaoOAuthBox();
  document.getElementById('inv-step-store-select')?.classList.add('hidden');
  document.getElementById('inv-step-kakao-auth')?.classList.remove('hidden');
}

function renderWorkerEmployedStoresStep() {
  if (!pendingWorkerAuth) return;

  const kakaoUser = getCurrentKakaoUser();
  const authId = pendingWorkerAuth.authUserId || kakaoUser?.id || null;

  const summaryEl = document.getElementById('inv-worker-auth-summary');
  if (summaryEl) {
    const badge = kakaoUser ? '💬 카카오 인증 · ' : '🙋‍♂️ ';
    summaryEl.textContent = `${badge}${pendingWorkerAuth.name}님${pendingWorkerAuth.phone ? ` (${pendingWorkerAuth.phone})` : ''}`;
  }

  const employedList = getWorkerEmployedStores(pendingWorkerAuth.name, pendingWorkerAuth.phone, authId);
  const listEl = document.getElementById('inv-my-stores-list');

  if (listEl) {
    if (employedList.length === 0) {
      listEl.innerHTML = `
        <div class="p-4 rounded-2xl bg-slate-50 border-2 border-dashed border-slate-300 text-center space-y-1">
          <div class="text-xs font-black text-slate-700">현재 근무 등록된 매장이 없습니다.</div>
          <div class="text-[11px] font-semibold text-slate-500">초대링크로 합류하거나 아래에 매장 초대코드를 입력해 주세요.</div>
        </div>
      `;
    } else {
      listEl.innerHTML = employedList.map(({ store, emp }) => {
        const isBlocked = Boolean(emp.accessBlocked);
        return `
          <button type="button" onclick="loginAsWorker('${store.id}', ${emp.id})" class="w-full px-3.5 py-3 rounded-2xl border-2 ${isBlocked ? 'border-slate-200 bg-slate-50' : 'border-emerald-200 hover:border-emerald-500 bg-white hover:bg-emerald-50/50'} flex items-center justify-between text-left transition-all shadow-sm">
            <div class="min-w-0">
              <div class="flex items-center gap-1.5">
                <span class="text-sm font-black text-slate-900 truncate">🏪 ${store.storeGps?.name || store.id}</span>
                ${isBlocked ? `<span class="px-1.5 py-0.5 rounded bg-slate-200 text-slate-600 text-[10px] font-black shrink-0">근무종료</span>` : ''}
              </div>
              <div class="text-[11px] font-bold text-slate-500 truncate">${emp.role || '스태프'} · 계약 ${emp.scheduledStart || '17:00'}~${emp.scheduledEnd || '22:00'}</div>
            </div>
            <span class="text-xs font-black ${isBlocked ? 'text-slate-500' : 'text-emerald-700'} shrink-0 ml-2">${isBlocked ? '확인 →' : '출근·로그인 →'}</span>
          </button>
        `;
      }).join('');
    }
  }

  const joinBox = document.getElementById('inv-join-new-store-box');
  const joinInfo = document.getElementById('inv-join-store-info');
  const joinBtn = document.getElementById('btn-inv-join-submit');
  const targetStore = pendingInviteTargetStoreId
    ? state.rootData?.stores?.find(s => s.id === pendingInviteTargetStoreId)
    : null;
  const alreadyInTarget = targetStore && employedList.some(x => x.store.id === targetStore.id);

  if (joinBox && joinInfo) {
    if (targetStore && !alreadyInTarget) {
      joinBox.classList.remove('hidden');
      joinInfo.innerHTML = `
        <div class="text-sm font-black text-emerald-950">🏪 ${targetStore.storeGps?.name} <span class="text-[11px] font-bold text-emerald-700">(${targetStore.inviteCode})</span></div>
        <div>• 대표자: ${targetStore.storeGps?.ownerName || '사장님'} · 허용 반경 ${targetStore.storeGps?.radius || 100}m</div>
        <div>• 주소: ${targetStore.storeGps?.address || '-'}</div>
      `;
      if (joinBtn) joinBtn.textContent = `✅ [${targetStore.storeGps?.name}] 합류하고 로그인 →`;
    } else {
      joinBox.classList.add('hidden');
    }
  }

  document.getElementById('inv-step-kakao-auth')?.classList.add('hidden');
  document.getElementById('inv-step-store-select')?.classList.remove('hidden');
}

export function submitWorkerKakaoAuth(e) {
  e.preventDefault();
  const cloudEnabled = isSupabaseConfigured() && Boolean(getSupabaseClient());
  const kakaoUser = getCurrentKakaoUser();

  if (cloudEnabled && !kakaoUser) {
    startKakaoOAuthLogin('worker');
    return;
  }

  const nameEl = document.getElementById('inv-auth-name');
  const phoneEl = document.getElementById('inv-auth-phone');
  const name = (nameEl?.value || '').trim();
  const phone = formatKoreanPhone(phoneEl?.value || '');
  if (phoneEl) phoneEl.value = phone;

  if (!name || normalizePhoneDigits(phone).length < 8) {
    showToast('성명과 올바른 휴대폰 번호를 입력해 주세요.', 'warning');
    return;
  }

  const authUserId = kakaoUser?.id || null;
  pendingWorkerAuth = {
    name,
    phone,
    authUserId,
    kakaoNickname: kakaoUser?.nickname || '',
    kakaoEmail: kakaoUser?.email || ''
  };

  if (authUserId) {
    saveKakaoProfile(authUserId, 'worker', { name, phone });
  }

  const urlCode = getInviteCodeFromUrl();
  if (urlCode && !pendingInviteTargetStoreId) {
    const matched = findStoreByInviteCode(urlCode);
    if (matched) pendingInviteTargetStoreId = matched.id;
  }

  renderWorkerEmployedStoresStep();
  const cnt = getWorkerEmployedStores(name, phone, authUserId).length;
  showToast(
    cnt > 0
      ? `💬 카카오 계정 연결 완료! 근무 중인 매장 ${cnt}곳을 불러왔습니다.`
      : `💬 카카오 계정 연결 완료! 초대받은 매장에 합류해 주세요.`,
    'success'
  );
}

export function lookupInviteCodeForWorker() {
  const inputEl = document.getElementById('inv-manual-code-input');
  const code = (inputEl?.value || '').trim().toUpperCase();
  if (!code) {
    showToast('매장 초대코드를 입력해 주세요.', 'warning');
    return;
  }
  const matched = findStoreByInviteCode(code);
  if (!matched) {
    showToast(`초대코드 [${code}]에 해당하는 매장을 찾을 수 없습니다.`, 'warning');
    return;
  }
  pendingInviteTargetStoreId = matched.id;
  renderWorkerEmployedStoresStep();
  const employed = getWorkerEmployedStores(
    pendingWorkerAuth?.name,
    pendingWorkerAuth?.phone,
    pendingWorkerAuth?.authUserId
  );
  if (employed.some(x => x.store.id === matched.id)) {
    showToast(`이미 [${matched.storeGps?.name}]에 등록되어 있습니다. 위 목록에서 선택해 주세요.`, 'info');
  } else {
    showToast(`✅ [${matched.storeGps?.name}] 매장이 확인되었습니다. 합류 버튼을 눌러 시작하세요!`, 'success');
  }
}

export function updateInviteStoreCard() {
  // 하위 호환용 no-op
}

export function submitInviteSignup(e, switchMode) {
  e.preventDefault();
  if (!pendingWorkerAuth) {
    showToast('먼저 카카오톡 간편 로그인을 완료해 주세요.', 'warning');
    return;
  }
  const st = state.rootData.stores.find(s => s.id === pendingInviteTargetStoreId);
  if (!st) {
    showToast('합류할 초대 매장 정보를 찾을 수 없습니다.', 'warning');
    return;
  }

  const name = pendingWorkerAuth.name;
  const phone = pendingWorkerAuth.phone;
  const phoneDigits = normalizePhoneDigits(phone);
  const authUserId = pendingWorkerAuth.authUserId || getCurrentKakaoUser()?.id || null;
  const bank = document.getElementById('inv-bank')?.value.trim() || '';
  const account = document.getElementById('inv-account')?.value.trim() || '';
  const authMap = st.storeGps?.workerAuthMap || {};

  let emp = (st.employees || []).find(x => {
    if (authUserId && authMap[String(x.id)] === authUserId) return true;
    const xDigits = normalizePhoneDigits(x.phone);
    if (xDigits.length >= 8 && phoneDigits.length >= 8) return xDigits === phoneDigits;
    return (x.name || '').trim() === name && xDigits.length < 8;
  });

  if (emp) {
    if (emp.accessBlocked) {
      document.getElementById('invite-signup-modal')?.classList.add('hidden');
      loginAsWorker(st.id, emp.id, switchMode);
      return;
    }
    if (phone) emp.phone = phone;
    if (bank) emp.bank = bank;
    if (account) emp.account = account;
  } else {
    emp = {
      id: Date.now(),
      name,
      role: '신규 스태프 (카톡 초대가입)',
      phone,
      hireDate: TODAY_STR,
      scheduledStart: '17:00',
      scheduledEnd: '22:00',
      weeklyContractHours: 14,
      hourlyWage: LEGAL_MIN_WAGE_2026,
      taxType: '4ins',
      bank,
      account,
      emergency: '',
      memo: '카카오톡 초대링크 간편가입',
      colorIdx: st.employees.length % EMP_COLORS.length,
      paidDec: false,
      accessBlocked: false,
      contracts: []
    };
    st.employees.push(emp);
  }

  if (authUserId) {
    if (!st.storeGps) st.storeGps = {};
    st.storeGps.workerAuthMap = { ...(st.storeGps.workerAuthMap || {}), [String(emp.id)]: authUserId };
  }

  saveData();
  pendingInviteTargetStoreId = null;
  document.getElementById('invite-signup-modal')?.classList.add('hidden');
  loginAsWorker(st.id, emp.id, switchMode);
  showToast(`🎉 [${st.storeGps.name}] 신규 근무 매장 합류 완료!`, 'success');
}

// =========================================================================
// 카톡 초대링크 전송 & 알바생 소속 매장 정보 확인 모달
// =========================================================================

export function openInviteShareModal() {
  if (!state.appData) return;
  const baseUrl = window.location.protocol.startsWith('http')
    ? `${window.location.origin}${window.location.pathname}`
    : 'https://albacheckpro.kr/';
  const inviteUrl = `${baseUrl}?store=${encodeURIComponent(state.appData.inviteCode)}`;
  document.getElementById('invite-share-text').value =
`[알바체크 PRO] ${state.appData.storeGps.name} 직원 초대 안내
안녕하세요! ${state.appData.storeGps.name}입니다.
아래 전용 링크를 눌러 카카오톡 간편 로그인 후 출퇴근 체크 및 급여명세서를 확인해 주세요.

▶ 매장 전용 접속 링크: ${inviteUrl}
▶ 매장 초대코드: ${state.appData.inviteCode}`;
  document.getElementById('invite-share-modal')?.classList.remove('hidden');
}

export function closeInviteShareModal() {
  document.getElementById('invite-share-modal')?.classList.add('hidden');
}

export function copyFormattedInviteMessage() {
  const ta = document.getElementById('invite-share-text');
  if (!ta) return;
  ta.select();
  try {
    document.execCommand('copy');
    showToast('📋 카톡 초대 안내문과 링크가 복사되었습니다! 카톡 대화창에 붙여넣기 하세요.', 'success');
  } catch (e) {
    showToast('초대 링크가 준비되었습니다.', 'info');
  }
  closeInviteShareModal();
}

export function openWorkerMyStoreModal() {
  if (!state.appData) return;
  const g = state.appData.storeGps || {};
  document.getElementById('worker-mystore-body').innerHTML = `
    <div class="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 space-y-1">
      <div class="text-xs font-black text-emerald-700">현재 소속 근무지</div>
      <div class="text-lg font-black text-slate-900">${g.name || '-'}</div>
      <div class="text-xs text-slate-600">초대코드: <strong>${state.appData.inviteCode}</strong></div>
    </div>
    <div class="space-y-2 p-3.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs">
      <div class="flex justify-between"><span class="text-slate-500">대표자명:</span><span class="font-black text-slate-900">${g.ownerName || '-'}</span></div>
      <div class="flex justify-between"><span class="text-slate-500">매장 연락처:</span><span class="font-bold text-slate-800">${g.phone || '-'}</span></div>
      <div class="pt-1 border-t border-slate-200"><span class="text-slate-500 block mb-0.5">근무지 주소:</span><span class="font-bold text-slate-900">${g.address || '-'}</span></div>
      <div class="pt-1 border-t border-slate-200 flex justify-between"><span class="text-slate-500">GPS 출퇴근 반경:</span><span class="font-black text-emerald-700">${g.radius || 100}m 이내 인증</span></div>
    </div>
  `;
  document.getElementById('worker-mystore-modal')?.classList.remove('hidden');
}

export function closeWorkerMyStoreModal() {
  document.getElementById('worker-mystore-modal')?.classList.add('hidden');
}

// =========================================================================
// 매장 정보 등록/수정 & 사업자등록증 OCR & GPS 반경 모달
// =========================================================================

export function onStoreBizTypeChange() {
  const bizKey = document.getElementById('sg-biz-type')?.value || 'food';
  const info = BUSINESS_REQUIRED_DOCS[bizKey] || BUSINESS_REQUIRED_DOCS.food;
  const hintEl = document.getElementById('sg-req-docs-hint');
  if (hintEl) {
    hintEl.innerHTML = `
      <div class="font-black text-amber-950 mb-1">📋 [${info.label}] 근로자 필수 제출 서류</div>
      <div class="text-amber-900">${info.docs.map(d => `• ${d.name}`).join(' &nbsp; ')}</div>
      <div class="text-[11px] font-semibold text-amber-800 mt-1">${info.notice}</div>
    `;
  }
}

export function openStoreInfoModal(isNewStore = false) {
  if (state.uiState.authRole === 'worker') return;
  tempBizLicenseDataUrl = null;
  document.getElementById('sg-is-new').value = isNewStore ? 'true' : 'false';
  document.getElementById('sg-modal-title').textContent = isNewStore
    ? '🏪 신규 매장 생성 — 사업자 정보 · 구독 설정'
    : '🏪 매장설정 및 GPS 반경 관리';

  const ocrBox = document.getElementById('sg-ocr-status');
  if (ocrBox) { ocrBox.classList.add('hidden'); ocrBox.innerHTML = ''; }

  const phoneEl = document.getElementById('sg-phone');
  if (phoneEl) phoneEl.classList.remove('border-rose-500', 'bg-rose-50');
  document.getElementById('sg-phone-error')?.classList.add('hidden');

  const planWrap = document.getElementById('sg-plan-wrap');
  if (planWrap) planWrap.classList.toggle('hidden', !isNewStore);

  if (isNewStore) {
    const randCode = 'SHOP-' + Math.floor(1000 + Math.random() * 9000);
    document.getElementById('sg-name').value = '';
    document.getElementById('sg-biz-type').value = 'food';
    const sizeEl = document.getElementById('sg-size');
    if (sizeEl) sizeEl.value = 'under5';
    const planEl = document.getElementById('sg-plan');
    if (planEl) planEl.value = 'pro_trial';
    document.getElementById('sg-owner').value = state.uiState.bossProfile?.ownerName || pendingBossAuth?.ownerName || getCurrentKakaoUser()?.nickname || '';
    document.getElementById('sg-bizno').value = '';
    if (phoneEl) phoneEl.value = state.uiState.bossProfile?.phone || pendingBossAuth?.phone || getCurrentKakaoUser()?.phone || '';
    document.getElementById('sg-address').value = '';
    document.getElementById('sg-lat').value = state.appData?.storeGps?.lat || 37.444916;
    document.getElementById('sg-lng').value = state.appData?.storeGps?.lng || 127.138868;
    document.getElementById('sg-radius').value = '100';
    document.getElementById('sg-invite-code-badge').textContent = randCode;
  } else if (state.appData) {
    const g = state.appData.storeGps || {};
    document.getElementById('sg-name').value = g.name || '';
    document.getElementById('sg-biz-type').value = g.bizType || 'food';
    const sizeEl = document.getElementById('sg-size');
    if (sizeEl) sizeEl.value = state.appData.workplaceSize || 'under5';
    document.getElementById('sg-owner').value = g.ownerName || '';
    document.getElementById('sg-bizno').value = g.bizNumber || '';
    if (phoneEl) phoneEl.value = g.phone || '';
    document.getElementById('sg-address').value = g.address || '';
    document.getElementById('sg-lat').value = g.lat ?? 37.444916;
    document.getElementById('sg-lng').value = g.lng ?? 127.138868;
    document.getElementById('sg-radius').value = String(g.radius || 100);
    document.getElementById('sg-invite-code-badge').textContent = state.appData.inviteCode || '';
  }

  onStoreBizTypeChange();
  document.getElementById('store-gps-modal')?.classList.remove('hidden');
}

export function closeStoreInfoModal() {
  document.getElementById('store-gps-modal')?.classList.add('hidden');
  if (state.uiState.authRole === 'guest') {
    openOnboardingPage();
    if (pendingBossAuth) {
      document.getElementById('ob-step-1')?.classList.add('hidden');
      document.getElementById('ob-boss-login-panel')?.classList.remove('hidden');
      renderBossOwnedStoresStep();
    }
  }
}

export function useCurrentLocationForStore() {
  if (!('geolocation' in navigator)) {
    showToast('GPS 위치 기능을 지원하지 않는 브라우저입니다.', 'warning');
    return;
  }
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      document.getElementById('sg-lat').value = pos.coords.latitude.toFixed(6);
      document.getElementById('sg-lng').value = pos.coords.longitude.toFixed(6);
      showToast('현재 위치 좌표가 입력되었습니다!', 'success');
    },
    () => showToast('위치 권한을 허용해 주세요.', 'warning')
  );
}

export function saveStoreInfoForm(e, renderAll) {
  e.preventDefault();
  const isNew = document.getElementById('sg-is-new').value === 'true';
  const inviteCode = document.getElementById('sg-invite-code-badge').textContent;

  const phoneEl = document.getElementById('sg-phone');
  const phoneErr = document.getElementById('sg-phone-error');
  const phone = formatKoreanPhone(phoneEl?.value || '');
  if (phoneEl) phoneEl.value = phone;

  if (normalizePhoneDigits(phone).length < 8) {
    if (phoneErr) phoneErr.classList.remove('hidden');
    if (phoneEl) {
      phoneEl.classList.add('border-rose-500', 'bg-rose-50');
      phoneEl.focus();
    }
    showToast('휴대폰 또는 매장 연락처를 정확히 입력해 주세요.', 'warning');
    return;
  }

  const kakaoUser = getCurrentKakaoUser();
  const ownerName = document.getElementById('sg-owner').value.trim();
  const workplaceSize = document.getElementById('sg-size')?.value || 'under5';
  const boundOwnerPhone = state.uiState.bossProfile?.phone || pendingBossAuth?.phone || phone;
  const boundOwnerAuthId = state.uiState.bossProfile?.isDemo
    ? null
    : (state.uiState.bossProfile?.authUserId || pendingBossAuth?.authUserId || kakaoUser?.id || (!isNew ? state.appData?.storeGps?.ownerAuthId : null) || null);

  const prevWorkerAuthMap = (!isNew && state.appData?.storeGps?.workerAuthMap)
    ? state.appData.storeGps.workerAuthMap
    : {};

  const storePayload = {
    name: document.getElementById('sg-name').value.trim(),
    bizType: document.getElementById('sg-biz-type')?.value || 'food',
    ownerName,
    ownerPhone: boundOwnerPhone,
    ownerAuthId: boundOwnerAuthId,
    ownerKakaoEmail: kakaoUser?.email || (!isNew ? state.appData?.storeGps?.ownerKakaoEmail : '') || '',
    workerAuthMap: prevWorkerAuthMap,
    bizNumber: document.getElementById('sg-bizno').value.trim(),
    phone,
    address: document.getElementById('sg-address').value.trim(),
    lat: Number(document.getElementById('sg-lat').value),
    lng: Number(document.getElementById('sg-lng').value),
    radius: Number(document.getElementById('sg-radius').value),
    bizLicenseImg: tempBizLicenseDataUrl || (!isNew ? state.appData?.storeGps?.bizLicenseImg : null) || null
  };

  if (isNew) {
    const newStoreId = 'store-' + Date.now();
    const planChoice = document.getElementById('sg-plan')?.value || 'pro_trial';
    const initialSub = buildInitialSubscriptionFromChoice(planChoice, ownerName, phone);

    state.rootData.stores.push({
      id: newStoreId,
      inviteCode,
      workplaceSize,
      storeGps: storePayload,
      subscription: initialSub,
      employees: [],
      attendances: [],
      activeShifts: {}
    });

    const wasGuest = state.uiState.authRole === 'guest';
    const nextBossProfile = state.uiState.bossProfile?.isDemo
      ? state.uiState.bossProfile
      : {
          ownerName,
          phone: boundOwnerPhone,
          authUserId: boundOwnerAuthId,
          kakaoEmail: kakaoUser?.email || '',
          isDemo: false
        };
    if (boundOwnerAuthId) saveKakaoProfile(boundOwnerAuthId, 'boss', { ownerName, phone: boundOwnerPhone });

    state.uiState.bossProfile = nextBossProfile;
    state.uiState.authRole = 'boss';
    localStorage.setItem(ONBOARDED_KEY, '1');
    try {
      localStorage.setItem(BOSS_SESSION_KEY, JSON.stringify(nextBossProfile));
    } catch (err) { /* ignore */ }

    state.rootData.activeStoreId = newStoreId;
    syncCurrentStoreRef();
    saveData();
    document.getElementById('store-gps-modal')?.classList.add('hidden');
    closeOnboardingPage();
    if (wasGuest && typeof window.switchMode === 'function') {
      window.switchMode('boss');
    } else if (typeof renderAll === 'function') {
      renderAll();
    }

    const subMsg = planChoice === 'pro_trial'
      ? 'PRO 30일 무료체험이 즉시 적용되었습니다!'
      : (planChoice === 'pro' || planChoice === 'business')
        ? `${planChoice.toUpperCase()} 구독 신청이 접수되었습니다.`
        : `초대코드: ${inviteCode}`;
    showToast(`🎉 신규 매장 [${storePayload.name}] 생성 완료! ${subMsg}`, 'success');
  } else {
    state.appData.workplaceSize = workplaceSize;
    state.appData.storeGps = storePayload;
    saveData();
    document.getElementById('store-gps-modal')?.classList.add('hidden');
    if (typeof renderAll === 'function') renderAll();
    showToast(`🏪 [${storePayload.name}] 매장 정보가 저장되었습니다.`, 'success');
  }
}

// =========================================================================
// 알바생 출퇴근 누락 정정 요청 모달
// =========================================================================

export function openWorkerCorrectionModal() {
  const emp = state.appData?.employees?.find(e => Number(e.id) === Number(state.uiState.selectedWorkerId));
  if (!emp) return;

  const active = state.appData.activeShifts?.[emp.id];
  const dateEl = document.getElementById('wc-date');
  const startEl = document.getElementById('wc-start');
  const endEl = document.getElementById('wc-end');
  const noteEl = document.getElementById('wc-note');
  const noticeEl = document.getElementById('wc-active-shift-notice');

  if (dateEl) dateEl.value = active?.date || state.uiState.calSelectedDate || getTodayLocalStr();
  if (startEl) startEl.value = active?.startTimeStr || emp.scheduledStart || '17:00';
  if (endEl) endEl.value = emp.scheduledEnd || '22:00';
  if (noteEl) noteEl.value = '';
  if (noticeEl) noticeEl.classList.toggle('hidden', !active);

  document.getElementById('worker-correction-modal')?.classList.remove('hidden');
}

export function closeWorkerCorrectionModal() {
  document.getElementById('worker-correction-modal')?.classList.add('hidden');
}

export function submitWorkerCorrection(e, renderAll) {
  e.preventDefault();
  const emp = state.appData?.employees?.find(x => Number(x.id) === Number(state.uiState.selectedWorkerId));
  if (!emp) return;

  const date = document.getElementById('wc-date')?.value || getTodayLocalStr();
  const start = document.getElementById('wc-start')?.value || emp.scheduledStart || '17:00';
  const end = document.getElementById('wc-end')?.value || emp.scheduledEnd || '22:00';
  const note = document.getElementById('wc-note')?.value.trim() || '출퇴근 누락 정정 요청';

  const rec = makeAtt(
    Date.now(),
    emp.id,
    date,
    start,
    end,
    emp.scheduledStart || start,
    emp.scheduledEnd || end,
    'CORRECTION',
    note,
    false
  );
  rec.approvedStart = start;
  rec.approvedEnd = end;
  rec.breakMin = calcLegalBreakMin(calcStayHours(start, end));
  rec.approvalStatus = 'pending';

  state.appData.attendances.push(rec);
  if (state.appData.activeShifts?.[emp.id]) {
    delete state.appData.activeShifts[emp.id];
  }

  saveData();
  state.uiState.calSelectedDate = date;
  closeWorkerCorrectionModal();
  if (typeof renderAll === 'function') renderAll();
  showToast('✍️ 출퇴근 누락 정정 요청이 제출되었습니다. 사장님 승인 후 급여에 반영됩니다.', 'success');
}

// =========================================================================
// 사장님 미퇴근 강제 마감 처리 (원클릭 계약종료 / 시각 지정)
// =========================================================================

export function quickForceCloseShift(empId, renderAll) {
  const emp = state.appData?.employees?.find(e => Number(e.id) === Number(empId));
  const active = emp ? state.appData.activeShifts?.[emp.id] : null;
  if (!emp || !active) return;

  const startObj = active.startTimestamp ? new Date(Number(active.startTimestamp)) : null;
  const hasValidTs = startObj && !Number.isNaN(startObj.getTime());
  const shiftDate = hasValidTs ? getTodayLocalStr(startObj) : (active.date || getTodayLocalStr());
  const startHm = hasValidTs
    ? `${String(startObj.getHours()).padStart(2, '0')}:${String(startObj.getMinutes()).padStart(2, '0')}`
    : active.startTimeStr;
  const startHms = hasValidTs
    ? `${startHm}:${String(startObj.getSeconds()).padStart(2, '0')}`
    : (active.startTimeSecStr || active.startTimeStr);

  const endStr = emp.scheduledEnd || '22:00';
  const rec = makeAtt(
    Date.now(),
    emp.id,
    shiftDate,
    startHm,
    endStr,
    emp.scheduledStart || startHm,
    endStr,
    'FORCE_CLOSE',
    `퇴근 버튼 미클릭 — 계약 종료시각(${endStr}) 사장님 강제 마감`,
    false
  );
  rec.approvedStart = startHm;
  rec.approvedEnd = endStr;
  rec.breakMin = calcLegalBreakMin(calcStayHours(rec.approvedStart, rec.approvedEnd));
  rec.approvalStatus = 'normal';

  state.appData.attendances.push(rec);
  delete state.appData.activeShifts[emp.id];
  saveData();
  if (typeof renderAll === 'function') renderAll();
  showToast(`🔴 ${emp.name}님 근무를 ${formatKoreanDateTimeLabel(shiftDate, startHms)}~${endStr}으로 강제 마감했습니다.`, 'success');
}

export function openBossForceCloseModal(empId) {
  const emp = state.appData?.employees?.find(e => Number(e.id) === Number(empId));
  const active = emp ? state.appData.activeShifts?.[emp.id] : null;
  if (!emp || !active) return;

  const startObj = active.startTimestamp ? new Date(Number(active.startTimestamp)) : null;
  const hasValidTs = startObj && !Number.isNaN(startObj.getTime());
  const shiftDate = hasValidTs ? getTodayLocalStr(startObj) : (active.date || getTodayLocalStr());
  const startHm = hasValidTs
    ? `${String(startObj.getHours()).padStart(2, '0')}:${String(startObj.getMinutes()).padStart(2, '0')}`
    : active.startTimeStr;
  const startHms = hasValidTs
    ? `${startHm}:${String(startObj.getSeconds()).padStart(2, '0')}`
    : (active.startTimeSecStr || active.startTimeStr);

  document.getElementById('bfc-emp-id').value = String(emp.id);
  document.getElementById('bfc-start').value = startHm || emp.scheduledStart || '17:00';
  document.getElementById('bfc-end').value = emp.scheduledEnd || '22:00';
  document.getElementById('bfc-memo').value = '퇴근 버튼 미클릭으로 사장님 강제 마감';

  const infoBox = document.getElementById('bfc-info-box');
  if (infoBox) {
    infoBox.innerHTML = `
      <div>대상 직원: <strong class="text-slate-900">${emp.name}</strong> (${emp.role})</div>
      <div>출근 일시: <strong class="text-rose-700">${formatKoreanDateTimeLabel(shiftDate, startHms)}</strong></div>
      <div>기본 계약시간: <strong class="text-indigo-800">${emp.scheduledStart} ~ ${emp.scheduledEnd}</strong></div>
    `;
  }

  document.getElementById('boss-force-close-modal')?.classList.remove('hidden');
}

export function closeBossForceCloseModal() {
  document.getElementById('boss-force-close-modal')?.classList.add('hidden');
}

export function submitBossForceClose(e, renderAll) {
  e.preventDefault();
  const empId = Number(document.getElementById('bfc-emp-id')?.value);
  const emp = state.appData?.employees?.find(x => Number(x.id) === empId);
  const active = emp ? state.appData.activeShifts?.[emp.id] : null;
  if (!emp || !active) return;

  const shiftDate = active.date || getTodayLocalStr();
  const startStr = document.getElementById('bfc-start')?.value || active.startTimeStr;
  const endStr = document.getElementById('bfc-end')?.value || emp.scheduledEnd || '22:00';
  const memo = document.getElementById('bfc-memo')?.value.trim() || '사장님 강제 마감';

  const rec = makeAtt(
    Date.now(),
    emp.id,
    shiftDate,
    startStr,
    endStr,
    emp.scheduledStart || startStr,
    emp.scheduledEnd || endStr,
    'FORCE_CLOSE',
    memo,
    false
  );
  rec.approvedStart = startStr;
  rec.approvedEnd = endStr;
  rec.breakMin = calcLegalBreakMin(calcStayHours(startStr, endStr));
  rec.approvalStatus = 'normal';

  state.appData.attendances.push(rec);
  delete state.appData.activeShifts[emp.id];
  saveData();
  closeBossForceCloseModal();
  if (typeof renderAll === 'function') renderAll();
  showToast(`🔴 ${emp.name}님 근무를 ${formatKoreanDateTimeLabel(shiftDate, startStr)}~${endStr}으로 강제 마감 확정했습니다.`, 'success');
}

// =========================================================================
// 조기출근 · 연장근무 · 누락 정정 승인 워크플로우
// =========================================================================

export function approveAttendanceFull(attId, renderAll) {
  const rec = state.appData?.attendances?.find(a => a.id === attId);
  if (!rec) return;
  rec.approvedStart = rec.actualStart;
  rec.approvedEnd = rec.actualEnd;
  rec.breakMin = calcLegalBreakMin(calcStayHours(rec.approvedStart, rec.approvedEnd));
  rec.approvalStatus = 'approved_full';
  saveData();
  if (typeof renderAll === 'function') renderAll();
  showToast(
    rec.source === 'CORRECTION'
      ? `✅ 누락 정정 요청(${rec.actualStart}~${rec.actualEnd})이 승인되어 급여에 반영되었습니다.`
      : `✅ 실제 근무시간(${rec.actualStart}~${rec.actualEnd}) 전체가 인정되었습니다.`,
    'success'
  );
}

export function rejectAttendanceExtra(attId, renderAll) {
  const rec = state.appData?.attendances?.find(a => a.id === attId);
  if (!rec) return;
  if (rec.source === 'CORRECTION') {
    rec.approvalStatus = 'rejected';
    saveData();
    if (typeof renderAll === 'function') renderAll();
    showToast('❌ 출퇴근 누락 정정 요청이 반려되어 급여에 반영되지 않습니다.', 'info');
    return;
  }
  rec.approvedStart = rec.scheduledStart;
  rec.approvedEnd = rec.scheduledEnd;
  rec.breakMin = calcLegalBreakMin(calcStayHours(rec.approvedStart, rec.approvedEnd));
  rec.approvalStatus = 'rejected';
  saveData();
  if (typeof renderAll === 'function') renderAll();
  showToast(`❌ 초과 시간이 미인정되어 계약시간(${rec.scheduledStart}~${rec.scheduledEnd})으로 확정되었습니다.`);
}

export function openPartialApproveModal(attId) {
  const rec = state.appData?.attendances?.find(a => a.id === attId);
  if (!rec) return;
  const emp = state.appData.employees.find(e => e.id === rec.empId);
  document.getElementById('pa-att-id').value = rec.id;
  document.getElementById('pa-start').value = rec.approvedStart || rec.actualStart;
  document.getElementById('pa-end').value = rec.approvedEnd || rec.actualEnd;
  document.getElementById('pa-summary-box').innerHTML = `
    <div>대상 직원: <strong class="text-slate-900">${emp ? emp.name : ''}</strong> (${rec.date})</div>
    <div>계약 근무시간: <strong class="text-indigo-800">${rec.scheduledStart} ~ ${rec.scheduledEnd}</strong></div>
    <div>${rec.source === 'CORRECTION' ? '정정 요청 시간' : '실제 GPS 기록'}: <strong class="text-rose-700">${rec.actualStart} ~ ${rec.actualEnd}</strong></div>
  `;
  updatePartialPreview();
  document.getElementById('partial-approve-modal')?.classList.remove('hidden');
}

export function closePartialApproveModal() {
  document.getElementById('partial-approve-modal')?.classList.add('hidden');
}

export function applyQuickPartial(extraEarlyMin) {
  const rec = state.appData?.attendances?.find(a => a.id === Number(document.getElementById('pa-att-id').value));
  if (!rec) return;
  const targetS = Math.max(timeToMin(rec.actualStart), timeToMin(rec.scheduledStart) - extraEarlyMin);
  document.getElementById('pa-start').value = minToTime(targetS);
  document.getElementById('pa-end').value = rec.scheduledEnd;
  updatePartialPreview();
}

export function applyQuickPartialFull() {
  const rec = state.appData?.attendances?.find(a => a.id === Number(document.getElementById('pa-att-id').value));
  if (!rec) return;
  document.getElementById('pa-start').value = rec.actualStart;
  document.getElementById('pa-end').value = rec.actualEnd;
  updatePartialPreview();
}

export function updatePartialPreview() {
  const s = document.getElementById('pa-start').value;
  const e = document.getElementById('pa-end').value;
  const stay = calcStayHours(s, e);
  const brk = calcLegalBreakMin(stay);
  const net = Math.max(0, stay - brk / 60);
  document.getElementById('pa-preview').textContent = `인정 적용 시간: ${s} ~ ${e} (체류 ${stay.toFixed(1)}h - 휴게 ${brk}분 = 실근로 ${net.toFixed(1)}h)`;
}

export function savePartialApproval(e, renderAll) {
  e.preventDefault();
  const rec = state.appData?.attendances?.find(a => a.id === Number(document.getElementById('pa-att-id').value));
  if (!rec) return;
  const s = document.getElementById('pa-start').value;
  const eTime = document.getElementById('pa-end').value;
  rec.approvedStart = s;
  rec.approvedEnd = eTime;
  rec.breakMin = calcLegalBreakMin(calcStayHours(s, eTime));
  rec.approvalStatus = (s === rec.actualStart && eTime === rec.actualEnd) ? 'approved_full' : 'approved_partial';
  saveData();
  closePartialApproveModal();
  if (typeof renderAll === 'function') renderAll();
  showToast(`⚙️ 인정 근무시간이 ${s}~${eTime}으로 확정되었습니다.`, 'success');
}

// =========================================================================
// 샘플 데이터 초기화 확인 모달
// =========================================================================

export function openResetConfirm() {
  document.getElementById('reset-modal')?.classList.remove('hidden');
}

export function closeResetConfirm() {
  document.getElementById('reset-modal')?.classList.add('hidden');
}

export function executeResetData(switchMode) {
  state.rootData = StorageService.resetRootData();
  state.uiState.bossProfile = { ownerName: '김사장', phone: '031-752-8890', isDemo: true };
  state.uiState.workerProfile = null;
  state.uiState.authRole = 'boss';
  syncCurrentStoreRef();
  closeResetConfirm();
  if (typeof switchMode === 'function') switchMode('boss');
  showToast('2026년 12월 초기 샘플 데이터로 복원되었습니다.', 'success');
}