import { STORAGE_KEY } from '../config/constants.js';
import { getSupabaseClient, isSupabaseConfigured } from '../config/supabaseConfig.js';
import { makeAtt } from '../utils/laborEngine.js';

export const PLATFORM_CONFIG_ID = '__platform_config__';
export const PLATFORM_CONFIG_INVITE_CODE = '__PLATFORM_CFG__';
export const PLATFORM_CONFIG_STORAGE_KEY = 'albacheck_pro_platform_config_v1';

export const DEFAULT_TERMS_TEXT = `제1조 (목적)
본 약관은 알바체크 PRO(이하 "서비스")가 제공하는 매장 근태 관리, GPS 출퇴근 기록, 주휴수당·급여·4대보험 계산 보조, 근로계약서·필수서류 보관 및 관련 제반 서비스의 이용 조건과 절차, 운영자와 회원 간의 권리·의무 및 책임사항을 규정함을 목적으로 합니다.

제2조 (용어의 정의)
1. "사장님 회원(사업주)"이란 매장을 개설하고 소속 근로자의 출퇴근, 계약서, 급여·세무 내역을 관리하기 위해 본 서비스에 가입한 자를 말합니다.
2. "알바생 회원(근로자)"이란 사장님 회원의 초대링크 또는 초대코드를 통해 소속 매장에 연결되어 출퇴근을 기록하고 본인 급여·계약 정보를 열람하는 자를 말합니다.
3. "구독 플랜"이란 Starter(무료), PRO, Business 등 회원이 선택한 서비스 이용 등급을 의미합니다.

제3조 (회원가입 및 계정 관리)
1. 회원은 성명, 휴대폰 번호 입력 및 필수 약관 동의를 통해 간편하게 가입할 수 있습니다.
2. 회원은 타인의 성명이나 연락처를 도용하여 가입할 수 없으며, 등록 정보에 변경이 있는 경우 즉시 수정하여야 합니다.

제4조 (서비스의 내용 및 GPS 출퇴근)
1. 서비스는 사업주가 설정한 매장 위치 반경 내 GPS 기반 출퇴근 기록, 조기출근·연장근무 승인 관리, 월간 캘린더, 법정 임금명세서 열람 및 서류 보관 기능을 제공합니다.
2. GPS 위치 오차, 단말기 통신 장애 등으로 실제 출퇴근 시각과 차이가 발생한 경우 알바생 회원은 출퇴근 누락 정정 요청 기능을 통해 사업주에게 수정을 요청할 수 있습니다.

제5조 (노무·세무 계산 결과에 대한 면책)
1. 본 서비스가 제공하는 주휴수당, 연장·야간 가산수당, 4대보험, 원천세(3.3%·일용근로소득) 등의 산출 결과는 2026년 대한민국 근로기준법 및 세법 기준에 따른 계산 보조 참고 자료입니다.
2. 실제 임금 지급, 세무 신고 및 법적 분쟁에 대한 최종 확인과 책임은 사업주 및 당사자에게 있으며, 필요 시 공인노무사·세무사의 자문을 받으시기 바랍니다.

제6조 (유료 구독 및 환불)
1. 유료 구독 플랜(PRO, Business)의 이용 요금 및 혜택은 서비스 내 요금제 안내 화면에 명시된 기준을 따릅니다.
2. 구독 변경, 연장 및 해지는 서비스 내 구독 관리 메뉴 또는 고객센터를 통해 언제든 요청할 수 있으며, 미사용 기간에 대한 환불은 관련 법령 및 내부 기준에 따라 처리됩니다.

제7조 (서비스 변경 및 중단)
운영자는 시스템 점검, 클라우드 서버 장애, 천재지변 등 불가피한 사유가 발생한 경우 서비스 제공을 일시 중단할 수 있으며, 가능한 사전 또는 사후에 공지합니다.`;

export const DEFAULT_PRIVACY_TEXT = `제1조 (개인정보의 처리 목적)
알바체크 PRO(이하 "서비스")는 다음의 목적을 위하여 개인정보를 처리합니다. 처리하고 있는 개인정보는 다음의 목적 이외의 용도로는 이용되지 않습니다.
1. 회원 가입 의사 확인, 본인 식별 및 사장님 운영 매장·알바생 소속 근무지 연결
2. GPS 기반 매장 출퇴근 기록, 근태 승인 관리, 주휴수당·급여·임금명세서 산출
3. 업종별 필수 제출 서류(표준근로계약서, 보건증, 사업자등록증 등) 보관 및 관리
4. 유료 구독 신청 확인, 고객 문의 응대 및 법령상 의무 이행

제2조 (수집하는 개인정보의 항목)
1. 사장님 회원: 대표자 성명, 휴대폰 번호, 상호명, 사업자등록번호, 매장 주소, 매장 GPS 좌표, 업종, (선택) 사업자등록증 이미지
2. 알바생 회원: 성명, 휴대폰 번호, 입사일, 계약 근무시간, 시급, 세무 유형, (선택) 급여 계좌정보(은행명·계좌번호), 비상연락처, (선택) 근로계약서·보건증 등 서류 이미지
3. 출퇴근 이용 시 자동 처리 항목: 출퇴근 시각, 매장 반경 이탈 여부 판별용 위치정보(GPS 좌표는 반경 계산에만 즉시 사용되며 실시간 이동 경로는 추적·저장하지 않습니다.)

제3조 (개인정보의 보유 및 이용 기간)
1. 회원 탈퇴 또는 매장 삭제 시 지체 없이 파기하는 것을 원칙으로 합니다.
2. 단, 근로기준법 등 관계 법령에 따라 보존할 필요가 있는 임금대장·근로계약 관련 서류는 사업주의 관리 목적상 법정 보존기간(3년) 동안 안전하게 보관될 수 있습니다.

제4조 (개인정보 처리 위탁 및 클라우드 저장)
서비스는 원활한 실시간 데이터 동기화 및 안정적인 운영을 위해 아래와 같이 클라우드 인프라를 이용합니다.
- 수탁업체: Supabase Inc. (PostgreSQL 클라우드 데이터베이스 호스팅)
- 위탁 업무 내용: 매장·직원·근태·약관 설정 데이터의 암호화 저장 및 실시간 동기화

제5조 (정보주체의 권리·의무 및 행사 방법)
이용자는 언제든지 본인 개인정보의 열람, 정정, 삭제, 처리정지를 요청할 수 있으며, 서비스 내 정보 수정 메뉴 또는 아래 개인정보 보호책임자 연락처를 통해 신청할 수 있습니다.

제6조 (개인정보의 안전성 확보 조치)
서비스는 HTTPS(TLS) 암호화 통신, 접근 권한 분리(사장님·알바생·총괄관리자), 서류 이미지 최적화 저장 등 기술적·관리적 보호 조치를 시행하고 있습니다.`;

export function getDefaultPlatformConfig() {
  return {
    companyName: '알바체크 PRO',
    ceoName: '[대표자명 입력]',
    bizNumber: '[000-00-00000]',
    address: '[사업장 주소 입력]',
    supportContact: 'support@albacheckpro.kr',
    effectiveDate: '2026-12-15',
    termsTitle: '서비스 이용약관',
    termsText: DEFAULT_TERMS_TEXT,
    privacyTitle: '개인정보 처리방침',
    privacyText: DEFAULT_PRIVACY_TEXT,
    updatedAt: ''
  };
}

export function normalizePlatformConfig(raw = null) {
  const def = getDefaultPlatformConfig();
  if (!raw || typeof raw !== 'object') return def;
  return {
    companyName: String(raw.companyName || '').trim() || def.companyName,
    ceoName: String(raw.ceoName || '').trim() || def.ceoName,
    bizNumber: String(raw.bizNumber || '').trim() || def.bizNumber,
    address: String(raw.address || '').trim() || def.address,
    supportContact: String(raw.supportContact || '').trim() || def.supportContact,
    effectiveDate: String(raw.effectiveDate || '').trim() || def.effectiveDate,
    termsTitle: String(raw.termsTitle || '').trim() || def.termsTitle,
    termsText: typeof raw.termsText === 'string' && raw.termsText.trim() ? raw.termsText : def.termsText,
    privacyTitle: String(raw.privacyTitle || '').trim() || def.privacyTitle,
    privacyText: typeof raw.privacyText === 'string' && raw.privacyText.trim() ? raw.privacyText : def.privacyText,
    updatedAt: raw.updatedAt || ''
  };
}

export function loadPlatformConfigLocal() {
  try {
    const raw = localStorage.getItem(PLATFORM_CONFIG_STORAGE_KEY);
    if (raw) return normalizePlatformConfig(JSON.parse(raw));
  } catch (e) {
    console.warn('Platform config local load error:', e);
  }
  return getDefaultPlatformConfig();
}

export function savePlatformConfigLocal(cfg) {
  const normalized = normalizePlatformConfig(cfg);
  try {
    localStorage.setItem(PLATFORM_CONFIG_STORAGE_KEY, JSON.stringify(normalized));
  } catch (e) {
    console.warn('Platform config local save error:', e);
  }
  return normalized;
}

/**
 * 독립 약관 페이지(terms.html / privacy.html)용 클라우드 설정 단건 조회
 */
export async function fetchPlatformConfigFromCloud() {
  const localCfg = loadPlatformConfigLocal();
  const supabase = getSupabaseClient();
  if (!supabase) return localCfg;
  try {
    const { data, error } = await supabase
      .from('stores')
      .select('store_gps')
      .eq('id', PLATFORM_CONFIG_ID)
      .maybeSingle();
    if (error || !data || !data.store_gps) return localCfg;
    return savePlatformConfigLocal(data.store_gps);
  } catch (e) {
    console.warn('Platform config cloud fetch error:', e);
    return localCfg;
  }
}

function generateSampleContractSvgUrl(name, wage, sched) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800" viewBox="0 0 600 800">
    <rect width="600" height="800" fill="#ffffff"/>
    <rect x="24" y="24" width="552" height="752" fill="none" stroke="#1e293b" stroke-width="3"/>
    <text x="300" y="85" font-family="sans-serif" font-size="26" font-weight="bold" text-anchor="middle" fill="#0f172a">표 준 근 로 계 약 서</text>
    <line x1="60" y1="110" x2="540" y2="110" stroke="#94a3b8" stroke-width="2"/>
    <text x="60" y="160" font-family="sans-serif" font-size="16" fill="#334155">사업주(갑): 케어카페 성남점</text>
    <text x="60" y="195" font-family="sans-serif" font-size="16" fill="#334155">근로자(을): ${name}</text>
    <text x="60" y="245" font-family="sans-serif" font-size="16" font-weight="bold" fill="#0f172a">1. 소정근로시간: ${sched}</text>
    <text x="60" y="285" font-family="sans-serif" font-size="16" font-weight="bold" fill="#0f172a">2. 임금(시급): ${wage.toLocaleString()}원</text>
    <text x="60" y="325" font-family="sans-serif" font-size="15" fill="#475569">3. 주휴수당: 1주 15시간 이상 개근 시 근로기준법 제55조 적용</text>
    <rect x="60" y="560" width="480" height="140" rx="12" fill="#f8fafc" stroke="#cbd5e1"/>
    <text x="300" y="615" font-family="sans-serif" font-size="16" text-anchor="middle" fill="#334155">2026년 11월 25일 체결 완료</text>
    <text x="300" y="655" font-family="sans-serif" font-size="18" font-weight="bold" text-anchor="middle" fill="#4338ca">근로자 서명: ${name} (인)</text>
  </svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

export function createInitialData() {
  const sampleContract1 = generateSampleContractSvgUrl('김민지', 11000, '17:00 ~ 22:00');
  const sampleContract2 = generateSampleContractSvgUrl('최유진', 11500, '10:00 ~ 15:00');

  const store1 = {
    id: 'store-1',
    inviteCode: 'CARE-7291',
    workplaceSize: 'under5',
    storeGps: {
      name: '케어카페 성남점',
      bizType: 'food',
      ownerName: '김사장',
      bizNumber: '129-86-54321',
      phone: '031-752-8890',
      address: '경기도 성남시 수정구 위례광장로 104, 1층',
      lat: 37.444916,
      lng: 127.138868,
      radius: 100,
      bizLicenseImg: null
    },
    employees: [
      {
        id: 1, name: '김민지', role: '홀 매니저 (오후)', phone: '010-2345-6789',
        hireDate: '2026-09-01', scheduledStart: '17:00', scheduledEnd: '22:00', weeklyContractHours: 18,
        hourlyWage: 11000, taxType: '4ins', bank: '카카오뱅크', account: '3333-02-8841290',
        emergency: '모 010-9876-5432', memo: '보건증 2027-08 만료', colorIdx: 0, paidDec: false,
        contracts: [{ id: 'c-init-1', docType: 'contract', name: '김민지_표준근로계약서.svg', dataUrl: sampleContract1 }]
      },
      {
        id: 2, name: '이도현', role: '주방·바리스타 (오전)', phone: '010-3456-7890',
        hireDate: '2026-10-15', scheduledStart: '09:00', scheduledEnd: '18:00', weeklyContractHours: 24,
        hourlyWage: 10800, taxType: '4ins', bank: '국민은행', account: '451201-04-192834',
        emergency: '부 010-8765-4321', memo: '오픈 전담', colorIdx: 1, paidDec: false,
        contracts: []
      },
      {
        id: 3, name: '박서연', role: '주말 피크 서포터', phone: '010-4567-8901',
        hireDate: '2026-11-10', scheduledStart: '13:00', scheduledEnd: '17:00', weeklyContractHours: 12,
        hourlyWage: 10320, taxType: '3.3', bank: '토스뱅크', account: '1000-4412-9981',
        emergency: '언니 010-7654-3210', memo: '주 12시간 초단시간 계약', colorIdx: 2, paidDec: true,
        contracts: []
      }
    ],
    attendances: [
      makeAtt(101, 1, '2026-12-01', '17:00', '22:00', '17:00', '22:00', 'GPS', ''),
      makeAtt(102, 1, '2026-12-03', '17:00', '22:00', '17:00', '22:00', 'GPS', ''),
      makeAtt(103, 1, '2026-12-04', '17:00', '22:00', '17:00', '22:00', 'GPS', ''),
      makeAtt(104, 1, '2026-12-05', '17:00', '22:00', '17:00', '22:00', 'GPS', ''),
      makeAtt(105, 2, '2026-12-01', '09:00', '18:00', '09:00', '18:00', 'GPS', ''),
      makeAtt(106, 2, '2026-12-02', '09:00', '18:00', '09:00', '18:00', 'GPS', ''),
      makeAtt(107, 2, '2026-12-04', '09:00', '18:00', '09:00', '18:00', 'GPS', ''),
      makeAtt(108, 3, '2026-12-05', '13:00', '17:00', '13:00', '17:00', 'GPS', ''),
      makeAtt(109, 3, '2026-12-06', '13:00', '17:00', '13:00', '17:00', 'GPS', ''),
      makeAtt(201, 1, '2026-12-08', '17:00', '22:00', '17:00', '22:00', 'GPS', ''),
      makeAtt(202, 1, '2026-12-10', '17:00', '22:00', '17:00', '22:00', 'GPS', ''),
      makeAtt(203, 1, '2026-12-11', '17:00', '22:00', '17:00', '22:00', 'GPS', ''),
      makeAtt(204, 1, '2026-12-12', '16:00', '22:00', '17:00', '22:00', 'GPS', '주말 대비 원두·재고 사전 정리를 위해 1시간 일찍 출근했습니다.'),
      makeAtt(205, 2, '2026-12-07', '09:00', '18:00', '09:00', '18:00', 'GPS', ''),
      makeAtt(206, 2, '2026-12-09', '09:00', '18:00', '09:00', '18:00', 'GPS', ''),
      makeAtt(207, 2, '2026-12-11', '09:00', '18:00', '09:00', '18:00', 'GPS', ''),
      makeAtt(208, 3, '2026-12-12', '13:00', '17:00', '13:00', '17:00', 'GPS', '')
    ],
    activeShifts: {},
    taxData: {
      accountantName: '성남세무회계 김세무사',
      accountantContact: 'tax@example.kr',
      includeNonTaxMeal: true,
      monthlySales: {
        '2026-12': {
          card: 18500000,
          cash: 1200000,
          delivery: 6800000,
          etc: 500000,
          memo: '배민·쿠팡이츠 정산 합산 완료, 김민지·이도현 4대보험 유지',
          receipts: []
        }
      },
      reportLogs: []
    }
  };

  const store2 = {
    id: 'store-2',
    inviteCode: 'BREW-4810',
    workplaceSize: 'over5',
    storeGps: {
      name: '브루잉랩 판교점 (타업체/2호점)',
      bizType: 'food',
      ownerName: '박대표',
      bizNumber: '214-88-90123',
      phone: '031-601-3344',
      address: '경기도 성남시 분당구 판교역로 235',
      lat: 37.402056,
      lng: 127.108662,
      radius: 100,
      bizLicenseImg: null
    },
    employees: [
      {
        id: 501, name: '최유진', role: '수석 바리스타', phone: '010-7777-8888',
        hireDate: '2026-08-15', scheduledStart: '10:00', scheduledEnd: '15:00', weeklyContractHours: 13.5,
        hourlyWage: 11500, taxType: '4ins', bank: '신한은행', account: '110-482-991023',
        emergency: '모 010-1212-3434', memo: '판교점 전속 인원', colorIdx: 3, paidDec: false,
        contracts: [{ id: 'c-init-2', docType: 'contract', name: '최유진_표준근로계약서.svg', dataUrl: sampleContract2 }]
      }
    ],
    attendances: [
      makeAtt(601, 501, '2026-12-02', '10:00', '15:00', '10:00', '15:00', 'GPS', ''),
      makeAtt(602, 501, '2026-12-04', '10:00', '15:00', '10:00', '15:00', 'GPS', ''),
      makeAtt(603, 501, '2026-12-09', '10:00', '15:00', '10:00', '15:00', 'GPS', '')
    ],
    activeShifts: {},
    taxData: {
      accountantName: '성남세무회계 김세무사',
      accountantContact: 'tax@example.kr',
      includeNonTaxMeal: true,
      monthlySales: {
        '2026-12': {
          card: 24000000,
          cash: 800000,
          delivery: 9200000,
          etc: 0,
          memo: '판교점 12월 POS 마감 합계 반영',
          receipts: []
        }
      },
      reportLogs: []
    }
  };

  return { activeStoreId: 'store-1', stores: [store1, store2], platformConfig: loadPlatformConfigLocal() };
}

let syncDebounceTimer = null;
let isApplyingRemote = false;
let activeRealtimeChannel = null;

/**
 * 관계형 DB row들을 프론트엔드 rootData 구조로 변환
 */
function buildRootDataFromRows(storesRows, empRows, attRows, shiftRows, prevActiveStoreId) {
  const configRow = (storesRows || []).find(st => st.id === PLATFORM_CONFIG_ID);
  const platformConfig = configRow?.store_gps
    ? savePlatformConfigLocal(configRow.store_gps)
    : loadPlatformConfigLocal();

  const stores = (storesRows || [])
    .filter(st => st.id !== PLATFORM_CONFIG_ID)
    .map(st => {
    const storeEmps = (empRows || [])
      .filter(e => e.store_id === st.id)
      .map(e => ({
        id: Number(e.id),
        name: e.name,
        role: e.role || '',
        phone: e.phone || '',
        hireDate: e.hire_date || '',
        scheduledStart: e.scheduled_start || '17:00',
        scheduledEnd: e.scheduled_end || '22:00',
        weeklyContractHours: Number(e.weekly_contract_hours) || 0,
        hourlyWage: Number(e.hourly_wage) || 10320,
        taxType: e.tax_type || '4ins',
        bank: e.bank || '',
        account: e.account || '',
        emergency: e.emergency || '',
        memo: e.memo || '',
        colorIdx: Number(e.color_idx) || 0,
        paidDec: Boolean(e.paid_dec),
        accessBlocked: Boolean(e.access_blocked),
        contracts: Array.isArray(e.contracts) ? e.contracts : []
      }));

    const storeAtts = (attRows || [])
      .filter(a => a.store_id === st.id)
      .map(a => ({
        id: Number(a.id),
        empId: Number(a.emp_id),
        date: a.date,
        actualStart: a.actual_start,
        actualEnd: a.actual_end,
        scheduledStart: a.scheduled_start,
        scheduledEnd: a.scheduled_end,
        approvedStart: a.approved_start,
        approvedEnd: a.approved_end,
        breakMin: Number(a.break_min) || 0,
        earlyMin: Number(a.early_min) || 0,
        lateMin: Number(a.late_min) || 0,
        approvalStatus: a.approval_status || 'normal',
        source: a.source || 'MANUAL',
        workerNote: a.worker_note || '',
        absent: Boolean(a.absent)
      }));

    const activeShifts = {};
    (shiftRows || [])
      .filter(sh => sh.store_id === st.id)
      .forEach(sh => {
        const rawTime = String(sh.start_time_str || '');
        activeShifts[Number(sh.emp_id)] = {
          date: sh.date,
          startTimestamp: Number(sh.start_timestamp),
          startTimeStr: rawTime.slice(0, 5),
          startTimeSecStr: rawTime
        };
      });

    const rawGps = { ...(st.store_gps || {}) };
    const subscription = rawGps._subscription || null;
    const taxData = rawGps._taxData || null;
    delete rawGps._subscription;
    delete rawGps._taxData;

    return {
      id: st.id,
      inviteCode: st.invite_code,
      workplaceSize: st.workplace_size || 'under5',
      storeGps: rawGps,
      subscription,
      taxData,
      employees: storeEmps,
      attendances: storeAtts,
      activeShifts
    };
  });

  const activeStoreId = stores.some(s => s.id === prevActiveStoreId)
    ? prevActiveStoreId
    : (stores[0]?.id || 'store-1');

  return { activeStoreId, stores, platformConfig };
}

/**
 * 현재 rootData를 Supabase 4개 테이블에 일괄 동기화 (upsert + 삭제 반영)
 */
async function pushRootDataToSupabase(rootData) {
  const supabase = getSupabaseClient();
  if (!supabase || !rootData || !Array.isArray(rootData.stores)) return false;

  const nowIso = new Date().toISOString();

  const storePayload = rootData.stores
    .filter(st => st.id !== PLATFORM_CONFIG_ID)
    .map(st => ({
    id: st.id,
    invite_code: st.inviteCode,
    workplace_size: st.workplaceSize || 'under5',
    store_gps: {
      ...(st.storeGps || {}),
      _subscription: st.subscription || null,
      _taxData: st.taxData || null
    },
    updated_at: nowIso
  }));

  // 플랫폼 공통 약관·개인정보 처리방침·사업자 정보 설정 행 함께 동기화
  const normalizedCfg = savePlatformConfigLocal(rootData.platformConfig || loadPlatformConfigLocal());
  storePayload.push({
    id: PLATFORM_CONFIG_ID,
    invite_code: PLATFORM_CONFIG_INVITE_CODE,
    workplace_size: 'under5',
    store_gps: normalizedCfg,
    updated_at: nowIso
  });

  const empPayload = [];
  const attPayload = [];
  const shiftPayload = [];

  rootData.stores.forEach(st => {
    (st.employees || []).forEach(e => {
      empPayload.push({
        id: Number(e.id),
        store_id: st.id,
        name: e.name,
        role: e.role || '',
        phone: e.phone || '',
        hire_date: e.hireDate || '',
        scheduled_start: e.scheduledStart || '17:00',
        scheduled_end: e.scheduledEnd || '22:00',
        weekly_contract_hours: Number(e.weeklyContractHours) || 0,
        hourly_wage: Number(e.hourlyWage) || 10320,
        tax_type: e.taxType || '4ins',
        bank: e.bank || '',
        account: e.account || '',
        emergency: e.emergency || '',
        memo: e.memo || '',
        color_idx: Number(e.colorIdx) || 0,
        paid_dec: Boolean(e.paidDec),
        access_blocked: Boolean(e.accessBlocked),
        contracts: Array.isArray(e.contracts) ? e.contracts : [],
        updated_at: nowIso
      });
    });

    (st.attendances || []).forEach(a => {
      attPayload.push({
        id: Number(a.id),
        store_id: st.id,
        emp_id: Number(a.empId),
        date: a.date,
        actual_start: a.actualStart,
        actual_end: a.actualEnd,
        scheduled_start: a.scheduledStart,
        scheduled_end: a.scheduledEnd,
        approved_start: a.approvedStart,
        approved_end: a.approvedEnd,
        break_min: Number(a.breakMin) || 0,
        early_min: Number(a.earlyMin) || 0,
        late_min: Number(a.lateMin) || 0,
        approval_status: a.approvalStatus || 'normal',
        source: a.source || 'MANUAL',
        worker_note: a.workerNote || '',
        absent: Boolean(a.absent),
        updated_at: nowIso
      });
    });

    Object.entries(st.activeShifts || {}).forEach(([empIdStr, sh]) => {
      shiftPayload.push({
        emp_id: Number(empIdStr),
        store_id: st.id,
        date: sh.date,
        start_timestamp: Number(sh.startTimestamp),
        start_time_str: sh.startTimeSecStr || sh.startTimeStr,
        updated_at: nowIso
      });
    });
  });

  // 1. Upsert 순서: stores -> employees -> attendances / active_shifts (외래키 제약 준수)
  if (storePayload.length > 0) {
    const { error } = await supabase.from('stores').upsert(storePayload, { onConflict: 'id' });
    if (error) throw error;
  }
  if (empPayload.length > 0) {
    const { error } = await supabase.from('employees').upsert(empPayload, { onConflict: 'id' });
    if (error) throw error;
  }
  if (attPayload.length > 0) {
    const { error } = await supabase.from('attendances').upsert(attPayload, { onConflict: 'id' });
    if (error) throw error;
  }
  if (shiftPayload.length > 0) {
    const { error } = await supabase.from('active_shifts').upsert(shiftPayload, { onConflict: 'emp_id' });
    if (error) throw error;
  }

  // 2. 로컬에서 삭제된 레코드를 클라우드에서도 정리
  const keepStoreIds = new Set(storePayload.map(s => s.id));
  const keepEmpIds = new Set(empPayload.map(e => e.id));
  const keepAttIds = new Set(attPayload.map(a => a.id));
  const keepShiftEmpIds = new Set(shiftPayload.map(s => s.emp_id));

  const [curShifts, curAtts, curEmps, curStores] = await Promise.all([
    supabase.from('active_shifts').select('emp_id'),
    supabase.from('attendances').select('id'),
    supabase.from('employees').select('id'),
    supabase.from('stores').select('id')
  ]);

  const delShiftIds = (curShifts.data || []).map(r => Number(r.emp_id)).filter(id => !keepShiftEmpIds.has(id));
  if (delShiftIds.length > 0) await supabase.from('active_shifts').delete().in('emp_id', delShiftIds);

  const delAttIds = (curAtts.data || []).map(r => Number(r.id)).filter(id => !keepAttIds.has(id));
  if (delAttIds.length > 0) await supabase.from('attendances').delete().in('id', delAttIds);

  const delEmpIds = (curEmps.data || []).map(r => Number(r.id)).filter(id => !keepEmpIds.has(id));
  if (delEmpIds.length > 0) await supabase.from('employees').delete().in('id', delEmpIds);

  const delStoreIds = (curStores.data || []).map(r => r.id).filter(id => !keepStoreIds.has(id));
  if (delStoreIds.length > 0) await supabase.from('stores').delete().in('id', delStoreIds);

  return true;
}

export const StorageService = {
  isCloudEnabled() {
    return isSupabaseConfigured() && Boolean(getSupabaseClient());
  },

  loadRootData() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.stores && parsed.stores.length > 0) {
          parsed.stores = parsed.stores.filter(s => s.id !== PLATFORM_CONFIG_ID);
          parsed.platformConfig = normalizePlatformConfig(parsed.platformConfig || loadPlatformConfigLocal());
          savePlatformConfigLocal(parsed.platformConfig);
          return parsed;
        }
      }
    } catch (e) {
      console.warn('Storage load error:', e);
    }
    const initial = createInitialData();
    this.saveLocalOnly(initial);
    return initial;
  },

  saveLocalOnly(data) {
    try {
      if (data && data.platformConfig) {
        data.platformConfig = savePlatformConfigLocal(data.platformConfig);
      }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch (e) {
      console.warn('localStorage save error:', e);
    }
  },

  saveRootData(data, onStatusChange) {
    this.saveLocalOnly(data);
    if (!this.isCloudEnabled() || isApplyingRemote) return;

    if (typeof onStatusChange === 'function') onStatusChange('syncing');
    if (syncDebounceTimer) clearTimeout(syncDebounceTimer);
    syncDebounceTimer = setTimeout(async () => {
      try {
        await pushRootDataToSupabase(data);
        if (typeof onStatusChange === 'function') onStatusChange('connected');
      } catch (err) {
        console.error('Supabase sync push error:', err);
        if (typeof onStatusChange === 'function') onStatusChange('error');
      }
    }, 350);
  },

  async fetchRootDataFromCloud(prevActiveStoreId) {
    const supabase = getSupabaseClient();
    if (!supabase) return null;

    const [storesRes, empsRes, attsRes, shiftsRes] = await Promise.all([
      supabase.from('stores').select('*').order('created_at', { ascending: true }),
      supabase.from('employees').select('*').order('id', { ascending: true }),
      supabase.from('attendances').select('*').order('date', { ascending: true }),
      supabase.from('active_shifts').select('*')
    ]);

    if (storesRes.error) throw storesRes.error;
    if (empsRes.error) throw empsRes.error;
    if (attsRes.error) throw attsRes.error;
    if (shiftsRes.error) throw shiftsRes.error;

    const realStoreRows = (storesRes.data || []).filter(s => s.id !== PLATFORM_CONFIG_ID);
    // 최초 실행 시 DB가 비어 있으면 로컬 초기 샘플 데이터를 클라우드에 시딩
    if (realStoreRows.length === 0) {
      const seedData = this.loadRootData();
      await pushRootDataToSupabase(seedData);
      return seedData;
    }

    const cloudRoot = buildRootDataFromRows(
      storesRes.data,
      empsRes.data,
      attsRes.data,
      shiftsRes.data,
      prevActiveStoreId
    );
    isApplyingRemote = true;
    this.saveLocalOnly(cloudRoot);
    isApplyingRemote = false;
    return cloudRoot;
  },

  subscribeRealtime(onChangeCallback) {
    const supabase = getSupabaseClient();
    if (!supabase) return null;
    if (activeRealtimeChannel) return activeRealtimeChannel;

    let rtDebounce = null;
    const triggerRefresh = () => {
      if (rtDebounce) clearTimeout(rtDebounce);
      rtDebounce = setTimeout(() => {
        if (typeof onChangeCallback === 'function') onChangeCallback();
      }, 450);
    };

    activeRealtimeChannel = supabase
      .channel('albacheck-pro-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'stores' }, triggerRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'employees' }, triggerRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'attendances' }, triggerRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'active_shifts' }, triggerRefresh)
      .subscribe();

    return activeRealtimeChannel;
  },

  resetRootData(onStatusChange) {
    localStorage.removeItem(STORAGE_KEY);
    const initial = createInitialData();
    this.saveRootData(initial, onStatusChange);
    return initial;
  }
};