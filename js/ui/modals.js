import { EMP_COLORS, LEGAL_MIN_WAGE_2026, TODAY_STR, BUSINESS_REQUIRED_DOCS } from '../config/constants.js';
import { StorageService } from '../services/storage.js';
import { state, syncCurrentStoreRef, saveData, showToast } from '../state/store.js';
import { getEmpColor, getEmpDisplayInfo, timeToMin, minToTime, calcStayHours, calcLegalBreakMin } from '../utils/helpers.js';

let tempBizLicenseDataUrl = null;

function parseBizLicenseText(rawText) {
  const clean = (rawText || '').replace(/\r/g, '');
  const lines = clean.split('\n').map(l => l.trim()).filter(Boolean);

  const bizNoMatch = clean.match(/(\d{3})\s*-\s*(\d{2})\s*-\s*(\d{5})/);
  const bizNumber = bizNoMatch ? `${bizNoMatch[1]}-${bizNoMatch[2]}-${bizNoMatch[3]}` : '';

  let storeName = '';
  for (const line of lines) {
    const m = line.match(/(?:상\s*호|법\s*인\s*명|상호\(법인명\))\s*[:：]?\s*(.+)/);
    if (m && m[1]) {
      storeName = m[1].replace(/\(주\)|주식회사/g, '').trim();
      break;
    }
  }

  let ownerName = '';
  for (const line of lines) {
    const m = line.match(/(?:성\s*명|대\s*표\s*자)\s*[:：]?\s*([가-힣]{2,5})/);
    if (m && m[1]) {
      ownerName = m[1].trim();
      break;
    }
  }

  let address = '';
  for (const line of lines) {
    const m = line.match(/(?:사\s*업\s*장\s*소\s*재\s*지|소\s*재\s*지|주\s*소)\s*[:：]?\s*(.+)/);
    if (m && m[1]) {
      address = m[1].trim();
      break;
    }
  }

  let bizType = 'general';
  if (/음식|카페|커피|치킨|제과|휴게음식|일반음식|주점|분식|한식|베이커리/.test(clean)) bizType = 'food';
  else if (/소매|편의점|마트|슈퍼|도소매|잡화/.test(clean)) bizType = 'retail';
  else if (/학원|교습|독서실|스터디|교육/.test(clean)) bizType = 'academy';

  return { bizNumber, storeName, ownerName, address, bizType };
}

function applyParsedBizLicenseToForm(prefix, parsed, dataUrl) {
  tempBizLicenseDataUrl = dataUrl || tempBizLicenseDataUrl;
  if (prefix === 'bs' || prefix === 'ob') {
    if (parsed.storeName) document.getElementById(`${prefix}-store-name`).value = parsed.storeName;
    if (parsed.ownerName) document.getElementById(`${prefix}-owner`).value = parsed.ownerName;
    if (parsed.bizNumber) document.getElementById(`${prefix}-bizno`).value = parsed.bizNumber;
    if (parsed.address) document.getElementById(`${prefix}-address`).value = parsed.address;
    if (parsed.bizType) document.getElementById(`${prefix}-biz-type`).value = parsed.bizType;
  } else {
    if (parsed.storeName) document.getElementById('sg-name').value = parsed.storeName;
    if (parsed.ownerName) document.getElementById('sg-owner').value = parsed.ownerName;
    if (parsed.bizNumber) document.getElementById('sg-bizno').value = parsed.bizNumber;
    if (parsed.address) document.getElementById('sg-address').value = parsed.address;
    if (parsed.bizType) {
      document.getElementById('sg-biz-type').value = parsed.bizType;
      onStoreBizTypeChange();
    }
  }

  const statusEl = document.getElementById(`${prefix}-ocr-status`);
  if (statusEl) {
    statusEl.classList.remove('hidden');
    const summaryParts = [
      parsed.storeName ? `상호: <strong>${parsed.storeName}</strong>` : '',
      parsed.bizNumber ? `번호: <strong>${parsed.bizNumber}</strong>` : '',
      parsed.ownerName ? `대표: <strong>${parsed.ownerName}</strong>` : ''
    ].filter(Boolean);

    statusEl.innerHTML = `
      <div class="flex items-center gap-2.5">
        ${dataUrl ? `<img src="${dataUrl}" alt="사업자등록증" class="w-12 h-14 object-cover rounded-lg border border-slate-300 shrink-0" />` : ''}
        <div class="min-w-0 flex-1 space-y-0.5">
          <div class="text-emerald-700 font-black">✅ 사업자등록증 압축 보관 및 자동매핑 완료</div>
          <div class="text-[11px] text-slate-600 truncate">${summaryParts.length > 0 ? summaryParts.join(' · ') : '이미지가 첨부되었습니다. 누락된 항목만 직접 보완해 주세요.'}</div>
        </div>
      </div>
    `;
  }
}

export async function handleBizLicenseUpload(event, prefix = 'sg') {
  const file = event.target.files?.[0];
  if (!file) return;
  event.target.value = '';

  const statusEl = document.getElementById(`${prefix}-ocr-status`);
  if (statusEl) {
    statusEl.classList.remove('hidden');
    statusEl.innerHTML = `<div class="flex items-center gap-2 text-brand-700 font-black"><i class="fa-solid fa-spinner fa-spin"></i> 사업자등록증 이미지 압축 및 문자(OCR) 자동 인식 중...</div>`;
  }

  const reader = new FileReader();
  reader.onload = (e) => {
    const img = new Image();
    img.onload = async () => {
      const canvas = document.createElement('canvas');
      const maxW = 1100;
      let w = img.width, h = img.height;
      if (w > maxW) { h = Math.round((h * maxW) / w); w = maxW; }
      canvas.width = w; canvas.height = h;
      canvas.getContext('2d').drawImage(img, 0, 0, w, h);
      const compressedUrl = canvas.toDataURL('image/jpeg', 0.78);
      tempBizLicenseDataUrl = compressedUrl;

      try {
        if (window.Tesseract) {
          const result = await window.Tesseract.recognize(compressedUrl, 'kor+eng');
          const parsed = parseBizLicenseText(result?.data?.text || '');
          applyParsedBizLicenseToForm(prefix, parsed, compressedUrl);
          showToast('📄 사업자등록증 정보가 자동 매핑되었습니다! 내용을 확인해 주세요.', 'success');
        } else {
          applyParsedBizLicenseToForm(prefix, {}, compressedUrl);
          showToast('📄 사업자등록증 사본이 압축 첨부되었습니다.', 'info');
        }
      } catch (err) {
        console.warn('OCR error:', err);
        applyParsedBizLicenseToForm(prefix, {}, compressedUrl);
        showToast('📄 이미지가 첨부되었습니다. 인식되지 않은 항목은 직접 입력해 주세요.', 'warning');
      }
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
}

export function fillDemoBizLicenseOcr(prefix = 'sg') {
  const demoSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800" viewBox="0 0 600 800"><rect width="600" height="800" fill="#fff"/><rect x="25" y="25" width="550" height="750" fill="none" stroke="#0f172a" stroke-width="3"/><text x="300" y="90" font-family="sans-serif" font-size="26" font-weight="bold" text-anchor="middle">사 업 자 등 록 증</text><text x="65" y="160" font-family="sans-serif" font-size="17">등록번호 : 314-28-77910</text><text x="65" y="205" font-family="sans-serif" font-size="17">상    호 : 바삭치킨 위례역점</text><text x="65" y="250" font-family="sans-serif" font-size="17">성    명 : 강민호</text><text x="65" y="295" font-family="sans-serif" font-size="16">소 재 지 : 경기도 성남시 수정구 위례순환로 42</text><text x="65" y="340" font-family="sans-serif" font-size="16">업    태 : 숙박 및 음식점업 (치킨전문점)</text></svg>`;
  const demoUrl = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(demoSvg);
  const parsed = {
    storeName: '바삭치킨 위례역점',
    ownerName: '강민호',
    bizNumber: '314-28-77910',
    address: '경기도 성남시 수정구 위례순환로 42',
    bizType: 'food'
  };
  applyParsedBizLicenseToForm(prefix, parsed, demoUrl);
  showToast('⚡ 샘플 사업자등록증 정보가 자동 매핑되었습니다!', 'success');
}

// =========================================================================
// DEDICATED ONBOARDING / KAKAO SIGNUP PAGE (사장님 카톡 가입 & 첫 매장 생성)
// =========================================================================
const ONBOARDED_KEY = 'albacheck_pro_onboarded_v1';

export function openOnboardingPage() {
  tempBizLicenseDataUrl = null;
  document.getElementById('ob-step-1')?.classList.remove('hidden');
  document.getElementById('ob-step-2')?.classList.add('hidden');
  const ocrBox = document.getElementById('ob-ocr-status');
  if (ocrBox) { ocrBox.classList.add('hidden'); ocrBox.innerHTML = ''; }
  document.getElementById('onboarding-page')?.classList.remove('hidden');
}

export function closeOnboardingPage() {
  document.getElementById('onboarding-page')?.classList.add('hidden');
}

export function startBossKakaoSignup() {
  // 실제 서비스에서는 Kakao.Auth.authorize() OAuth 리다이렉트 후 콜백 프로필을 수신합니다.
  // 현재는 즉시 체험 가능하도록 카카오 간편인증 완료 상태로 STEP 2 매장 생성 화면으로 이동합니다.
  document.getElementById('ob-owner').value = '김사장';
  document.getElementById('ob-phone').value = '010-2026-1214';
  document.getElementById('ob-store-name').value = '';
  document.getElementById('ob-bizno').value = '';
  document.getElementById('ob-address').value = '';
  document.getElementById('ob-biz-type').value = 'food';
  document.getElementById('ob-size').value = 'under5';

  document.getElementById('ob-step-1')?.classList.add('hidden');
  document.getElementById('ob-step-2')?.classList.remove('hidden');
  showToast('💬 카카오톡 간편 인증이 완료되었습니다! 매장 정보를 입력해 주세요.', 'success');
}

export function backToOnboardingStep1() {
  document.getElementById('ob-step-2')?.classList.add('hidden');
  document.getElementById('ob-step-1')?.classList.remove('hidden');
}

export function submitOnboardingStoreCreate(e, switchMode) {
  e.preventDefault();
  const ownerName = document.getElementById('ob-owner').value.trim();
  const phone = document.getElementById('ob-phone').value.trim();
  const storeName = document.getElementById('ob-store-name').value.trim();
  const bizType = document.getElementById('ob-biz-type')?.value || 'food';
  const bizNumber = document.getElementById('ob-bizno').value.trim();
  const workplaceSize = document.getElementById('ob-size').value;
  const address = document.getElementById('ob-address').value.trim();
  const randCode = 'SHOP-' + Math.floor(1000 + Math.random() * 9000);
  const newStoreId = 'store-' + Date.now();

  state.rootData.stores.push({
    id: newStoreId,
    inviteCode: randCode,
    workplaceSize,
    storeGps: {
      name: storeName,
      bizType,
      ownerName,
      bizNumber,
      phone,
      address,
      lat: 37.444916,
      lng: 127.138868,
      radius: 100,
      bizLicenseImg: tempBizLicenseDataUrl || null
    },
    employees: [],
    attendances: [],
    activeShifts: {}
  });

  state.rootData.activeStoreId = newStoreId;
  state.uiState.authRole = 'boss';
  syncCurrentStoreRef();
  saveData();
  localStorage.setItem(ONBOARDED_KEY, '1');
  closeOnboardingPage();
  if (typeof switchMode === 'function') switchMode('boss');
  showToast(`🎉 [${storeName}] 매장 생성 완료! 이제 카톡 초대링크로 알바생을 초대하세요.`, 'success');
}

export function enterDemoAsBoss(switchMode) {
  localStorage.setItem(ONBOARDED_KEY, '1');
  state.uiState.authRole = 'boss';
  syncCurrentStoreRef();
  closeOnboardingPage();
  if (typeof switchMode === 'function') switchMode('boss');
  showToast('👀 샘플 매장(케어카페 성남점) 체험 모드로 입장했습니다.', 'info');
}

export function shouldShowOnboardingOnBoot() {
  return !localStorage.getItem(ONBOARDED_KEY);
}

export function openMobileMoreDrawer() {
  if (state.uiState.authRole !== 'boss' || state.uiState.mode !== 'boss') return;
  if (state.appData) {
    const sub = document.getElementById('drawer-store-subtitle');
    if (sub) sub.textContent = `${state.appData.storeGps.name} · 초대코드 ${state.appData.inviteCode}`;
  }
  document.getElementById('mobile-more-drawer')?.classList.remove('hidden');
}

export function closeMobileMoreDrawer() {
  document.getElementById('mobile-more-drawer')?.classList.add('hidden');
}

export function openAuthGateModal() {
  const listEl = document.getElementById('auth-worker-list');
  if (!listEl || !state.rootData) return;

  let html = '';
  state.rootData.stores.forEach(store => {
    html += `<div class="text-[11px] font-black text-brand-700 pt-1">🏪 ${store.storeGps.name} (코드: ${store.inviteCode})</div>`;
    html += store.employees.map(emp => {
      const col = getEmpColor(emp);
      const disp = getEmpDisplayInfo(emp, store.employees);
      const isCurrent = state.uiState.authRole === 'worker' && state.uiState.authStoreId === store.id && state.uiState.authWorkerId === emp.id;
      return `
        <button onclick="loginAsWorker('${store.id}', ${emp.id})" class="w-full p-2.5 rounded-2xl border-2 ${isCurrent ? 'border-emerald-600 bg-emerald-50' : 'border-slate-200 hover:border-brand-400 bg-white'} text-left transition-all flex items-center justify-between">
          <div class="flex items-center gap-2.5">
            <div class="w-8 h-8 rounded-xl ${col.bg} ${col.text} font-black text-xs flex items-center justify-center border ${col.border} shrink-0">${disp.avatarText}</div>
            <div>
              <div class="font-black text-slate-900 text-xs">${disp.uniqueName} <span class="text-[11px] font-bold text-slate-500">(${emp.role})</span></div>
              <div class="text-[10px] font-semibold text-slate-500">${store.storeGps.name} 소속</div>
            </div>
          </div>
          <span class="text-xs font-extrabold ${isCurrent ? 'text-emerald-700' : 'text-brand-600'}">${isCurrent ? '접속중' : '로그인 →'}</span>
        </button>
      `;
    }).join('');
  });

  listEl.innerHTML = html;
  document.getElementById('auth-gate-modal')?.classList.remove('hidden');
}

export function closeAuthGateModal() {
  document.getElementById('auth-gate-modal')?.classList.add('hidden');
}

export function loginAsBoss(switchMode) {
  state.uiState.authRole = 'boss';
  syncCurrentStoreRef();
  closeAuthGateModal();
  if (typeof switchMode === 'function') switchMode('boss');
  showToast('👔 사장님 계정으로 접속되었습니다.', 'success');
}

export function loginAsWorker(storeId, empId, switchMode) {
  const targetStore = state.rootData.stores.find(s => s.id === storeId);
  const emp = targetStore?.employees.find(e => e.id === empId);
  if (!targetStore || !emp) return;

  state.uiState.authRole = 'worker';
  state.uiState.authStoreId = targetStore.id;
  state.uiState.authWorkerId = emp.id;
  state.uiState.selectedWorkerId = emp.id;
  syncCurrentStoreRef();
  closeAuthGateModal();
  if (typeof switchMode === 'function') switchMode('worker');
  showToast(`🙋‍♂️ [${targetStore.storeGps.name}] ${emp.name}님 전용 화면입니다.`, 'success');
}

export function openBossSignupWizard() {
  closeAuthGateModal();
  tempBizLicenseDataUrl = null;
  const ocrBox = document.getElementById('bs-ocr-status');
  if (ocrBox) { ocrBox.classList.add('hidden'); ocrBox.innerHTML = ''; }
  ['bs-owner', 'bs-phone', 'bs-store-name', 'bs-bizno', 'bs-address'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
  const bizTypeEl = document.getElementById('bs-biz-type');
  if (bizTypeEl) bizTypeEl.value = 'food';
  const sizeEl = document.getElementById('bs-size');
  if (sizeEl) sizeEl.value = 'under5';
  document.getElementById('boss-signup-modal')?.classList.remove('hidden');
}

export function closeBossSignupWizard() {
  document.getElementById('boss-signup-modal')?.classList.add('hidden');
}

export function submitBossSignupAndCreateStore(e, switchMode) {
  e.preventDefault();
  const ownerName = document.getElementById('bs-owner').value.trim();
  const phone = document.getElementById('bs-phone').value.trim();
  const storeName = document.getElementById('bs-store-name').value.trim();
  const bizType = document.getElementById('bs-biz-type')?.value || 'food';
  const bizNumber = document.getElementById('bs-bizno').value.trim();
  const workplaceSize = document.getElementById('bs-size').value;
  const address = document.getElementById('bs-address').value.trim();
  const randCode = 'SHOP-' + Math.floor(1000 + Math.random() * 9000);
  const newStoreId = 'store-' + Date.now();

  state.rootData.stores.push({
    id: newStoreId,
    inviteCode: randCode,
    workplaceSize,
    storeGps: {
      name: storeName,
      bizType,
      ownerName,
      bizNumber,
      phone,
      address,
      lat: 37.444916,
      lng: 127.138868,
      radius: 100,
      bizLicenseImg: tempBizLicenseDataUrl || null
    },
    employees: [],
    attendances: [],
    activeShifts: {}
  });

  state.rootData.activeStoreId = newStoreId;
  state.uiState.authRole = 'boss';
  syncCurrentStoreRef();
  saveData();
  closeBossSignupWizard();
  if (typeof switchMode === 'function') switchMode('boss');
  showToast(`🎉 [${storeName}] 매장 개설 완료! 초대코드(${randCode})로 알바생을 초대하세요.`, 'success');
}

export function openInviteSignupModal() {
  closeAuthGateModal();
  const sel = document.getElementById('inv-store-select');
  if (sel && state.rootData) {
    sel.innerHTML = state.rootData.stores.map(s => `<option value="${s.id}">[${s.inviteCode}] ${s.storeGps.name}</option>`).join('');
    sel.value = state.appData.id;
  }
  ['inv-name', 'inv-phone', 'inv-bank', 'inv-account'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
  updateInviteStoreCard();
  document.getElementById('invite-signup-modal')?.classList.remove('hidden');
}

export function closeInviteSignupModal() {
  document.getElementById('invite-signup-modal')?.classList.add('hidden');
}

export function updateInviteStoreCard() {
  const st = state.rootData.stores.find(s => s.id === document.getElementById('inv-store-select')?.value);
  const preview = document.getElementById('inv-store-preview');
  if (!st || !preview) return;
  const bizInfo = BUSINESS_REQUIRED_DOCS[st.storeGps.bizType || 'food'] || BUSINESS_REQUIRED_DOCS.food;
  preview.innerHTML = `
    <div>• 사업장명: <strong class="text-slate-900">${st.storeGps.name}</strong> (대표: ${st.storeGps.ownerName || '사장님'})</div>
    <div>• 근무지 주소: ${st.storeGps.address || '-'}</div>
    <div>• 필수 제출 서류: <strong class="text-amber-900">${bizInfo.docs.map(d => d.name).join(', ')}</strong></div>
    <div>• GPS 출퇴근 허용 반경: ${st.storeGps.radius}m</div>
  `;
}

export function submitInviteSignup(e, switchMode) {
  e.preventDefault();
  const st = state.rootData.stores.find(s => s.id === document.getElementById('inv-store-select').value);
  if (!st) return;

  const name = document.getElementById('inv-name').value.trim();
  const phone = document.getElementById('inv-phone').value.trim();
  const bank = document.getElementById('inv-bank').value.trim();
  const account = document.getElementById('inv-account').value.trim();

  let emp = st.employees.find(x => x.name === name && (x.phone === phone || !x.phone));
  if (emp) {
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
      contracts: []
    };
    st.employees.push(emp);
  }
  saveData();
  closeInviteSignupModal();
  loginAsWorker(st.id, emp.id, switchMode);
  showToast(`🎉 [${st.storeGps.name}] 카카오 인증 및 직원 연결 완료!`, 'success');
}

export function openInviteShareModal() {
  const g = state.appData.storeGps;
  const bizInfo = BUSINESS_REQUIRED_DOCS[g.bizType || 'food'] || BUSINESS_REQUIRED_DOCS.food;
  const inviteUrl = `https://albacheck.pro/join?store=${state.appData.inviteCode}`;
  const ta = document.getElementById('invite-share-text');
  if (ta) {
    ta.value =
`[알바체크 PRO] ${g.name} 직원 초대 안내
안녕하세요! ${g.name}입니다.
아래 전용 링크를 눌러 카카오톡 간편 인증 후 출퇴근 체크 및 급여명세서를 확인해 주세요.

▶ 매장 전용 접속 링크: ${inviteUrl}
▶ 매장 초대코드: ${state.appData.inviteCode}
▶ 필수 준비 서류(${bizInfo.label}): ${bizInfo.docs.map(d => d.name).join(', ')}`;
  }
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
  const g = state.appData.storeGps;
  const bizInfo = BUSINESS_REQUIRED_DOCS[g.bizType || 'food'] || BUSINESS_REQUIRED_DOCS.food;
  const body = document.getElementById('worker-mystore-body');
  if (body) {
    body.innerHTML = `
      <div class="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 space-y-1">
        <div class="text-xs font-black text-emerald-700">현재 소속 근무지</div>
        <div class="text-lg font-black text-slate-900">${g.name}</div>
        <div class="text-xs text-slate-600">업종: <strong>${bizInfo.label}</strong> · 초대코드: <strong>${state.appData.inviteCode}</strong></div>
      </div>
      <div class="space-y-2 p-3.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs">
        <div class="flex justify-between"><span class="text-slate-500">대표자명:</span><span class="font-black text-slate-900">${g.ownerName || '-'}</span></div>
        <div class="flex justify-between"><span class="text-slate-500">매장 연락처:</span><span class="font-bold text-slate-800">${g.phone || '-'}</span></div>
        <div class="pt-1 border-t border-slate-200"><span class="text-slate-500 block mb-0.5">근무지 주소:</span><span class="font-bold text-slate-900">${g.address || '-'}</span></div>
        <div class="pt-1 border-t border-slate-200 flex justify-between"><span class="text-slate-500">GPS 출퇴근 반경:</span><span class="font-black text-emerald-700">${g.radius}m 이내 인증</span></div>
        <div class="pt-1 border-t border-slate-200"><span class="text-slate-500 block mb-0.5">필수 제출 서류:</span><span class="font-black text-amber-900">${bizInfo.docs.map(d => d.name).join(', ')}</span></div>
      </div>
    `;
  }
  document.getElementById('worker-mystore-modal')?.classList.remove('hidden');
}

export function closeWorkerMyStoreModal() {
  document.getElementById('worker-mystore-modal')?.classList.add('hidden');
}

export function openStoreInfoModal(isNewStore = false) {
  const modal = document.getElementById('store-gps-modal');
  if (!modal) return;
  const newFlag = isNewStore === true || isNewStore === 'true';
  tempBizLicenseDataUrl = null;
  const ocrBox = document.getElementById('sg-ocr-status');
  if (ocrBox) { ocrBox.classList.add('hidden'); ocrBox.innerHTML = ''; }

  document.getElementById('sg-is-new').value = newFlag ? 'true' : 'false';
  document.getElementById('sg-modal-title').textContent = newFlag
    ? '🏪 신규 매장 등록 — 독립 데이터 공간 생성'
    : '🏪 매장 정보 수정 및 GPS 설정';

  const curGps = state.appData?.storeGps || {
    name: '', bizType: 'food', ownerName: '', bizNumber: '', phone: '', address: '',
    lat: 37.444916, lng: 127.138868, radius: 100
  };

  if (newFlag) {
    const randCode = 'SHOP-' + Math.floor(1000 + Math.random() * 9000);
    document.getElementById('sg-name').value = '';
    document.getElementById('sg-biz-type').value = 'food';
    document.getElementById('sg-owner').value = curGps.ownerName || '';
    document.getElementById('sg-bizno').value = '';
    document.getElementById('sg-phone').value = '';
    document.getElementById('sg-address').value = '';
    document.getElementById('sg-lat').value = curGps.lat || 37.444916;
    document.getElementById('sg-lng').value = curGps.lng || 127.138868;
    document.getElementById('sg-radius').value = '100';
    document.getElementById('sg-invite-code-badge').textContent = randCode;
  } else {
    document.getElementById('sg-name').value = curGps.name || '';
    document.getElementById('sg-biz-type').value = curGps.bizType || 'food';
    document.getElementById('sg-owner').value = curGps.ownerName || '';
    document.getElementById('sg-bizno').value = curGps.bizNumber || '';
    document.getElementById('sg-phone').value = curGps.phone || '';
    document.getElementById('sg-address').value = curGps.address || '';
    document.getElementById('sg-lat').value = curGps.lat || 37.444916;
    document.getElementById('sg-lng').value = curGps.lng || 127.138868;
    document.getElementById('sg-radius').value = String(curGps.radius || 100);
    document.getElementById('sg-invite-code-badge').textContent = state.appData?.inviteCode || 'CARE-7291';
    if (curGps.bizLicenseImg && ocrBox) {
      tempBizLicenseDataUrl = curGps.bizLicenseImg;
      ocrBox.classList.remove('hidden');
      ocrBox.innerHTML = `
        <div class="flex items-center gap-2.5">
          <img src="${curGps.bizLicenseImg}" alt="사업자등록증" class="w-10 h-12 object-cover rounded-lg border border-slate-300 shrink-0" />
          <div class="text-xs font-bold text-slate-700">📎 등록된 사업자등록증 사본 보관 중</div>
        </div>
      `;
    }
  }
  onStoreBizTypeChange();
  modal.classList.remove('hidden');
}

export function closeStoreInfoModal() {
  document.getElementById('store-gps-modal')?.classList.add('hidden');
}

export function onStoreBizTypeChange() {
  const bType = document.getElementById('sg-biz-type')?.value || 'food';
  const info = BUSINESS_REQUIRED_DOCS[bType] || BUSINESS_REQUIRED_DOCS.food;
  const hintEl = document.getElementById('sg-req-docs-hint');
  if (hintEl) {
    hintEl.innerHTML = `📌 <strong>필수 제출 서류:</strong> ${info.docs.map(d => d.name).join(', ')}<br/><span class="text-[11px] font-semibold">${info.notice}</span>`;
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
  const storePayload = {
    name: document.getElementById('sg-name').value.trim(),
    bizType: document.getElementById('sg-biz-type')?.value || 'food',
    ownerName: document.getElementById('sg-owner').value.trim(),
    bizNumber: document.getElementById('sg-bizno').value.trim(),
    phone: document.getElementById('sg-phone').value.trim(),
    address: document.getElementById('sg-address').value.trim(),
    lat: Number(document.getElementById('sg-lat').value),
    lng: Number(document.getElementById('sg-lng').value),
    radius: Number(document.getElementById('sg-radius').value),
    bizLicenseImg: tempBizLicenseDataUrl || (!isNew ? state.appData?.storeGps?.bizLicenseImg : null) || null
  };

  if (isNew) {
    const newStoreId = 'store-' + Date.now();
    state.rootData.stores.push({
      id: newStoreId,
      inviteCode,
      workplaceSize: 'under5',
      storeGps: storePayload,
      employees: [],
      attendances: [],
      activeShifts: {}
    });
    state.rootData.activeStoreId = newStoreId;
    syncCurrentStoreRef();
    saveData();
    closeStoreInfoModal();
    if (typeof renderAll === 'function') renderAll();
    showToast(`🎉 신규 매장 [${storePayload.name}] 개설 완료! (초대코드: ${inviteCode})`, 'success');
  } else {
    state.appData.storeGps = storePayload;
    saveData();
    closeStoreInfoModal();
    if (typeof renderAll === 'function') renderAll();
    showToast(`🏪 [${storePayload.name}] 매장 정보가 저장되었습니다.`, 'success');
  }
}

export function approveAttendanceFull(attId, renderAll) {
  const rec = state.appData.attendances.find(a => a.id === attId);
  if (!rec) return;
  rec.approvedStart = rec.actualStart;
  rec.approvedEnd = rec.actualEnd;
  rec.breakMin = calcLegalBreakMin(calcStayHours(rec.approvedStart, rec.approvedEnd));
  rec.approvalStatus = 'approved_full';
  saveData();
  if (typeof renderAll === 'function') renderAll();
  showToast(`✅ 실제 근무시간(${rec.actualStart}~${rec.actualEnd}) 전체가 인정되었습니다.`, 'success');
}

export function rejectAttendanceExtra(attId, renderAll) {
  const rec = state.appData.attendances.find(a => a.id === attId);
  if (!rec) return;
  rec.approvedStart = rec.scheduledStart;
  rec.approvedEnd = rec.scheduledEnd;
  rec.breakMin = calcLegalBreakMin(calcStayHours(rec.approvedStart, rec.approvedEnd));
  rec.approvalStatus = 'rejected';
  saveData();
  if (typeof renderAll === 'function') renderAll();
  showToast(`❌ 초과 시간이 미인정되어 계약시간(${rec.scheduledStart}~${rec.scheduledEnd})으로 확정되었습니다.`);
}

export function openPartialApproveModal(attId) {
  const rec = state.appData.attendances.find(a => a.id === attId);
  if (!rec) return;
  const emp = state.appData.employees.find(e => e.id === rec.empId);
  document.getElementById('pa-att-id').value = rec.id;
  document.getElementById('pa-start').value = rec.approvedStart;
  document.getElementById('pa-end').value = rec.approvedEnd;
  document.getElementById('pa-summary-box').innerHTML = `
    <div>대상 직원: <strong class="text-slate-900">${emp ? emp.name : ''}</strong> (${rec.date})</div>
    <div>계약 근무시간: <strong class="text-indigo-800">${rec.scheduledStart} ~ ${rec.scheduledEnd}</strong></div>
    <div>실제 GPS 기록: <strong class="text-rose-700">${rec.actualStart} ~ ${rec.actualEnd}</strong></div>
  `;
  updatePartialPreview();
  document.getElementById('partial-approve-modal')?.classList.remove('hidden');
}

export function closePartialApproveModal() {
  document.getElementById('partial-approve-modal')?.classList.add('hidden');
}

export function applyQuickPartial(extraEarlyMin) {
  const rec = state.appData.attendances.find(a => a.id === Number(document.getElementById('pa-att-id').value));
  if (!rec) return;
  const targetS = Math.max(timeToMin(rec.actualStart), timeToMin(rec.scheduledStart) - extraEarlyMin);
  document.getElementById('pa-start').value = minToTime(targetS);
  document.getElementById('pa-end').value = rec.scheduledEnd;
  updatePartialPreview();
}

export function applyQuickPartialFull() {
  const rec = state.appData.attendances.find(a => a.id === Number(document.getElementById('pa-att-id').value));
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
  const rec = state.appData.attendances.find(a => a.id === Number(document.getElementById('pa-att-id').value));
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

export function openResetConfirm() {
  document.getElementById('reset-modal')?.classList.remove('hidden');
}

export function closeResetConfirm() {
  document.getElementById('reset-modal')?.classList.add('hidden');
}

export function executeResetData(switchMode) {
  state.rootData = StorageService.resetRootData();
  state.uiState.authRole = 'boss';
  syncCurrentStoreRef();
  closeResetConfirm();
  if (typeof switchMode === 'function') switchMode('boss');
  showToast('2026년 12월 초기 샘플 데이터로 복원되었습니다.', 'success');
}