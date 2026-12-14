import { STORAGE_KEY } from '../config/constants.js';
import { getSupabaseClient, isSupabaseConfigured } from '../config/supabaseConfig.js';
import { makeAtt } from '../utils/laborEngine.js';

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
    activeShifts: {}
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
    activeShifts: {}
  };

  return { activeStoreId: 'store-1', stores: [store1, store2] };
}

let syncDebounceTimer = null;
let isApplyingRemote = false;
let activeRealtimeChannel = null;

/**
 * 관계형 DB row들을 프론트엔드 rootData 구조로 변환
 */
function buildRootDataFromRows(storesRows, empRows, attRows, shiftRows, prevActiveStoreId) {
  const stores = (storesRows || []).map(st => {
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
    delete rawGps._subscription;

    return {
      id: st.id,
      inviteCode: st.invite_code,
      workplaceSize: st.workplace_size || 'under5',
      storeGps: rawGps,
      subscription,
      employees: storeEmps,
      attendances: storeAtts,
      activeShifts
    };
  });

  const activeStoreId = stores.some(s => s.id === prevActiveStoreId)
    ? prevActiveStoreId
    : (stores[0]?.id || 'store-1');

  return { activeStoreId, stores };
}

/**
 * 현재 rootData를 Supabase 4개 테이블에 일괄 동기화 (upsert + 삭제 반영)
 */
async function pushRootDataToSupabase(rootData) {
  const supabase = getSupabaseClient();
  if (!supabase || !rootData || !Array.isArray(rootData.stores)) return false;

  const nowIso = new Date().toISOString();

  const storePayload = rootData.stores.map(st => ({
    id: st.id,
    invite_code: st.inviteCode,
    workplace_size: st.workplaceSize || 'under5',
    store_gps: {
      ...(st.storeGps || {}),
      _subscription: st.subscription || null
    },
    updated_at: nowIso
  }));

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
        if (parsed && parsed.stores && parsed.stores.length > 0) return parsed;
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

    // 최초 실행 시 DB가 비어 있으면 로컬 초기 샘플 데이터를 클라우드에 시딩
    if (!storesRes.data || storesRes.data.length === 0) {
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