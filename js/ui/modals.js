import { EMP_COLORS, LEGAL_MIN_WAGE_2026, TODAY_STR, BUSINESS_REQUIRED_DOCS } from '../config/constants.js';
import { StorageService } from '../services/storage.js';
import { state, syncCurrentStoreRef, saveData, showToast } from '../state/store.js';
import { getEmpColor, getEmpDisplayInfo, timeToMin, minToTime, calcStayHours, calcLegalBreakMin, formatKoreanPhone } from '../utils/helpers.js';
import { makeAtt } from '../utils/laborEngine.js';

let tempBizLicenseDataUrl = null;
const ONBOARDED_KEY = 'albacheck_pro_onboarded_v1';
const WORKER_DEVICE_INVITE_KEY = 'albacheck_pro_worker_invite_code_v1';

// =========================================================================
// 사업자등록증 OCR 파싱 및 자동매핑
// =========================================================================
function cleanExtractedField(val) {
  return (val || '')
    .replace(/^[\s:：;|\-\]\)\.\,]+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseBizLicenseText(rawText) {
  const clean = (rawText || '').replace(/\r/g, '');
  const lines = clean.split('\n').map(l => l.trim()).filter(Boolean);

  // 1. 사업자등록번호 (000-00-00000)
  const bizNoMatch = clean.match(/(\d{3})\s*[-–—]\s*(\d{2})\s*[-–—]\s*(\d{5})/);
  const bizNumber = bizNoMatch ? `${bizNoMatch[1]}-${bizNoMatch[2]}-${bizNoMatch[3]}` : '';

  // 2. 상호명 / 법인명(단체명) — 라벨 괄호·콜론 잔여물 완전 제거
  let storeName = '';
  const storeLabelRe = /^(?:상\s*호|법\s*인\s*명|단\s*체\s*명)(?:\s*[\(\[\{]?\s*(?:법\s*인\s*명|단\s*체\s*명|상\s*호)\s*[\)\]\}]?)?\s*[:：;|]?\s*(.*)$/;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/사업자등록증|등록번호|소재지|종목|업태/.test(line)) continue;
    const m = line.match(storeLabelRe);
    if (m) {
      let candidate = cleanExtractedField(m[1]);
      // 같은 줄에 값이 없으면 다음 줄 확인
      if (!candidate && lines[i + 1] && !/^(?:성\s*명|대\s*표\s*자|개\s*업|생\s*년|주\s*소|사\s*업\s*장)/.test(lines[i + 1])) {
        candidate = cleanExtractedField(lines[i + 1]);
      }
      // 혹시 남은 (단체명), (법인명), (상호) 접두어 및 콜론 제거
      candidate = candidate
        .replace(/^[\(\[\{]?\s*(?:단\s*체\s*명|법\s*인\s*명|상\s*호)\s*[\)\]\}]?\s*[:：;|]?\s*/g, '')
        .replace(/\s*(?:대\s*표\s*자|성\s*명)\s*[:：;|]?.*$/, '')
        .trim();
      if (candidate) {
        storeName = candidate;
        break;
      }
    }
  }

  // 3. 대표자 / 성명 — 글자 사이 공백(예: 홍 길 동), 괄호 라벨, 다음 줄까지 유연 추출
  let ownerName = '';
  const ownerLabelRe = /(?:대\s*표\s*자|성\s*명)(?:\s*[\(\[\{]?\s*(?:성\s*명|대\s*표\s*자)\s*[\)\]\}]?)?\s*[:：;|]?\s*(.*)$/;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // '법인명' 등의 줄과 혼동 방지
    if (/법\s*인\s*명|상\s*호|세\s*무\s*서\s*장/.test(line) && !/대\s*표\s*자/.test(line)) continue;
    const m = line.match(ownerLabelRe);
    if (m) {
      let rawVal = cleanExtractedField(m[1]);
      if (!rawVal && lines[i + 1]) {
        rawVal = cleanExtractedField(lines[i + 1]);
      }
      // '외 1명', '생년월일', '개업연월일' 등 뒤따르는 항목 제거
      rawVal = rawVal
        .replace(/^[\(\[\{]?\s*(?:성\s*명|대\s*표\s*자)\s*[\)\]\}]?\s*[:：;|]?\s*/g, '')
        .replace(/(?:외\s*\d+\s*명|생\s*년\s*월\s*일|개\s*업|주\s*민|법\s*인\s*등\s*록).*$/, '')
        .trim();
      // 한글 이름 추출 (공백 포함 2~5자 허용: 예 '김 철 수' -> '김철수')
      const korNameMatch = rawVal.match(/([가-힣](?:\s?[가-힣]){1,4})/);
      if (korNameMatch) {
        const compactName = korNameMatch[1].replace(/\s+/g, '');
        if (compactName.length >= 2 && compactName.length <= 5 && !/^(?:대표자|성명|법인명|단체명|사업장)$/.test(compactName)) {
          ownerName = compactName;
          break;
        }
      }
    }
  }

  // 4. 사업장 소재지(주소)
  let address = '';
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const m = line.match(/(?:사\s*업\s*장\s*소\s*재\s*지|소\s*재\s*지|주\s*소)\s*[:：;|]?\s*(.+)/);
    if (m && m[1]) {
      address = cleanExtractedField(m[1]);
      // 주소가 다음 줄에 이어지는 경우(동/호수 등) 보조 결합
      if (lines[i + 1] && !/^(?:본\s*점|사\s*업\s*의|업\s*태|종\s*목|교\s*부|발\s*급|법\s*인)/.test(lines[i + 1]) && /층|호|동|로|길|\d/.test(lines[i + 1])) {
        if (address.length < 40) address = `${address} ${lines[i + 1]}`.trim();
      }
      break;
    }
  }

  // 5. 업태 · 종목 영역만 분리해서 업종 정밀 매핑
  let bizCategoryText = '';
  const bizSectionIdx = lines.findIndex(l => /사\s*업\s*의\s*종\s*류|업\s*태|종\s*목/.test(l));
  if (bizSectionIdx !== -1) {
    // 사업의 종류 ~ 발급사유/교부사유 직전까지만 추출
    const sliceLines = [];
    for (let i = bizSectionIdx; i < Math.min(lines.length, bizSectionIdx + 8); i++) {
      if (/발\s*급\s*사\s*유|교\s*부\s*사\s*유|공\s*동\s*사\s*업\s*자|국\s*세\s*청/.test(lines[i])) break;
      sliceLines.push(lines[i]);
    }
    bizCategoryText = sliceLines.join(' ');
  }

  const targetBizText = bizCategoryText || '';
  let bizType = 'general';

  // 우선순위: 요식업 -> 학원/교육 -> 오프라인 편의점·마트·소매 -> 그 외(서비스·복지·IT·제조·도매·전자상거래 등)는 일반 사업장
  const isFood = /(?:일반\s*음식|휴게\s*음식|음식점|카페|커피|치킨|제과|베이커리|주점|분식|한식|중식|일식|양식|식당|요식|호프|피자|버거)/.test(targetBizText);
  const isAcademy = /(?:학원|교습소|독서실|스터디\s*카페|보습|입시|어학원|교습)/.test(targetBizText);
  const isOfflineRetail = /(?:편의점|슈퍼마켓|대형마트|마트|잡화점|종합\s*소매|음식료품\s*소매|체인가맹)/.test(targetBizText);
  const isNonRetailService = /(?:서비스|보건|사회\s*복지|복지|요양|케어|의료|정보\s*통신|소프트웨어|전자\s*상거래|통신\s*판매|제조|건설|운수|부동산|컨설팅|협회|단체)/.test(targetBizText);

  if (isFood) {
    bizType = 'food';
  } else if (isAcademy) {
    bizType = 'academy';
  } else if (isOfflineRetail && !isNonRetailService) {
    bizType = 'retail';
  } else {
    bizType = 'general';
  }

  return { bizNumber, storeName, ownerName, address, bizType, bizCategoryText };
}

function applyParsedBizLicenseToForm(prefix, parsed, dataUrl) {
  tempBizLicenseDataUrl = dataUrl || tempBizLicenseDataUrl;
  if (prefix === 'bs' || prefix === 'ob') {
    if (parsed.storeName && document.getElementById(`${prefix}-store-name`)) document.getElementById(`${prefix}-store-name`).value = parsed.storeName;
    if (parsed.ownerName && document.getElementById(`${prefix}-owner`)) document.getElementById(`${prefix}-owner`).value = parsed.ownerName;
    if (parsed.bizNumber && document.getElementById(`${prefix}-bizno`)) document.getElementById(`${prefix}-bizno`).value = parsed.bizNumber;
    if (parsed.address && document.getElementById(`${prefix}-address`)) document.getElementById(`${prefix}-address`).value = parsed.address;
    if (parsed.bizType && document.getElementById(`${prefix}-biz-type`)) document.getElementById(`${prefix}-biz-type`).value = parsed.bizType;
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
    const bizLabel = BUSINESS_REQUIRED_DOCS[parsed.bizType || 'general']?.label || '기타 일반 사업장';
    const summaryParts = [
      parsed.storeName ? `상호: <strong>${parsed.storeName}</strong>` : '',
      parsed.ownerName ? `대표: <strong>${parsed.ownerName}</strong>` : `<span class="text-amber-700">대표자 직접확인</span>`,
      parsed.bizNumber ? `번호: <strong>${parsed.bizNumber}</strong>` : '',
      `업종: <strong>${bizLabel}</strong>`
    ].filter(Boolean);

    statusEl.innerHTML = `
      <div class="flex items-center gap-2.5">
        ${dataUrl ? `<img src="${dataUrl}" alt="사업자등록증" class="w-12 h-14 object-cover rounded-lg border border-slate-300 shrink-0" />` : ''}
        <div class="min-w-0 flex-1 space-y-0.5">
          <div class="text-emerald-700 font-black">✅ 사업자등록증 압축 보관 및 자동매핑 완료</div>
          <div class="text-[11px] text-slate-600 leading-snug">${summaryParts.join(' · ')}</div>
          <div class="text-[11px] font-bold text-brand-700">📱 전화번호는 사업자등록증에 없으므로 아래 입력란에 직접 입력해 주세요.</div>
        </div>
      </div>
    `;
  }
}

/**
 * OCR 인식률 향상을 위한 고해상도·고대비 흑백 전처리 캔버스 생성
 */
function createOcrPreprocessedUrl(img) {
  const canvas = document.createElement('canvas');
  const maxW = 1800;
  let w = img.width, h = img.height;
  if (w > maxW) { h = Math.round((h * maxW) / w); w = maxW; }
  else if (w < 1000) { const scale = Math.min(2, 1200 / Math.max(1, w)); w = Math.round(w * scale); h = Math.round(h * scale); }
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);

  try {
    const imgData = ctx.getImageData(0, 0, w, h);
    const data = imgData.data;
    for (let i = 0; i < data.length; i += 4) {
      // 그레이스케일 변환 + 대비 강조 (한글 자소 선명화)
      const gray = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      const enhanced = gray < 165 ? Math.max(0, gray * 0.72) : Math.min(255, gray * 1.15);
      data[i] = data[i + 1] = data[i + 2] = enhanced;
    }
    ctx.putImageData(imgData, 0, 0);
  } catch (e) {
    // 픽셀 접근 불가 시 원본 캔버스 그대로 사용
  }
  return canvas.toDataURL('image/png');
}

export async function handleBizLicenseUpload(event, prefix = 'sg') {
  const file = event.target.files?.[0];
  if (!file) return;
  event.target.value = '';

  const statusEl = document.getElementById(`${prefix}-ocr-status`);
  if (statusEl) {
    statusEl.classList.remove('hidden');
    statusEl.innerHTML = `<div class="flex items-center gap-2 text-brand-700 font-black"><i class="fa-solid fa-spinner fa-spin"></i> 사업자등록증 고대비 보정 및 문자(OCR) 정밀 인식 중...</div>`;
  }

  const reader = new FileReader();
  reader.onload = (e) => {
    const img = new Image();
    img.onload = async () => {
      // 1. 보관용 경량 압축 이미지
      const saveCanvas = document.createElement('canvas');
      const maxW = 1100;
      let w = img.width, h = img.height;
      if (w > maxW) { h = Math.round((h * maxW) / w); w = maxW; }
      saveCanvas.width = w; saveCanvas.height = h;
      saveCanvas.getContext('2d').drawImage(img, 0, 0, w, h);
      const compressedUrl = saveCanvas.toDataURL('image/jpeg', 0.78);
      tempBizLicenseDataUrl = compressedUrl;

      // 2. OCR 전용 고대비 전처리 이미지
      const ocrImageUrl = createOcrPreprocessedUrl(img);

      try {
        if (window.Tesseract) {
          const result = await window.Tesseract.recognize(ocrImageUrl, 'kor+eng');
          const parsed = parseBizLicenseText(result?.data?.text || '');
          applyParsedBizLicenseToForm(prefix, parsed, compressedUrl);
          showToast('📄 사업자등록증 정보가 정밀 매핑되었습니다! 내용을 확인해 주세요.', 'success');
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
// 전용 가입 페이지 (사장님 카카오톡 간편가입 & 알바생 전용 시작 화면)
// =========================================================================
export function openOnboardingPage(workerOnlyStore = null) {
  tempBizLicenseDataUrl = null;
  document.getElementById('ob-step-1')?.classList.remove('hidden');
  document.getElementById('ob-step-2')?.classList.add('hidden');
  const ocrBox = document.getElementById('ob-ocr-status');
  if (ocrBox) { ocrBox.classList.add('hidden'); ocrBox.innerHTML = ''; }

  // 알바생 전용 기기/로그아웃 상태인지 판별
  const savedWorkerInviteCode = localStorage.getItem(WORKER_DEVICE_INVITE_KEY);
  const resolvedWorkerStore = workerOnlyStore || (savedWorkerInviteCode ? findStoreByInviteCode(savedWorkerInviteCode) : null);
  const isWorkerOnly = Boolean(resolvedWorkerStore || savedWorkerInviteCode);

  const badgeEl = document.getElementById('ob-top-badge');
  const titleEl = document.getElementById('ob-main-title');
  const descEl = document.getElementById('ob-main-desc');
  const bossBtn = document.getElementById('btn-ob-boss-signup');
  const workerBtn = document.getElementById('btn-ob-worker-start');
  const featureEl = document.getElementById('ob-feature-list');
  const demoWrap = document.getElementById('ob-demo-wrap');

  if (isWorkerOnly) {
    const storeName = resolvedWorkerStore?.storeGps?.name || '소속 근무지';
    if (badgeEl) badgeEl.textContent = `🏪 ${storeName} · 알바생 전용`;
    if (titleEl) titleEl.textContent = `${storeName} 알바체크`;
    if (descEl) {
      descEl.innerHTML = `사장님이 보내주신 초대 매장으로 바로 연결됩니다.<br/><strong>카카오톡 간편 인증</strong>으로 출퇴근과 급여를 확인하세요.`;
    }
    bossBtn?.classList.add('hidden');
    demoWrap?.classList.add('hidden');
    if (workerBtn) {
      workerBtn.className = 'w-full py-4 px-5 rounded-2xl bg-kakao-yellow hover:brightness-95 text-kakao-brown font-black text-sm sm:text-base shadow-md transition-all flex items-center justify-center gap-2';
      workerBtn.innerHTML = `<i class="fa-solid fa-comment text-lg"></i> ${storeName} 알바생 로그인 · 시작하기`;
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
      descEl.innerHTML = `복잡한 절차 없이 <strong>카카오톡 3초 가입</strong> 후<br/>사업자등록증 사진 한 장으로 매장을 바로 개설하세요.`;
    }
    bossBtn?.classList.remove('hidden');
    demoWrap?.classList.remove('hidden');
    if (workerBtn) {
      workerBtn.className = 'w-full py-3.5 px-5 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white font-black text-xs sm:text-sm transition-all flex items-center justify-center gap-2';
      workerBtn.innerHTML = `🙋‍♂️ 알바생 초대링크로 시작하기`;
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

export function startBossKakaoSignup() {
  document.getElementById('ob-owner').value = '김사장';
  const phoneEl = document.getElementById('ob-phone');
  if (phoneEl) {
    phoneEl.value = '';
    phoneEl.classList.remove('border-rose-500', 'bg-rose-50');
  }
  document.getElementById('ob-phone-error')?.classList.add('hidden');
  document.getElementById('ob-store-name').value = '';
  document.getElementById('ob-bizno').value = '';
  document.getElementById('ob-address').value = '';
  document.getElementById('ob-biz-type').value = 'food';
  document.getElementById('ob-size').value = 'under5';
  const planEl = document.getElementById('ob-plan');
  if (planEl) planEl.value = 'pro_trial';

  document.getElementById('ob-step-1')?.classList.add('hidden');
  document.getElementById('ob-step-2')?.classList.remove('hidden');
  showToast('💬 카카오톡 인증 완료! 사업자등록증을 올리신 뒤 휴대폰 번호를 직접 입력해 주세요.', 'success');
}

export function backToOnboardingStep1() {
  document.getElementById('ob-step-2')?.classList.add('hidden');
  document.getElementById('ob-step-1')?.classList.remove('hidden');
}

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
      promoNote: '신규 가입 PRO 30일 무료체험',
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
        depositor: ownerName,
        phone,
        memo: '신규 매장 개설 시 구독 신청',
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

export function submitOnboardingStoreCreate(e, switchMode) {
  e.preventDefault();
  const ownerName = document.getElementById('ob-owner').value.trim();
  const phoneEl = document.getElementById('ob-phone');
  const phoneErrEl = document.getElementById('ob-phone-error');
  const phone = formatKoreanPhone(phoneEl ? phoneEl.value.trim() : '');
  if (phoneEl) phoneEl.value = phone;
  const phoneDigits = phone.replace(/\D/g, '');

  // 휴대폰 번호 미입력 또는 형식 미달 시 입력 유도 안내
  if (!phone || phoneDigits.length < 9) {
    if (phoneErrEl) {
      phoneErrEl.textContent = !phone
        ? '⚠️ 휴대폰 번호를 입력해 주세요. (사업자등록증 미기재 항목)'
        : '⚠️ 올바른 휴대폰 번호(숫자 9자리 이상)를 입력해 주세요.';
      phoneErrEl.classList.remove('hidden');
    }
    if (phoneEl) {
      phoneEl.classList.add('border-rose-500', 'bg-rose-50');
      phoneEl.focus();
      phoneEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    showToast('📱 휴대폰 번호가 입력되지 않았습니다. 직접 입력 후 다시 눌러 주세요!', 'warning');
    return;
  }

  if (phoneErrEl) phoneErrEl.classList.add('hidden');
  if (phoneEl) phoneEl.classList.remove('border-rose-500', 'bg-rose-50');

  const storeName = document.getElementById('ob-store-name').value.trim();
  const bizType = document.getElementById('ob-biz-type')?.value || 'food';
  const bizNumber = document.getElementById('ob-bizno').value.trim();
  const workplaceSize = document.getElementById('ob-size').value;
  const address = document.getElementById('ob-address').value.trim();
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

  state.rootData.activeStoreId = newStoreId;
  state.uiState.authRole = 'boss';
  syncCurrentStoreRef();
  saveData();
  localStorage.setItem(ONBOARDED_KEY, '1');
  closeOnboardingPage();
  if (typeof switchMode === 'function') switchMode('boss');

  const subMsg = planChoice === 'pro_trial'
    ? 'PRO 30일 무료체험이 즉시 적용되었습니다!'
    : (planChoice === 'pro' || planChoice === 'business')
      ? `${planChoice.toUpperCase()} 구독 신청이 접수되었습니다. 관리자 승인 후 적용됩니다.`
      : '이제 카톡 초대링크로 알바생을 초대하세요.';
  showToast(`🎉 [${storeName}] 매장 생성 완료! ${subMsg}`, 'success');
}

// =========================================================================
// 사장님 대시보드 구독 신청 · 업그레이드 모달
// =========================================================================
export function openBossSubRequestModal() {
  if (!state.appData) return;
  const sub = state.appData.subscription || {};
  const pending = sub.pendingRequest;
  const g = state.appData.storeGps || {};

  const noticeEl = document.getElementById('bsr-pending-notice');
  if (noticeEl) {
    if (pending) {
      noticeEl.classList.remove('hidden');
      noticeEl.innerHTML = `
        <div>⏳ 현재 <strong>${String(pending.plan || '').toUpperCase()} (${pending.months || 1}개월)</strong> 구독 신청이 관리자 승인 대기 중입니다.</div>
        <div class="text-[11px] text-amber-800">입금자명: ${pending.depositor || '-'} · 메모: ${pending.memo || '없음'}</div>
        <button type="button" onclick="cancelBossSubRequest()" class="px-2.5 py-1 rounded-lg bg-white hover:bg-rose-50 border border-amber-300 text-rose-700 text-[11px] font-black">신청 취소하기</button>
      `;
    } else {
      noticeEl.classList.add('hidden');
      noticeEl.innerHTML = '';
    }
  }

  document.getElementById('bsr-plan').value = pending?.plan || (sub.plan === 'pro' ? 'business' : 'pro');
  document.getElementById('bsr-months').value = String(pending?.months || 1);
  document.getElementById('bsr-depositor').value = pending?.depositor || g.ownerName || '';
  document.getElementById('bsr-phone').value = pending?.phone || g.phone || '';
  document.getElementById('bsr-memo').value = pending?.memo || '';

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
      <div class="font-black text-amber-300">Starter 무료 플랜 전환 신청</div>
      <div class="text-slate-300">관리자 확인 후 무료 플랜으로 전환됩니다. (추가 결제 없음)</div>
    `;
  } else {
    box.innerHTML = `
      <div class="flex justify-between"><span class="text-slate-400">선택 플랜</span><span class="font-black text-white">${plan.toUpperCase()} (${unitPrice.toLocaleString()}원/월)</span></div>
      <div class="flex justify-between"><span class="text-slate-400">이용 기간</span><span class="font-black text-white">${months}개월</span></div>
      <div class="pt-1.5 border-t border-slate-700 flex justify-between text-sm"><span class="font-black">예상 결제 금액</span><span class="font-black text-amber-300 tabular-nums">${totalPrice.toLocaleString()}원</span></div>
      <div class="text-[10px] text-slate-400 pt-1">신청 후 총괄 관리자 승인 시 즉시 플랜과 만료일이 반영됩니다.</div>
    `;
  }
}

export function submitBossSubRequest(e, renderAll) {
  e.preventDefault();
  if (!state.appData) return;
  const plan = document.getElementById('bsr-plan').value || 'pro';
  const months = plan === 'starter' ? 0 : (Number(document.getElementById('bsr-months').value) || 1);
  const depositor = document.getElementById('bsr-depositor').value.trim();
  const phone = document.getElementById('bsr-phone').value.trim();
  const memo = document.getElementById('bsr-memo').value.trim();

  const curSub = state.appData.subscription || {
    plan: 'starter',
    expiresAt: '',
    promoType: 'none',
    promoValue: 0,
    promoNote: ''
  };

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
  showToast(`📩 [${plan.toUpperCase()}] 구독 신청이 접수되었습니다! 관리자 승인 후 자동 적용됩니다.`, 'success');
}

export function cancelBossSubRequest(renderAll) {
  if (!state.appData?.subscription) return;
  state.appData.subscription.pendingRequest = null;
  state.appData.subscription.updatedAt = new Date().toISOString();
  saveData();
  closeBossSubRequestModal();
  if (typeof renderAll === 'function') renderAll();
  showToast('구독 신청이 취소되었습니다.', 'info');
}

// =========================================================================
// 구독 모델별 서비스 안내 · 요금제 비교 모달
// =========================================================================
let planGuideContext = 'onboarding'; // 'onboarding' | 'request'

export function openPlanGuideModal(context = 'onboarding') {
  planGuideContext = context;
  const trialBtn = document.getElementById('btn-guide-pro-trial');
  if (trialBtn) {
    // 대시보드 구독 변경 창에서는 30일 무료체험 버튼 숨기고 일반 PRO 선택만 노출
    trialBtn.classList.toggle('hidden', context !== 'onboarding');
  }
  document.getElementById('plan-guide-modal')?.classList.remove('hidden');
}

export function closePlanGuideModal() {
  document.getElementById('plan-guide-modal')?.classList.add('hidden');
}

export function selectPlanFromGuide(planCode) {
  const labels = {
    starter: 'Starter 무료 플랜',
    pro_trial: 'PRO 플랜 30일 무료체험',
    pro: 'PRO 플랜 (월 9,900원)',
    business: 'Business 플랜 (월 24,900원)'
  };

  if (planGuideContext === 'onboarding') {
    const obPlanEl = document.getElementById('ob-plan');
    if (obPlanEl) obPlanEl.value = planCode;
  } else {
    const bsrPlanEl = document.getElementById('bsr-plan');
    if (bsrPlanEl) {
      bsrPlanEl.value = planCode === 'pro_trial' ? 'pro' : planCode;
      updateBossSubRequestPreview();
    }
  }

  closePlanGuideModal();
  showToast(`✅ [${labels[planCode] || planCode}]이(가) 선택되었습니다.`, 'success');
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

let lastLogoutAt = 0;

export function logoutUser() {
  const now = Date.now();
  if (now - lastLogoutAt < 500) return;
  lastLogoutAt = now;

  // 로그아웃 직전 역할이 알바생이었는지 기억해 사장님 가입 화면 노출 방지
  const wasWorker = state.uiState.authRole === 'worker';
  const lastWorkerStore = wasWorker ? state.appData : null;
  if (wasWorker && lastWorkerStore?.inviteCode) {
    try {
      localStorage.setItem(WORKER_DEVICE_INVITE_KEY, lastWorkerStore.inviteCode);
    } catch (e) { /* ignore */ }
  }

  try {
    localStorage.removeItem(ONBOARDED_KEY);
  } catch (e) {
    console.warn('localStorage remove error:', e);
  }
  closeAuthGateModal();
  closeMobileMoreDrawer();
  closeBossSignupWizard();
  closeInviteSignupModal();
  closeStoreInfoModal();
  closeBossSubRequestModal();
  closePlanGuideModal();
  document.getElementById('worker-blocked-screen')?.classList.add('hidden');
  document.getElementById('admin-inspect-banner')?.classList.add('hidden');

  if (window.location.search && window.history?.replaceState) {
    window.history.replaceState({}, document.title, window.location.pathname);
  }

  state.uiState.authRole = 'guest';
  openOnboardingPage(lastWorkerStore);
  window.scrollTo({ top: 0, behavior: 'instant' });
  showToast('🚪 로그아웃되었습니다. 다시 로그인해 주세요.', 'info');
}

// =========================================================================
// 모바일 더보기 시트 & 인증 게이트 모달
// =========================================================================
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
      const isBlocked = Boolean(emp.accessBlocked);
      return `
        <button onclick="loginAsWorker('${store.id}', ${emp.id})" class="w-full p-2.5 rounded-2xl border-2 ${isCurrent ? 'border-emerald-600 bg-emerald-50' : isBlocked ? 'border-rose-200 bg-rose-50/40' : 'border-slate-200 hover:border-brand-400 bg-white'} text-left transition-all flex items-center justify-between">
          <div class="flex items-center gap-2.5">
            <div class="w-8 h-8 rounded-xl ${col.bg} ${col.text} font-black text-xs flex items-center justify-center border ${col.border} shrink-0">${disp.avatarText}</div>
            <div>
              <div class="font-black text-slate-900 text-xs">${disp.uniqueName} <span class="text-[11px] font-bold text-slate-500">(${emp.role})</span></div>
              <div class="text-[10px] font-semibold ${isBlocked ? 'text-rose-600' : 'text-slate-500'}">${store.storeGps.name} ${isBlocked ? '· 🚫 접속차단(퇴사)' : '소속'}</div>
            </div>
          </div>
          <span class="text-xs font-extrabold ${isBlocked ? 'text-rose-600' : isCurrent ? 'text-emerald-700' : 'text-brand-600'}">${isBlocked ? '차단됨' : isCurrent ? '접속중' : '로그인 →'}</span>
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
  localStorage.setItem(ONBOARDED_KEY, '1');
  state.uiState.authRole = 'boss';
  syncCurrentStoreRef();
  closeAuthGateModal();
  closeOnboardingPage();
  if (typeof switchMode === 'function') switchMode('boss');
  showToast('👔 사장님 계정으로 접속되었습니다.', 'success');
}

export function loginAsWorker(storeId, empId, switchMode) {
  const targetStore = state.rootData.stores.find(s => s.id === storeId);
  const emp = targetStore?.employees.find(e => e.id === empId);
  if (!targetStore || !emp) return;

  localStorage.setItem(ONBOARDED_KEY, '1');
  if (targetStore.inviteCode) {
    try {
      localStorage.setItem(WORKER_DEVICE_INVITE_KEY, targetStore.inviteCode);
    } catch (e) { /* ignore */ }
  }
  state.uiState.authRole = 'worker';
  state.uiState.authStoreId = targetStore.id;
  state.uiState.authWorkerId = emp.id;
  state.uiState.selectedWorkerId = emp.id;
  syncCurrentStoreRef();
  closeAuthGateModal();
  closeOnboardingPage();
  if (typeof switchMode === 'function') switchMode('worker');
  if (emp.accessBlocked) {
    showToast(`🚫 [${targetStore.storeGps.name}] 매장은 퇴사 처리되어 접속이 차단되었습니다.`, 'warning');
  } else {
    showToast(`🙋‍♂️ [${targetStore.storeGps.name}] ${emp.name}님 전용 화면입니다.`, 'success');
  }
}

// =========================================================================
// 사장님 회원가입 위자드 (호환성 유지)
// =========================================================================
export function openBossSignupWizard() {
  closeAuthGateModal();
  openOnboardingPage();
}

export function closeBossSignupWizard() {
  document.getElementById('boss-signup-modal')?.classList.add('hidden');
}

export function submitBossSignupAndCreateStore(e, switchMode) {
  e.preventDefault();
  submitOnboardingStoreCreate(e, switchMode);
}

// =========================================================================
// 알바생 카카오 초대링크 가입 & 초대 공유 & 내 매장 정보
// =========================================================================
let lockedInviteStoreId = null;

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

export function openInviteSignupModal(inviteCodeOverride = null) {
  closeAuthGateModal();
  closeOnboardingPage();

  const savedCode = localStorage.getItem(WORKER_DEVICE_INVITE_KEY);
  const urlCode = inviteCodeOverride || getInviteCodeFromUrl() || savedCode;
  const matchedStore = findStoreByInviteCode(urlCode);
  const sel = document.getElementById('inv-store-select');
  const selectWrap = document.getElementById('inv-store-select-wrap');
  const lockedBox = document.getElementById('inv-locked-store-box');
  const closeBtn = document.getElementById('btn-close-invite-modal');
  const cancelBtn = document.getElementById('btn-cancel-invite-modal');

  if (matchedStore) {
    try {
      localStorage.setItem(WORKER_DEVICE_INVITE_KEY, matchedStore.inviteCode);
    } catch (e) { /* ignore */ }
    // 초대코드로 접속한 경우: 해당 매장 1곳만 고정 표시하고 다른 매장 선택·닫기 차단
    lockedInviteStoreId = matchedStore.id;
    if (sel) {
      sel.innerHTML = `<option value="${matchedStore.id}">[${matchedStore.inviteCode}] ${matchedStore.storeGps.name}</option>`;
      sel.value = matchedStore.id;
    }
    selectWrap?.classList.add('hidden');
    if (lockedBox) {
      lockedBox.classList.remove('hidden');
      document.getElementById('inv-locked-code-badge').textContent = matchedStore.inviteCode;
      document.getElementById('inv-locked-store-name').textContent = matchedStore.storeGps.name;
    }
    closeBtn?.classList.add('hidden');
    cancelBtn?.classList.add('hidden');
  } else {
    lockedInviteStoreId = null;
    if (sel) {
      sel.innerHTML = state.rootData.stores.map(s => `<option value="${s.id}">[${s.inviteCode}] ${s.storeGps.name}</option>`).join('');
      sel.value = state.appData?.id || state.rootData.stores[0]?.id || '';
    }
    selectWrap?.classList.remove('hidden');
    lockedBox?.classList.add('hidden');
    closeBtn?.classList.remove('hidden');
    cancelBtn?.classList.remove('hidden');
  }

  const fields = ['inv-name', 'inv-phone', 'inv-bank', 'inv-account'];
  fields.forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
  updateInviteStoreCard();
  document.getElementById('invite-signup-modal')?.classList.remove('hidden');
}

export function closeInviteSignupModal() {
  if (lockedInviteStoreId) return;
  document.getElementById('invite-signup-modal')?.classList.add('hidden');
}

export function updateInviteStoreCard() {
  const sel = document.getElementById('inv-store-select');
  const preview = document.getElementById('inv-store-preview');
  const targetId = lockedInviteStoreId || sel?.value;
  if (!preview || !targetId) return;
  const st = state.rootData.stores.find(s => s.id === targetId);
  if (!st) return;
  preview.innerHTML = `
    <div>• 사업장명: <strong class="text-slate-900">${st.storeGps.name}</strong> (대표: ${st.storeGps.ownerName || '사장님'})</div>
    <div>• 근무지 주소: ${st.storeGps.address || '-'}</div>
    <div>• GPS 출퇴근 허용 반경: ${st.storeGps.radius}m</div>
  `;

  // 해당 매장에 이미 등록된 알바생 바로 로그인 목록 갱신
  const existingWrap = document.getElementById('inv-existing-workers-wrap');
  const existingList = document.getElementById('inv-existing-workers-list');
  const workers = st.employees || [];
  if (existingWrap && existingList) {
    if (workers.length === 0) {
      existingWrap.classList.add('hidden');
      existingList.innerHTML = '';
    } else {
      existingWrap.classList.remove('hidden');
      existingList.innerHTML = workers.map(emp => {
        const isBlocked = Boolean(emp.accessBlocked);
        return `
          <button type="button" onclick="loginAsWorker('${st.id}', ${emp.id})" class="w-full px-3 py-2 rounded-xl border ${isBlocked ? 'border-rose-200 bg-rose-50/50' : 'border-slate-200 hover:border-brand-500 bg-slate-50 hover:bg-indigo-50'} flex items-center justify-between text-left transition-colors">
            <div>
              <span class="text-xs font-black text-slate-900">${emp.name}</span>
              <span class="text-[11px] font-bold text-slate-500 ml-1">${emp.role || ''}</span>
            </div>
            <span class="text-[11px] font-black ${isBlocked ? 'text-rose-600' : 'text-brand-700'}">${isBlocked ? '차단됨' : '바로 로그인 →'}</span>
          </button>
        `;
      }).join('');
    }
  }
}

export function submitInviteSignup(e, switchMode) {
  e.preventDefault();
  const sel = document.getElementById('inv-store-select');
  const targetId = lockedInviteStoreId || sel?.value;
  const st = state.rootData.stores.find(s => s.id === targetId);
  if (!st) return;

  const name = document.getElementById('inv-name').value.trim();
  const phone = formatKoreanPhone(document.getElementById('inv-phone').value.trim());
  const bank = document.getElementById('inv-bank').value.trim();
  const account = document.getElementById('inv-account').value.trim();

  let emp = st.employees.find(x => x.name === name && (x.phone === phone || !x.phone));
  if (emp) {
    if (emp.accessBlocked) {
      lockedInviteStoreId = null;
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

  saveData();
  lockedInviteStoreId = null;
  document.getElementById('invite-signup-modal')?.classList.add('hidden');
  loginAsWorker(st.id, emp.id, switchMode);
  showToast(`🎉 [${st.storeGps.name}] 카카오 인증 및 직원 연결 완료!`, 'success');
}

export function openInviteShareModal() {
  const baseUrl = `${window.location.origin}${window.location.pathname}`;
  const inviteUrl = `${baseUrl}?store=${state.appData.inviteCode}`;
  const ta = document.getElementById('invite-share-text');
  if (ta) {
    ta.value = `[알바체크 PRO] ${state.appData.storeGps.name} 직원 초대 안내
안녕하세요! ${state.appData.storeGps.name}입니다.
아래 전용 링크를 눌러 카카오톡 간편 인증 후 출퇴근 체크 및 급여명세서를 확인해 주세요.

▶ 매장 전용 접속 링크: ${inviteUrl}
▶ 매장 초대코드: ${state.appData.inviteCode}`;
  }
  document.getElementById('invite-share-modal')?.classList.remove('hidden');
}

export function closeInviteShareModal() {
  document.getElementById('invite-share-modal')?.classList.add('hidden');
}

export function copyFormattedInviteMessage() {
  const ta = document.getElementById('invite-share-text');
  if (ta) {
    ta.select();
    try {
      document.execCommand('copy');
      showToast('📋 카톡 초대 안내문과 링크가 복사되었습니다! 카톡 대화창에 붙여넣기 하세요.', 'success');
    } catch (e) {
      showToast('초대 링크가 준비되었습니다.', 'info');
    }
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
        <div class="text-xs text-slate-600">${bizInfo.label} · 초대코드: <strong>${state.appData.inviteCode}</strong></div>
      </div>
      <div class="space-y-2 p-3.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs">
        <div class="flex justify-between"><span class="text-slate-500">대표자명:</span><span class="font-black text-slate-900">${g.ownerName || '-'}</span></div>
        <div class="flex justify-between"><span class="text-slate-500">매장 연락처:</span><span class="font-bold text-slate-800">${g.phone || '-'}</span></div>
        <div class="pt-1 border-t border-slate-200"><span class="text-slate-500 block mb-0.5">근무지 주소:</span><span class="font-bold text-slate-900">${g.address || '-'}</span></div>
        <div class="pt-1 border-t border-slate-200 flex justify-between"><span class="text-slate-500">GPS 출퇴근 반경:</span><span class="font-black text-emerald-700">${g.radius}m 이내 인증</span></div>
      </div>
      <div class="p-3 rounded-2xl bg-amber-50 border border-amber-300 text-xs font-bold text-amber-950">
        📄 필수 제출 서류: ${bizInfo.docs.map(d => d.name).join(', ')}
      </div>
    `;
  }
  document.getElementById('worker-mystore-modal')?.classList.remove('hidden');
}

export function closeWorkerMyStoreModal() {
  document.getElementById('worker-mystore-modal')?.classList.add('hidden');
}

// =========================================================================
// 매장 정보 등록/수정 & GPS 설정 모달
// =========================================================================
export function onStoreBizTypeChange() {
  const bizType = document.getElementById('sg-biz-type')?.value || 'food';
  const info = BUSINESS_REQUIRED_DOCS[bizType] || BUSINESS_REQUIRED_DOCS.food;
  const hint = document.getElementById('sg-req-docs-hint');
  if (hint) {
    hint.innerHTML = `
      <div class="font-black text-amber-950 mb-0.5">📋 [${info.label}] 근로자 필수 제출 서류</div>
      <div>• 필수 서류: <strong>${info.docs.map(d => d.name).join(', ')}</strong></div>
      <div class="text-[11px] font-semibold text-amber-800 mt-1">${info.notice}</div>
    `;
  }
}

export function openStoreInfoModal(isNewStore = false) {
  tempBizLicenseDataUrl = null;
  document.getElementById('sg-is-new').value = isNewStore ? 'true' : 'false';
  document.getElementById('sg-modal-title').textContent = isNewStore
    ? '🏪 신규 매장 등록 — 독립 데이터 공간 생성'
    : '🏪 매장 정보 수정 및 GPS 설정';

  const ocrBox = document.getElementById('sg-ocr-status');
  if (ocrBox) { ocrBox.classList.add('hidden'); ocrBox.innerHTML = ''; }

  if (isNewStore) {
    const randCode = 'SHOP-' + Math.floor(1000 + Math.random() * 9000);
    document.getElementById('sg-name').value = '';
    document.getElementById('sg-biz-type').value = 'food';
    document.getElementById('sg-owner').value = state.appData?.storeGps?.ownerName || '';
    document.getElementById('sg-bizno').value = '';
    document.getElementById('sg-phone').value = '';
    document.getElementById('sg-address').value = '';
    document.getElementById('sg-lat').value = state.appData?.storeGps?.lat || 37.444916;
    document.getElementById('sg-lng').value = state.appData?.storeGps?.lng || 127.138868;
    document.getElementById('sg-radius').value = '100';
    document.getElementById('sg-invite-code-badge').textContent = randCode;
  } else {
    const g = state.appData.storeGps;
    document.getElementById('sg-name').value = g.name || '';
    document.getElementById('sg-biz-type').value = g.bizType || 'food';
    document.getElementById('sg-owner').value = g.ownerName || '';
    document.getElementById('sg-bizno').value = g.bizNumber || '';
    document.getElementById('sg-phone').value = g.phone || '';
    document.getElementById('sg-address').value = g.address || '';
    document.getElementById('sg-lat').value = g.lat || 37.444916;
    document.getElementById('sg-lng').value = g.lng || 127.138868;
    document.getElementById('sg-radius').value = String(g.radius || 100);
    document.getElementById('sg-invite-code-badge').textContent = state.appData.inviteCode;
    if (g.bizLicenseImg && ocrBox) {
      ocrBox.classList.remove('hidden');
      ocrBox.innerHTML = `
        <div class="flex items-center gap-2.5">
          <img src="${g.bizLicenseImg}" alt="사업자등록증" class="w-12 h-14 object-cover rounded-lg border border-slate-300 shrink-0" />
          <div class="text-emerald-700 font-black text-xs">✅ 등록된 사업자등록증 사본 보관 중</div>
        </div>
      `;
    }
  }
  onStoreBizTypeChange();
  document.getElementById('store-gps-modal')?.classList.remove('hidden');
}

export function closeStoreInfoModal() {
  document.getElementById('store-gps-modal')?.classList.add('hidden');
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

// =========================================================================
// 조기출근·연장근무 승인 모달 & 초기화 모달
// =========================================================================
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
  if (rec.source === 'CORRECTION') {
    rec.approvalStatus = 'rejected';
    saveData();
    if (typeof renderAll === 'function') renderAll();
    showToast('❌ 출퇴근 누락 정정 요청이 반려되어 급여에 미반영 처리되었습니다.');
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

// =========================================================================
// 알바생 출퇴근 누락 정정 요청 모달 (GPS 반경 밖에서도 신청 가능)
// =========================================================================
export function openWorkerCorrectionModal() {
  const emp = state.appData?.employees?.find(e => Number(e.id) === Number(state.uiState.selectedWorkerId));
  if (!emp) return;
  const active = state.appData.activeShifts?.[emp.id];

  document.getElementById('wc-date').value = active?.date || state.uiState.calSelectedDate || TODAY_STR;
  document.getElementById('wc-start').value = active?.startTimeStr || emp.scheduledStart || '17:00';
  document.getElementById('wc-end').value = emp.scheduledEnd || '22:00';
  document.getElementById('wc-note').value = active
    ? '퇴근 버튼을 누르지 못하고 귀가하여 정정 요청합니다.'
    : '';
  document.getElementById('wc-active-shift-notice')?.classList.toggle('hidden', !active);
  document.getElementById('worker-correction-modal')?.classList.remove('hidden');
}

export function closeWorkerCorrectionModal() {
  document.getElementById('worker-correction-modal')?.classList.add('hidden');
}

export function submitWorkerCorrection(e, renderAll) {
  e.preventDefault();
  const emp = state.appData?.employees?.find(x => Number(x.id) === Number(state.uiState.selectedWorkerId));
  if (!emp) return;

  const date = document.getElementById('wc-date').value || TODAY_STR;
  const start = document.getElementById('wc-start').value;
  const end = document.getElementById('wc-end').value;
  const note = document.getElementById('wc-note').value.trim();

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
  // 누락 정정 요청은 반드시 사장님 승인 대기 상태로 등록 (승인 전 급여 미반영)
  rec.approvalStatus = 'pending';
  rec.approvedStart = start;
  rec.approvedEnd = end;
  rec.breakMin = calcLegalBreakMin(calcStayHours(start, end));

  state.appData.attendances.push(rec);
  if (state.appData.activeShifts?.[emp.id]) {
    delete state.appData.activeShifts[emp.id];
  }

  saveData();
  state.uiState.calSelectedDate = date;
  closeWorkerCorrectionModal();
  if (typeof renderAll === 'function') renderAll();
  showToast(`✍️ ${date} (${start}~${end}) 출퇴근 정정 요청이 사장님 승인 대기함으로 접수되었습니다.`, 'success');
}

// =========================================================================
// 사장님 미퇴근 강제 마감 모달 & 원클릭 마감
// =========================================================================
export function quickForceCloseShift(empId, renderAll) {
  const emp = state.appData?.employees?.find(e => Number(e.id) === Number(empId));
  const active = emp ? state.appData.activeShifts?.[emp.id] : null;
  if (!emp || !active) return;

  const endStr = emp.scheduledEnd || minToTime(timeToMin(active.startTimeStr) + 240);
  const rec = makeAtt(
    Date.now(),
    emp.id,
    active.date,
    active.startTimeStr,
    endStr,
    emp.scheduledStart || active.startTimeStr,
    emp.scheduledEnd || endStr,
    'FORCE_CLOSE',
    '퇴근 버튼 미클릭으로 사장님 계약종료 기준 강제 마감',
    false
  );
  rec.approvedStart = active.startTimeStr;
  rec.approvedEnd = endStr;
  rec.breakMin = calcLegalBreakMin(calcStayHours(active.startTimeStr, endStr));
  rec.approvalStatus = 'approved_full';

  state.appData.attendances.push(rec);
  delete state.appData.activeShifts[emp.id];
  saveData();
  if (typeof renderAll === 'function') renderAll();
  showToast(`🔴 ${emp.name}님 근무가 ${active.startTimeStr}~${endStr}로 강제 마감되었습니다.`, 'success');
}

export function openBossForceCloseModal(empId) {
  const emp = state.appData?.employees?.find(e => Number(e.id) === Number(empId));
  const active = emp ? state.appData.activeShifts?.[emp.id] : null;
  if (!emp || !active) return;

  document.getElementById('bfc-emp-id').value = emp.id;
  document.getElementById('bfc-start').value = active.startTimeStr;
  document.getElementById('bfc-end').value = emp.scheduledEnd || '22:00';
  document.getElementById('bfc-memo').value = '퇴근 버튼 미클릭으로 사장님 강제 마감';
  document.getElementById('bfc-info-box').innerHTML = `
    <div>대상 직원: <strong class="text-slate-900">${emp.name}</strong> (${emp.role})</div>
    <div>출근 일시: <strong class="text-emerald-700">${active.date} ${active.startTimeStr}</strong></div>
    <div>기본 계약시간: <strong class="text-indigo-800">${emp.scheduledStart} ~ ${emp.scheduledEnd}</strong></div>
  `;
  document.getElementById('boss-force-close-modal')?.classList.remove('hidden');
}

export function closeBossForceCloseModal() {
  document.getElementById('boss-force-close-modal')?.classList.add('hidden');
}

export function submitBossForceClose(e, renderAll) {
  e.preventDefault();
  const empId = Number(document.getElementById('bfc-emp-id').value);
  const emp = state.appData?.employees?.find(x => Number(x.id) === empId);
  const active = emp ? state.appData.activeShifts?.[emp.id] : null;
  if (!emp || !active) return;

  const startStr = document.getElementById('bfc-start').value || active.startTimeStr;
  const endStr = document.getElementById('bfc-end').value;
  const memo = document.getElementById('bfc-memo').value.trim() || '사장님 강제 마감';

  const rec = makeAtt(
    Date.now(),
    emp.id,
    active.date,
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
  rec.approvalStatus = 'approved_full';

  state.appData.attendances.push(rec);
  delete state.appData.activeShifts[emp.id];
  saveData();
  closeBossForceCloseModal();
  if (typeof renderAll === 'function') renderAll();
  showToast(`🔴 ${emp.name}님 근무가 ${startStr}~${endStr}로 강제 마감되었습니다.`, 'success');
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