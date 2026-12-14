export const STORAGE_KEY = 'albacheck_pro_v6_clean_data';
export const LEGAL_MIN_WAGE_2026 = 10320;

const _bootNow = new Date();
export const TODAY_STR = `${_bootNow.getFullYear()}-${String(_bootNow.getMonth() + 1).padStart(2, '0')}-${String(_bootNow.getDate()).padStart(2, '0')}`;

export const EMP_COLORS = [
  { bg: 'bg-blue-100', text: 'text-blue-900', border: 'border-blue-300', dot: 'bg-blue-600' },
  { bg: 'bg-emerald-100', text: 'text-emerald-900', border: 'border-emerald-300', dot: 'bg-emerald-600' },
  { bg: 'bg-purple-100', text: 'text-purple-900', border: 'border-purple-300', dot: 'bg-purple-600' },
  { bg: 'bg-amber-100', text: 'text-amber-900', border: 'border-amber-300', dot: 'bg-amber-600' },
  { bg: 'bg-pink-100', text: 'text-pink-900', border: 'border-pink-300', dot: 'bg-pink-600' },
];

export const KR_HOLIDAYS = {
  '2026-01-01': '신정', '2026-02-16': '설날 연휴', '2026-02-17': '설날', '2026-02-18': '설날 연휴',
  '2026-03-01': '삼일절', '2026-03-02': '대체공휴일', '2026-05-05': '어린이날', '2026-05-24': '부처님오신날',
  '2026-05-25': '대체공휴일', '2026-06-03': '지방선거일', '2026-06-06': '현충일', '2026-08-15': '광복절',
  '2026-08-17': '대체공휴일', '2026-09-24': '추석 연휴', '2026-09-25': '추석', '2026-09-26': '추석 연휴',
  '2026-10-03': '개천절', '2026-10-05': '대체공휴일', '2026-10-09': '한글날', '2026-12-25': '성탄절',
  '2027-01-01': '신정', '2027-02-06': '설날 연휴', '2027-02-07': '설날', '2027-02-08': '설날 연휴',
  '2027-02-09': '대체공휴일', '2027-03-01': '삼일절', '2027-05-05': '어린이날', '2027-05-13': '부처님오신날',
  '2027-06-06': '현충일', '2027-08-15': '광복절', '2027-08-16': '대체공휴일', '2027-09-14': '추석 연휴',
  '2027-09-15': '추석', '2027-09-16': '추석 연휴', '2027-10-03': '개천절', '2027-10-04': '대체공휴일',
  '2027-10-09': '한글날', '2027-12-25': '성탄절'
};

export const BUSINESS_REQUIRED_DOCS = {
  food: {
    label: '☕ 일반음식점·카페·치킨',
    docs: [
      { key: 'contract', name: '표준근로계약서', required: true },
      { key: 'health', name: '보건증(건강진단결과서)', required: true },
      { key: 'id_bank', name: '신분증·급여통장 사본', required: true }
    ],
    notice: '식품위생법상 요식업·카페·치킨집은 알바생 근무 시작 전 [보건증]이 필수이며, 미보유 시 사업주·근로자 모두 과태료 대상입니다.'
  },
  retail: {
    label: '🏪 편의점·마트·소매업',
    docs: [
      { key: 'contract', name: '표준근로계약서', required: true },
      { key: 'id_bank', name: '신분증·급여통장 사본', required: true }
    ],
    notice: '도소매·편의점 업종은 근로계약서 교부 및 만 18세 미만 연소자 채용 시 가족관계증명서·친권자 동의서가 추가 필요합니다.'
  },
  academy: {
    label: '📚 학원·스터디카페·교습소',
    docs: [
      { key: 'contract', name: '표준근로계약서', required: true },
      { key: 'id_bank', name: '신분증·급여통장 사본', required: true },
      { key: 'etc', name: '성범죄·아동학대 경력조회 동의서', required: true }
    ],
    notice: '아동·청소년 관련 교육시설은 채용 전 성범죄 및 아동학대 관련 범죄전력 조회 회신서 보관이 법적 의무입니다.'
  },
  general: {
    label: '🏢 기타 일반 사업장',
    docs: [
      { key: 'contract', name: '표준근로계약서', required: true },
      { key: 'id_bank', name: '신분증·급여통장 사본', required: true }
    ],
    notice: '근로기준법 제17조에 따라 임금·소정근로시간·휴일이 명시된 표준근로계약서를 반드시 작성·교부해야 합니다.'
  }
};

export const DOC_CATEGORY_LABELS = {
  contract: '근로계약서',
  health: '보건증',
  id_bank: '신분증·통장',
  etc: '기타서류'
};

export const GUIDE_WIKI_ITEMS = [
  { id: 1, cat: 'labor', catLabel: '근로기준법 & 주휴수당', badge: '💰 절세 팁', badgeCls: 'bg-emerald-100 text-emerald-800 border-emerald-300', title: '주휴수당 발생 3대 조건과 정확한 계산 공식은?', body: '<p>1주 소정근로시간이 <strong>15시간 이상</strong>이고 소정근로일을 <strong>개근</strong>한 근로자에게 지급합니다. 공식: <code>(1주 소정근로시간 ÷ 40) × 8 × 시급</code></p>', ctaLabel: '채용 시뮬레이터로 계산해보기 →', ctaAction: "openGuideSubTab('sim')" },
  { id: 2, cat: 'labor', catLabel: '근로기준법 & 주휴수당', badge: '🚨 과태료 주의', badgeCls: 'bg-rose-100 text-rose-800 border-rose-300', title: '초단시간(주 14시간) 계약인데 대타·연장으로 15시간이 넘으면?', body: '<p>4주 평균 1주 소정근로시간이 15시간 이상으로 반복되면 주휴수당·퇴직금이 발생할 수 있으므로 사전 승인 없는 초과근무를 제한해야 합니다.</p>', ctaLabel: '직원별 계약시간 설정하기 →', ctaAction: "switchTab('employees')" },
  { id: 3, cat: 'labor', catLabel: '근로기준법 & 주휴수당', badge: '⚖️ 법정 기준', badgeCls: 'bg-indigo-100 text-indigo-800 border-indigo-300', title: '법정 휴게시간 (4시간당 30분, 8시간당 1시간) 부여 의무', body: '<p>근로기준법 제54조에 따라 4시간 근무 시 30분, 8시간 근무 시 1시간 이상의 무급 휴게시간을 근로시간 도중에 반드시 부여해야 합니다.</p>', ctaLabel: '급여 및 휴게 차감 확인 →', ctaAction: "switchTab('payroll')" },
  { id: 4, cat: 'labor', catLabel: '근로기준법 & 주휴수당', badge: '📌 5인 이상 필수', badgeCls: 'bg-amber-100 text-amber-900 border-amber-300', title: '상시근로자 5인 미만 vs 5인 이상 사업장 핵심 차이', body: '<p>5인 이상 사업장은 연장·야간(22:00~06:00)·휴일 근로 시 통상시급의 <strong>1.5배 가산수당</strong>과 연차유급휴가가 적용됩니다.</p>', ctaLabel: '급여대장에서 가산수당 확인 →', ctaAction: "switchTab('payroll')" },
  { id: 5, cat: 'tax', catLabel: '4대보험 & 세무 실무', badge: '💰 절세 팁', badgeCls: 'bg-emerald-100 text-emerald-800 border-emerald-300', title: '4대보험 vs 3.3% 사업소득 vs 일용근로소득 선택 기준', body: '<p>월 60시간 이상 일반 알바생은 4대보험 가입이 원칙이며, 1개월 미만 단기 알바는 일용근로소득(일당 15만 원까지 비과세)이 유리합니다.</p>', ctaLabel: '세무 시뮬레이터로 비교하기 →', ctaAction: "switchTab('tax')" },
  { id: 6, cat: 'tax', catLabel: '4대보험 & 세무 실무', badge: '⚖️ 법정 기준', badgeCls: 'bg-indigo-100 text-indigo-800 border-indigo-300', title: '초단시간(월 60시간 미만) 근로자도 3개월 이상 근무 시 고용보험 필수', body: '<p>국민연금·건강보험은 제외되더라도 생업 목적으로 3개월 이상 계속 근무하면 고용보험(산재보험은 1일부터 필수)에 가입해야 합니다.</p>', ctaLabel: '세무 유형별 공제액 확인 →', ctaAction: "switchTab('tax')" },
  { id: 7, cat: 'tax', catLabel: '4대보험 & 세무 실무', badge: '🚨 과태료 주의', badgeCls: 'bg-rose-100 text-rose-800 border-rose-300', title: '매월 10일 원천세 신고 및 간이지급명세서 제출 일정', body: '<p>급여 지급 다음 달 10일까지 홈택스에 원천세 신고·납부를 완료해야 가산세를 예방할 수 있습니다.</p>', ctaLabel: '급여대장 확인 →', ctaAction: "switchTab('payroll')" },
  { id: 8, cat: 'severance', catLabel: '퇴직금 & 연차수당', badge: '💰 절세 팁', badgeCls: 'bg-emerald-100 text-emerald-800 border-emerald-300', title: '퇴직금 발생 기준과 초단시간 근로자 면제 조건', body: '<p>계속근로 1년 이상 + 4주 평균 주 15시간 이상 근무 시 퇴직금이 발생합니다. 주 15시간 미만은 퇴직금 대상에서 제외됩니다.</p>', ctaLabel: '채용 시뮬레이터 보기 →', ctaAction: "openGuideSubTab('sim')" },
  { id: 9, cat: 'contract', catLabel: '계약·급여·과태료 예방', badge: '🚨 과태료 주의', badgeCls: 'bg-rose-100 text-rose-800 border-rose-300', title: '표준근로계약서 및 임금명세서 교부 의무 (과태료 예방)', body: '<p>근로계약서 미작성·미교부 시 최대 500만 원 벌금, 산출내역이 포함된 임금명세서 미교부 시 과태료가 부과됩니다.</p>', ctaLabel: '직원별 계약서 사진 첨부하기 →', ctaAction: "switchTab('employees')" }
];