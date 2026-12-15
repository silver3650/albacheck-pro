import { EMP_COLORS, LEGAL_MIN_WAGE_2026, TODAY_STR, BUSINESS_REQUIRED_DOCS } from '../config/constants.js';
import { StorageService, loadPlatformConfigLocal, normalizePlatformConfig } from '../services/storage.js';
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
// 세션 키 · 상태 변수 (이름 + 휴대폰 번호 기반 회원가입 · 로그인)
// =========================================================================

let tempBizLicenseDataUrl = null;
let planGuideContext = 'store_create'; // 'onboarding' | 'store_create' | 'request'

const ONBOARDED_KEY = 'albacheck_pro_onboarded_v1';
const WORKER_DEVICE_INVITE_KEY = 'albacheck_pro_worker_invite_code_v1';
const WORKER_SESSION_KEY = 'albacheck_pro_worker_session_v1';
const BOSS_SESSION_KEY = 'albacheck_pro_boss_session_v1';
const SIGNUP_INTENT_KEY = 'albacheck_pro_signup_intent_v1';

// 현재 로그인 진행 중인 임시 인증 상태
let pendingBossAuth = null;   // { ownerName, phone }
let pendingWorkerAuth = null; // { name, phone }
let pendingInviteTargetStoreId = null;

function normalizePhoneDigits(phone) {
  return String(phone || '').replace(/\D/g, '');
}

/**
 * 관리자 페이지에서 수정한 사업자/푸터 정보를 화면 하단에 즉시 반영
 */
export function applyPlatformFooterInfo(rawCfg = null) {
  const cfg = normalizePlatformConfig(rawCfg || state.rootData?.platformConfig || loadPlatformConfigLocal());
  const companyLine = `상호: ${cfg.companyName} · 대표: ${cfg.ceoName} · 사업자등록번호: ${cfg.bizNumber}`;
  const addressLine = `주소: ${cfg.address}`;
  document.querySelectorAll('.site-company-line').forEach(el => {
    el.textContent = companyLine;
  });
  document.querySelectorAll('.site-address-line').forEach(el => {
    el.textContent = addressLine;
  });
}

// =========================================================================
// 추후 카카오 OAuth 전환 대비 호환 함수 (현재는 이름·전화번호 인증 사용)
// =========================================================================

export function getCurrentKakaoUser() {
  return null;
}

export async function startKakaoOAuthLogin() {
  showToast('현재 이름과 휴대폰 번호로 간편 가입·로그인을 지원합니다.', 'info');
  return false;
}

export async function switchKakaoAccount() {
  backToBossKakaoAuth();
  backToWorkerKakaoAuth();
}

export function getPendingSignupIntent() {
  try {
    const raw = sessionStorage.getItem(SIGNUP_INTENT_KEY) || localStorage.getItem(SIGNUP_INTENT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || (Date.now() - (parsed.ts || 0)) > 20 * 60 * 1000) {
      clearSignupIntent();
      return null;
    }
    return parsed;
  } catch (e) {
    return null;
  }
}

function clearSignupIntent() {
  try {
    sessionStorage.removeItem(SIGNUP_INTENT_KEY);
    localStorage.removeItem(SIGNUP_INTENT_KEY);
  } catch (e) { /* ignore */ }
}

function consumeSignupIntent() {
  const parsed = getPendingSignupIntent();
  clearSignupIntent();
  return parsed;
}

export async function resolveKakaoAuthSession() {
  return {
    user: null,
    isOAuthCallback: false,
    hasPendingIntent: Boolean(getPendingSignupIntent())
  };
}

export function subscribeKakaoAuthChanges() {
  // 추후 카카오 OAuth 전환 시 활성화
}

/**
 * signup.html에서 이름·전화번호·약관 동의 완료 후 돌아왔을 때 후속 화면 자동 실행
 */
export function handlePostKakaoOAuthReturn(switchMode) {
  const signupIntent = consumeSignupIntent();
  if (!signupIntent) return false;

  const role = signupIntent.role === 'worker' ? 'worker' : 'boss';
  const name = (signupIntent.name || '').trim();
  const phone = formatKoreanPhone(signupIntent.phone || '');

  if (role === 'boss') {
    pendingBossAuth = { ownerName: name, phone };
    const bossProfile = { ownerName: name, phone, isDemo: false };
    state.uiState.bossProfile = bossProfile;
    try {
      localStorage.setItem(BOSS_SESSION_KEY, JSON.stringify(bossProfile));
    } catch (e) { /* ignore */ }

    const ownedStores = getBossOwnedStores(name, phone);
    if (ownedStores.length === 0) {
      closeOnboardingPage();
      openStoreInfoModal(true);
      showToast(`🎉 ${name} 사장님 가입 완료! 매장정보와 구독 플랜을 선택해 매장을 개설하세요.`, 'success');
    } else {
      openOnboardingPage();
      document.getElementById('ob-step-1')?.classList.add('hidden');
      document.getElementById('ob-boss-login-panel')?.classList.remove('hidden');
      renderBossOwnedStoresStep();
      showToast(`👋 ${name} 사장님, 운영 중인 매장(${ownedStores.length}곳)을 선택하거나 새 매장을 생성하세요.`, 'success');
    }
    return true;
  }

  pendingWorkerAuth = { name, phone };
  const inviteCode = signupIntent.inviteCode || getInviteCodeFromUrl();
  if (inviteCode) {
    const matched = findStoreByInviteCode(inviteCode);
    if (matched) pendingInviteTargetStoreId = matched.id;
  }

  openInviteSignupModal(inviteCode, { skipToStoreSelect: true });
  showToast(`🎉 ${name}님 가입 완료! 근무할 매장을 선택해 입장하세요.`, 'success');
  return true;
}

// =========================================================================
// 로컬 세션 조회 · 본인 매장/근무지 필터링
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
    return (parsed && (parsed.ownerName || parsed.phone || parsed.isDemo)) ? parsed : null;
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
 * 사장님 본인(성명 · 연락처)이 운영하는 매장만 필터링
 */
export function getBossOwnedStores(ownerName = null, phone = null) {
  const stores = state.rootData?.stores || [];
  const profile = (ownerName || phone)
    ? { ownerName: ownerName || '', phone: phone || '' }
    : state.uiState.bossProfile;

  if (!profile) return [];
  if (profile.isDemo) {
    const demoStores = stores.filter(st => {
      const g = st.storeGps || {};
      return st.id === 'store-1' || (g.ownerName || '').trim() === '김사장';
    });
    return demoStores.length > 0 ? demoStores : stores.slice(0, 1);
  }

  const inputName = (profile.ownerName || '').trim();
  const inputDigits = normalizePhoneDigits(profile.phone);

  return stores.filter(st => {
    const g = st.storeGps || {};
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
 * 알바생 본인(성명 · 휴대폰)이 근무 등록된 매장 목록 필터링
 */
export function getWorkerEmployedStores(name = null, phone = null) {
  const stores = state.rootData?.stores || [];
  const profile = (name || phone)
    ? { name: name || '', phone: phone || '' }
    : state.uiState.workerProfile;

  if (!profile) return [];
  const inputName = (profile.name || '').trim();
  const inputDigits = normalizePhoneDigits(profile.phone);
  const results = [];

  stores.forEach(st => {
    const matchedEmp = (st.employees || []).find(emp => {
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
          showToast('📄 사업자등록증 OCR 자동매핑이 완료되었습니다!', 'success');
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
  showToast('⚡ 샘플 사업자등록증 OCR 정보가 채워졌습니다.', 'success');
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
// 전용 시작/로그인 페이지 (사장님 · 알바생 이름·휴대폰 번호 가입/로그인)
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
    if (badgeEl) badgeEl.textContent = '🙋‍♂️ 알바생 전용 · 초대링크 간편 가입';
    if (titleEl) titleEl.textContent = '알바체크 PRO 알바생 시작하기';
    if (descEl) {
      descEl.innerHTML = `<strong>이름과 휴대폰 번호</strong>로 가입·로그인 후<br/>근무할 매장을 선택해 출퇴근을 기록하세요.`;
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
      workerBtn.className = 'w-full py-4 px-5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-sm sm:text-base shadow-md transition-all flex items-center justify-center gap-2';
      workerBtn.innerHTML = `🙋‍♂️ 이름·전화번호로 알바생 가입 및 매장 입장 →`;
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
      descEl.innerHTML = `<strong>이름과 휴대폰 번호</strong>로 간편하게 가입·로그인하고<br/>내가 운영하거나 근무하는 매장을 바로 관리하세요.`;
    }
    if (bossBtn) {
      bossBtn.classList.remove('hidden');
      bossBtn.style.display = '';
      bossBtn.className = 'w-full py-4 px-5 rounded-2xl bg-brand-600 hover:bg-brand-700 text-white font-black text-sm sm:text-base shadow-md transition-all flex items-center justify-center gap-2';
      bossBtn.innerHTML = '👔 사장님 회원가입 · 로그인 (매장개설)';
    }
    if (demoWrap) {
      demoWrap.classList.remove('hidden');
      demoWrap.style.display = '';
    }
    if (workerBtn) {
      workerBtn.className = 'w-full py-3.5 px-5 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white font-black text-xs sm:text-sm transition-all flex items-center justify-center gap-2';
      workerBtn.innerHTML = `🙋‍♂️ 알바생 회원가입 · 근무 매장 입장`;
    }
    if (featureEl) {
      featureEl.innerHTML = `
        <div>✅ GPS 반경 내 출퇴근 & 허용시간 내 계약시간 자동 인정</div>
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
 * 사장님 이름·전화번호 가입/로그인 패널 열기
 */
export function openBossLoginPanel() {
  document.getElementById('ob-step-1')?.classList.add('hidden');
  document.getElementById('ob-boss-login-panel')?.classList.remove('hidden');
  document.getElementById('ob-boss-auth-step')?.classList.remove('hidden');
  document.getElementById('ob-boss-stores-step')?.classList.add('hidden');

  const nameInput = document.getElementById('ob-boss-login-name');
  const phoneInput = document.getElementById('ob-boss-login-phone');
  if (nameInput) nameInput.value = pendingBossAuth?.ownerName || state.uiState.bossProfile?.ownerName || '';
  if (phoneInput) phoneInput.value = pendingBossAuth?.phone || state.uiState.bossProfile?.phone || '';
}

export function closeBossLoginPanel() {
  document.getElementById('ob-boss-login-panel')?.classList.add('hidden');
  document.getElementById('ob-step-1')?.classList.remove('hidden');
}

export function backToBossKakaoAuth() {
  document.getElementById('ob-boss-stores-step')?.classList.add('hidden');
  document.getElementById('ob-boss-auth-step')?.classList.remove('hidden');
}

function renderBossOwnedStoresStep() {
  if (!pendingBossAuth) return;
  const ownedStores = getBossOwnedStores(pendingBossAuth.ownerName, pendingBossAuth.phone);

  const summaryEl = document.getElementById('ob-boss-auth-summary');
  if (summaryEl) {
    summaryEl.textContent = `👔 ${pendingBossAuth.ownerName} 사장님${pendingBossAuth.phone ? ` (${pendingBossAuth.phone})` : ''}`;
  }

  const listEl = document.getElementById('ob-boss-store-list');
  if (listEl) {
    if (ownedStores.length === 0) {
      listEl.innerHTML = `
        <div class="p-4 rounded-2xl bg-slate-50 border-2 border-dashed border-slate-300 text-center space-y-1">
          <div class="text-xs font-black text-slate-700">등록된 운영 매장이 아직 없습니다.</div>
          <div class="text-[11px] font-semibold text-slate-500">아래 버튼을 눌러 매장정보와 구독 플랜을 선택해 첫 매장을 개설해 보세요!</div>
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
  const nameEl = document.getElementById('ob-boss-login-name');
  const phoneEl = document.getElementById('ob-boss-login-phone');
  const ownerName = (nameEl?.value || '').trim();
  const phone = formatKoreanPhone(phoneEl?.value || '');
  if (phoneEl) phoneEl.value = phone;

  if (!ownerName || normalizePhoneDigits(phone).length < 8) {
    showToast('대표자 성명과 올바른 휴대폰 번호를 입력해 주세요.', 'warning');
    return;
  }

  pendingBossAuth = { ownerName, phone };
  const bossProfile = { ownerName, phone, isDemo: false };
  state.uiState.bossProfile = bossProfile;
  try {
    localStorage.setItem(BOSS_SESSION_KEY, JSON.stringify(bossProfile));
  } catch (err) { /* ignore */ }

  const ownedStores = getBossOwnedStores(ownerName, phone);
  if (ownedStores.length === 0) {
    closeOnboardingPage();
    openStoreInfoModal(true);
    showToast(`🎉 ${ownerName} 사장님 환영합니다! 매장정보와 구독 플랜을 선택해 첫 매장을 개설하세요.`, 'success');
  } else {
    renderBossOwnedStoresStep();
    showToast(`👋 ${ownerName} 사장님, 운영 중인 매장 ${ownedStores.length}곳을 불러왔습니다.`, 'success');
  }
}

export function submitBossPhoneLogin(e) {
  submitBossKakaoAuth(e);
}

export function startNewStoreFromBossLogin() {
  if (pendingBossAuth) {
    state.uiState.bossProfile = {
      ownerName: pendingBossAuth.ownerName,
      phone: pendingBossAuth.phone,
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

  const bossProfile = pendingBossAuth
    ? { ownerName: pendingBossAuth.ownerName, phone: pendingBossAuth.phone, isDemo: false }
    : (state.uiState.bossProfile || {
        ownerName: target.storeGps?.ownerName || '사장님',
        phone: target.storeGps?.ownerPhone || target.storeGps?.phone || '',
        isDemo: false
      });

  const allowed = getBossOwnedStores(bossProfile.ownerName, bossProfile.phone);
  if (!bossProfile.isDemo && allowed.length > 0 && !allowed.some(s => s.id === target.id)) {
    showToast('운영 권한이 없는 매장에는 접근할 수 없습니다.', 'error');
    return;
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
  showToast(`👔 [${target.storeGps?.name}] 사장님 계정으로 입장했습니다.`, 'success');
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
      bizNumber,
      phone,
      address,
      lat: 37.444916,
      lng: 127.138868,
      radius: 100,
      earlyGraceMin: 15,
      lateGraceMin: 15,
      bizLicenseImg: tempBizLicenseDataUrl || null
    },
    subscription: initialSub,
    employees: [],
    attendances: [],
    activeShifts: {}
  });

  const bossProfile = { ownerName, phone, isDemo: false };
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

  try {
    localStorage.removeItem(ONBOARDED_KEY);
    localStorage.removeItem(WORKER_SESSION_KEY);
    localStorage.removeItem(BOSS_SESSION_KEY);
    localStorage.removeItem(WORKER_DEVICE_INVITE_KEY);
    clearSignupIntent();
  } catch (e) {
    console.warn('localStorage remove error:', e);
  }

  pendingBossAuth = null;
  pendingWorkerAuth = null;
  pendingInviteTargetStoreId = null;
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
  showToast('🚪 로그아웃이 완료되었습니다. 다시 로그인해 주세요.', 'info');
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

  const workerProfile = {
    name: pendingWorkerAuth?.name || emp.name,
    phone: pendingWorkerAuth?.phone || emp.phone || ''
  };

  localStorage.setItem(ONBOARDED_KEY, '1');
  try {
    localStorage.removeItem(BOSS_SESSION_KEY);
    localStorage.setItem(WORKER_SESSION_KEY, JSON.stringify({
      storeId: targetStore.id,
      empId: emp.id,
      name: workerProfile.name,
      phone: workerProfile.phone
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
    showToast(`🙋‍♂️ [${targetStore.storeGps.name}] ${emp.name}님 근무 매장에 입장했습니다.`, 'success');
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
// 알바생 이름·전화번호 회원가입 · 근무 매장 선택 · 초대 합류 모달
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

  if (options.skipToStoreSelect && pendingWorkerAuth) {
    document.getElementById('invite-signup-modal')?.classList.remove('hidden');
    renderWorkerEmployedStoresStep();
    return;
  }

  document.getElementById('inv-step-kakao-auth')?.classList.remove('hidden');
  document.getElementById('inv-step-store-select')?.classList.add('hidden');

  const nameEl = document.getElementById('inv-auth-name');
  const phoneEl = document.getElementById('inv-auth-phone');
  if (nameEl) nameEl.value = pendingWorkerAuth?.name || state.uiState.workerProfile?.name || '';
  if (phoneEl) phoneEl.value = pendingWorkerAuth?.phone || state.uiState.workerProfile?.phone || '';

  document.getElementById('invite-signup-modal')?.classList.remove('hidden');
}

export function closeInviteSignupModal() {
  document.getElementById('invite-signup-modal')?.classList.add('hidden');
  if (state.uiState.authRole === 'guest') {
    openOnboardingPage({ workerOnly: Boolean(getInviteCodeFromUrl()) });
  }
}

export function backToWorkerKakaoAuth() {
  document.getElementById('inv-step-store-select')?.classList.add('hidden');
  document.getElementById('inv-step-kakao-auth')?.classList.remove('hidden');
}

function renderWorkerEmployedStoresStep() {
  if (!pendingWorkerAuth) return;

  const summaryEl = document.getElementById('inv-worker-auth-summary');
  if (summaryEl) {
    summaryEl.textContent = `🙋‍♂️ ${pendingWorkerAuth.name}님${pendingWorkerAuth.phone ? ` (${pendingWorkerAuth.phone})` : ''}`;
  }

  const employedList = getWorkerEmployedStores(pendingWorkerAuth.name, pendingWorkerAuth.phone);
  const listEl = document.getElementById('inv-my-stores-list');

  if (listEl) {
    if (employedList.length === 0) {
      listEl.innerHTML = `
        <div class="p-4 rounded-2xl bg-slate-50 border-2 border-dashed border-slate-300 text-center space-y-1">
          <div class="text-xs font-black text-slate-700">현재 등록된 근무 매장이 없습니다.</div>
          <div class="text-[11px] font-semibold text-slate-500">초대받은 매장에 합류하거나 아래에 매장 초대코드를 입력해 주세요.</div>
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
            <span class="text-xs font-black ${isBlocked ? 'text-slate-500' : 'text-emerald-700'} shrink-0 ml-2">${isBlocked ? '확인 →' : '매장 입장 →'}</span>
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
      if (joinBtn) joinBtn.textContent = `✅ [${targetStore.storeGps?.name}] 근무 매장 합류 및 입장 →`;
    } else {
      joinBox.classList.add('hidden');
    }
  }

  document.getElementById('inv-step-kakao-auth')?.classList.add('hidden');
  document.getElementById('inv-step-store-select')?.classList.remove('hidden');
}

export function submitWorkerKakaoAuth(e) {
  e.preventDefault();
  const nameEl = document.getElementById('inv-auth-name');
  const phoneEl = document.getElementById('inv-auth-phone');
  const name = (nameEl?.value || '').trim();
  const phone = formatKoreanPhone(phoneEl?.value || '');
  if (phoneEl) phoneEl.value = phone;

  if (!name || normalizePhoneDigits(phone).length < 8) {
    showToast('성명과 올바른 휴대폰 번호를 입력해 주세요.', 'warning');
    return;
  }

  pendingWorkerAuth = { name, phone };

  const urlCode = getInviteCodeFromUrl();
  if (urlCode && !pendingInviteTargetStoreId) {
    const matched = findStoreByInviteCode(urlCode);
    if (matched) pendingInviteTargetStoreId = matched.id;
  }

  renderWorkerEmployedStoresStep();
  const cnt = getWorkerEmployedStores(name, phone).length;
  showToast(
    cnt > 0
      ? `👋 ${name}님 확인 완료! 근무 매장(${cnt}곳)을 선택해 입장하세요.`
      : `👋 ${name}님 확인 완료! 근무할 매장을 선택해 입장하세요.`,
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
  const employed = getWorkerEmployedStores(pendingWorkerAuth?.name, pendingWorkerAuth?.phone);
  if (employed.some(x => x.store.id === matched.id)) {
    showToast(`이미 [${matched.storeGps?.name}]에 등록되어 있습니다. 위 목록에서 선택해 입장하세요.`, 'info');
  } else {
    showToast(`✅ [${matched.storeGps?.name}] 매장이 확인되었습니다. 합류 버튼을 눌러 입장하세요!`, 'success');
  }
}

export function updateInviteStoreCard() {
  // 하위 호환용 no-op
}

export function submitInviteSignup(e, switchMode) {
  e.preventDefault();
  if (!pendingWorkerAuth) {
    showToast('먼저 이름과 휴대폰 번호를 입력해 주세요.', 'warning');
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
  const bank = document.getElementById('inv-bank')?.value.trim() || '';
  const account = document.getElementById('inv-account')?.value.trim() || '';

  let emp = (st.employees || []).find(x => {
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
      role: '신규 스태프 (초대가입)',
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
      memo: '초대링크 간편가입',
      colorIdx: st.employees.length % EMP_COLORS.length,
      paidDec: false,
      accessBlocked: false,
      contracts: []
    };
    st.employees.push(emp);
  }

  saveData();
  pendingInviteTargetStoreId = null;
  document.getElementById('invite-signup-modal')?.classList.add('hidden');
  loginAsWorker(st.id, emp.id, switchMode);
  showToast(`🎉 [${st.storeGps.name}] 근무 매장에 입장했습니다!`, 'success');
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
아래 전용 링크를 눌러 이름과 휴대폰 번호로 가입 후 근무 매장을 선택해 출퇴근 체크 및 급여명세서를 확인해 주세요.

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
    showToast('📋 초대 안내문과 링크가 복사되었습니다! 카톡 대화창에 붙여넣기 하세요.', 'success');
  } catch (e) {
    showToast('초대 링크가 준비되었습니다.', 'info');
  }
  closeInviteShareModal();
}

export function openWorkerMyStoreModal() {
  if (!state.appData) return;
  const g = state.appData.storeGps || {};
  const earlyGrace = g.earlyGraceMin ?? 15;
  const lateGrace = g.lateGraceMin ?? 15;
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
      <div class="pt-1 border-t border-slate-200 flex justify-between"><span class="text-slate-500">자동 계약시간 인정:</span><span class="font-black text-brand-700">출근 ${earlyGrace}분 전 ~ 퇴근 ${lateGrace}분 후</span></div>
    </div>
  `;
  document.getElementById('worker-mystore-modal')?.classList.remove('hidden');
}

export function closeWorkerMyStoreModal() {
  document.getElementById('worker-mystore-modal')?.classList.add('hidden');
}

// =========================================================================
// 매장 정보 등록/수정 & 사업자등록증 OCR & 구독 플랜 모달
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
    ? '🏪 신규 매장 생성 — 매장정보 · 구독 플랜 선택'
    : '🏪 매장설정 및 GPS · 허용시간 관리';

  const ocrBox = document.getElementById('sg-ocr-status');
  if (ocrBox) { ocrBox.classList.add('hidden'); ocrBox.innerHTML = ''; }

  const phoneEl = document.getElementById('sg-phone');
  if (phoneEl) phoneEl.classList.remove('border-rose-500', 'bg-rose-50');
  document.getElementById('sg-phone-error')?.classList.add('hidden');

  const planWrap = document.getElementById('sg-plan-wrap');
  if (planWrap) planWrap.classList.toggle('hidden', !isNewStore);

  const earlyGraceEl = document.getElementById('sg-early-grace');
  const lateGraceEl = document.getElementById('sg-late-grace');

  if (isNewStore) {
    const randCode = 'SHOP-' + Math.floor(1000 + Math.random() * 9000);
    document.getElementById('sg-name').value = '';
    document.getElementById('sg-biz-type').value = 'food';
    const sizeEl = document.getElementById('sg-size');
    if (sizeEl) sizeEl.value = 'under5';
    const planEl = document.getElementById('sg-plan');
    if (planEl) planEl.value = 'pro_trial';
    document.getElementById('sg-owner').value = state.uiState.bossProfile?.ownerName || pendingBossAuth?.ownerName || '';
    document.getElementById('sg-bizno').value = '';
    if (phoneEl) phoneEl.value = state.uiState.bossProfile?.phone || pendingBossAuth?.phone || '';
    document.getElementById('sg-address').value = '';
    if (earlyGraceEl) earlyGraceEl.value = '15';
    if (lateGraceEl) lateGraceEl.value = '15';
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
    if (earlyGraceEl) earlyGraceEl.value = String(g.earlyGraceMin ?? 15);
    if (lateGraceEl) lateGraceEl.value = String(g.lateGraceMin ?? 15);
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

  const ownerName = document.getElementById('sg-owner').value.trim();
  const workplaceSize = document.getElementById('sg-size')?.value || 'under5';
  const boundOwnerPhone = state.uiState.bossProfile?.phone || pendingBossAuth?.phone || phone;

  const rawEarly = document.getElementById('sg-early-grace')?.value;
  const rawLate = document.getElementById('sg-late-grace')?.value;
  const earlyGraceMin = rawEarly !== undefined && rawEarly !== '' ? Math.max(0, Number(rawEarly)) : 15;
  const lateGraceMin = rawLate !== undefined && rawLate !== '' ? Math.max(0, Number(rawLate)) : 15;

  const storePayload = {
    name: document.getElementById('sg-name').value.trim(),
    bizType: document.getElementById('sg-biz-type')?.value || 'food',
    ownerName,
    ownerPhone: boundOwnerPhone,
    bizNumber: document.getElementById('sg-bizno').value.trim(),
    phone,
    address: document.getElementById('sg-address').value.trim(),
    lat: Number(document.getElementById('sg-lat').value),
    lng: Number(document.getElementById('sg-lng').value),
    radius: Number(document.getElementById('sg-radius').value),
    earlyGraceMin,
    lateGraceMin,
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
      : { ownerName, phone: boundOwnerPhone, isDemo: false };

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
    showToast(`🏪 [${storePayload.name}] 매장 설정(출근 ${earlyGraceMin}분 전 / 퇴근 ${lateGraceMin}분 후 자동인정)이 저장되었습니다.`, 'success');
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