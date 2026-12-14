import { BUSINESS_REQUIRED_DOCS } from '../config/constants.js';
import { state, saveData, showToast } from '../state/store.js';
import { fmtWon, getWeekKey, getTodayLocalStr, formatKoreanDateTimeLabel } from '../utils/helpers.js';
import { calculateMonthlyPayroll } from '../utils/laborEngine.js';
import { getStoreSubscription, calcSubscriptionBilling } from './admin.js';

/**
 * 사장님 대시보드 상단(PC) 및 모바일 전체메뉴 드로어 내 구독 플랜 배너 렌더링
 */
function renderBossSubscriptionBanner(store) {
  if (!store) return;
  const banner = document.getElementById('boss-subscription-banner');
  const drawerSubCard = document.getElementById('mobile-drawer-sub-card');
  if (!banner && !drawerSubCard) return;

  const sub = getStoreSubscription(store);
  const billing = calcSubscriptionBilling(sub);

  let expiryText = sub.plan === 'starter' ? '무기한 무료 이용' : '만료일 미지정';
  let expiryBadgeCls = 'bg-slate-100 text-slate-600 border-slate-200';
  let bannerBorderCls = 'border-slate-200 bg-white';

  if (sub.expiresAt) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const exp = new Date(`${sub.expiresAt}T00:00:00`);
    const diffDays = Math.ceil((exp - today) / (1000 * 60 * 60 * 24));
    if (diffDays < 0) {
      expiryText = `⚠️ 구독 만료됨 (${sub.expiresAt})`;
      expiryBadgeCls = 'bg-rose-100 text-rose-800 border-rose-300';
      bannerBorderCls = 'border-rose-300 bg-rose-50/40';
    } else if (diffDays <= 7) {
      expiryText = `⏰ 만료 D-${diffDays} (${sub.expiresAt})`;
      expiryBadgeCls = 'bg-amber-100 text-amber-900 border-amber-300';
      bannerBorderCls = 'border-amber-300 bg-amber-50/40';
    } else {
      expiryText = `📅 만료일: ${sub.expiresAt}`;
      expiryBadgeCls = 'bg-indigo-50 text-brand-800 border-indigo-200';
    }
  }

  const priceHtml = billing.basePrice === 0
    ? `<span class="text-xs font-black text-slate-600">월 0원</span>`
    : billing.hasPromo
      ? `<span class="text-xs font-black text-brand-800 tabular-nums">월 ${fmtWon(billing.finalPrice)}</span> <span class="text-[11px] font-bold text-slate-400 line-through tabular-nums">${fmtWon(billing.basePrice)}</span>`
      : `<span class="text-xs font-black text-slate-900 tabular-nums">월 ${fmtWon(billing.basePrice)}</span>`;

  const pendingReq = sub.pendingRequest;
  const pendingHtml = pendingReq
    ? `<span class="px-2 py-0.5 rounded-lg bg-amber-200 text-amber-950 border border-amber-400 text-[11px] font-black">⏳ ${String(pendingReq.plan || '').toUpperCase()} (${pendingReq.months || 1}개월) 신청 대기</span>`
    : '';

  if (banner) {
    banner.className = `hidden md:flex rounded-2xl border-2 px-4 py-3 shadow-sm flex-wrap items-center justify-between gap-2.5 ${bannerBorderCls}`;
    banner.innerHTML = `
      <div class="flex flex-wrap items-center gap-2 min-w-0">
        <span class="text-[11px] font-black text-slate-500">이용 중인 플랜</span>
        <span class="px-2.5 py-0.5 rounded-lg border text-xs font-black ${billing.planInfo.badgeCls}">${billing.planInfo.label}</span>
        ${priceHtml}
        ${billing.hasPromo ? `<span class="px-2 py-0.5 rounded-lg bg-rose-100 text-rose-800 border border-rose-200 text-[11px] font-black">${billing.promoBadge}</span>` : ''}
        ${sub.promoNote ? `<span class="text-[11px] font-bold text-amber-900 bg-amber-100/80 px-2 py-0.5 rounded-lg border border-amber-200 truncate max-w-[240px]" title="${sub.promoNote}">🎁 ${sub.promoNote}</span>` : ''}
        ${pendingHtml}
      </div>
      <div class="flex flex-wrap items-center gap-2 shrink-0">
        <span class="px-2.5 py-1 rounded-xl border text-[11px] font-black ${expiryBadgeCls}">${expiryText}</span>
        <button type="button" onclick="openBossSubRequestModal()" class="px-3 py-1 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-[11px] font-black shadow-sm transition-colors">
          ${pendingReq ? '📩 신청내역 확인' : sub.plan === 'starter' ? '🚀 구독 신청' : '⚙️ 플랜 변경'}
        </button>
      </div>
    `;
  }

  // 모바일 전체메뉴 드로어 내 구독 플랜 카드 동기화 (요금제 비교 · 구독 신청 · 플랜 변경)
  if (drawerSubCard) {
    drawerSubCard.className = `p-3.5 rounded-2xl border-2 space-y-2.5 shadow-sm ${bannerBorderCls}`;
    drawerSubCard.innerHTML = `
      <div class="flex items-center justify-between gap-2">
        <span class="text-[11px] font-black text-slate-500">💳 이용 중인 구독 플랜</span>
        <span class="px-2 py-0.5 rounded-lg border text-[10px] font-black ${expiryBadgeCls}">${expiryText}</span>
      </div>
      <div class="flex flex-wrap items-center gap-1.5">
        <span class="px-2.5 py-0.5 rounded-lg border text-xs font-black ${billing.planInfo.badgeCls}">${billing.planInfo.label}</span>
        ${priceHtml}
        ${billing.hasPromo ? `<span class="px-1.5 py-0.5 rounded-md bg-rose-100 text-rose-800 text-[10px] font-black">${billing.promoBadge}</span>` : ''}
        ${sub.promoNote ? `<span class="text-[10px] font-bold text-amber-900 bg-amber-100/80 px-2 py-0.5 rounded-lg border border-amber-200 truncate max-w-full">🎁 ${sub.promoNote}</span>` : ''}
        ${pendingHtml}
      </div>
      <div class="grid grid-cols-2 gap-2 pt-0.5">
        <button type="button" onclick="closeMobileMoreDrawer(); openPlanGuideModal('request')" class="py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 text-xs font-black transition-colors">
          📋 요금제 비교
        </button>
        <button type="button" onclick="closeMobileMoreDrawer(); openBossSubRequestModal()" class="py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-black shadow-sm transition-colors">
          ${pendingReq ? '📩 신청내역 확인' : sub.plan === 'starter' ? '🚀 구독 신청' : '⚙️ 플랜 변경'}
        </button>
      </div>
    `;
  }
}

/**
 * 직원별 12월 급여 이체 완료 / 미지급 토글
 */
export function toggleEmpPaidStatus(empId, renderAll) {
  const emp = state.appData?.employees?.find(e => e.id === empId);
  if (!emp) return;
  emp.paidDec = !emp.paidDec;
  saveData();
  if (typeof renderAll === 'function') renderAll();
  showToast(`${emp.name}님 12월 급여 상태: ${emp.paidDec ? '이체 완료' : '미지급'}`, emp.paidDec ? 'success' : 'info');
}

/**
 * 알바생 승인 대기 건 사유 메모 저장
 */
export function updateWorkerNote(attId, note, renderAll) {
  const rec = state.appData?.attendances?.find(a => a.id === attId);
  if (!rec) return;
  rec.workerNote = (note || '').trim();
  saveData();
  if (typeof renderAll === 'function') renderAll();
  showToast('사장님께 전달할 사유가 저장되었습니다.', 'success');
}

/**
 * 사장님 대시보드 / 알바생 홈 전체 렌더링
 */
export function renderDashboard(pendingList = []) {
  if (!state.appData) return;

  const isBoss = state.uiState.mode === 'boss';
  document.getElementById('dash-boss')?.classList.toggle('hidden', !isBoss);
  document.getElementById('dash-worker')?.classList.toggle('hidden', isBoss);

  if (isBoss) {
    renderBossSubscriptionBanner(state.appData);
    const g = state.appData.storeGps || {};
    const bizInfo = BUSINESS_REQUIRED_DOCS[g.bizType || 'food'] || BUSINESS_REQUIRED_DOCS.food;

    const headingEl = document.getElementById('dash-store-heading');
    if (headingEl) headingEl.textContent = `${g.name || ''}`;

    const bizBadge = document.getElementById('dash-store-biztype');
    if (bizBadge) bizBadge.textContent = bizInfo.label;

    const sizeBadge = document.getElementById('dash-store-size-badge');
    if (sizeBadge) {
      const isOver5 = state.appData.workplaceSize === 'over5';
      sizeBadge.textContent = isOver5 ? '5인 이상' : '5인 미만';
      sizeBadge.className = isOver5
        ? 'px-2.5 py-0.5 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-xs font-black transition-colors'
        : 'px-2.5 py-0.5 rounded-lg bg-slate-900 hover:bg-brand-700 text-white text-xs font-black transition-colors';
    }

    const bizNoEl = document.getElementById('dash-store-bizno');
    if (bizNoEl) bizNoEl.textContent = g.bizNumber ? `사업자 ${g.bizNumber}` : `초대코드 ${state.appData.inviteCode}`;

    const addrEl = document.getElementById('dash-store-addr');
    if (addrEl) addrEl.textContent = `${g.address || '매장 주소 미등록'} · 대표 ${g.ownerName || '-'}`;

    const gpsBtnEl = document.getElementById('dash-gps-btn-label');
    if (gpsBtnEl) gpsBtnEl.textContent = `매장설정·GPS (${g.radius || 100}m)`;

    let sumCost = 0;
    let sumHoliday = 0;
    let attachedCnt = 0;
    const tbody = document.getElementById('dash-emp-tbody');
    const mCards = document.getElementById('dash-emp-mobile-cards');
    if (tbody) tbody.innerHTML = '';
    if (mCards) mCards.innerHTML = '';

    const requiredKeys = bizInfo.docs.filter(d => d.required).map(d => d.key);

    (state.appData.employees || []).forEach(emp => {
      const calc = calculateMonthlyPayroll(state.appData, emp, 2026, 12);
      sumCost += (calc.grossPay + calc.bossBurden);
      sumHoliday += calc.holidayPay;
      const docs = emp.contracts || [];
      const hasAllRequired = requiredKeys.every(rk => docs.some(d => (d.docType || 'contract') === rk));
      if (hasAllRequired) attachedCnt++;

      if (mCards) {
        mCards.innerHTML += `
          <div class="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
            <div class="flex items-center justify-between">
              <div>
                <span class="font-black text-slate-900 text-sm">${emp.name}</span>
                <span class="text-xs font-bold text-slate-500 ml-1">${emp.role}</span>
              </div>
              <button type="button" onclick="toggleEmpPaidStatus(${emp.id})" class="px-2.5 py-1 rounded-lg text-[11px] font-black ${emp.paidDec ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-700'}">
                ${emp.paidDec ? '✅ 이체완료' : '미지급'}
              </button>
            </div>
            <div class="flex items-center justify-between text-xs font-bold text-slate-600">
              <span>실근로 ${calc.totalNetHours.toFixed(1)}h · 주휴 ${fmtWon(calc.holidayPay)}</span>
              <span class="text-sm font-black text-brand-800 tabular-nums">${fmtWon(calc.netPay)}</span>
            </div>
          </div>
        `;
      }

      if (tbody) {
        tbody.innerHTML += `
          <tr class="hover:bg-slate-50">
            <td class="py-3.5 px-4">
              <div class="font-black text-slate-900">${emp.name} <span class="text-xs font-bold text-slate-500">(${emp.role})</span></div>
              <div class="text-xs font-bold text-indigo-700">계약 ${emp.scheduledStart}~${emp.scheduledEnd} · 시급 ${fmtWon(emp.hourlyWage)}</div>
            </td>
            <td class="py-3.5 px-4 text-center">
              ${hasAllRequired ? `<span class="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 text-xs font-black">필수완료 (${docs.length})</span>` : `<span class="px-2.5 py-1 rounded-full bg-rose-100 text-rose-800 text-xs font-black">서류미비 (${docs.length}/${requiredKeys.length})</span>`}
            </td>
            <td class="py-3.5 px-4 text-right font-bold tabular-nums">${calc.totalNetHours.toFixed(1)}h</td>
            <td class="py-3.5 px-4 text-right font-extrabold tabular-nums text-brand-700">${fmtWon(calc.holidayPay)}</td>
            <td class="py-3.5 px-4 text-right font-black tabular-nums text-slate-900">${fmtWon(calc.netPay)}</td>
            <td class="py-3.5 px-4 text-center">
              <button type="button" onclick="toggleEmpPaidStatus(${emp.id})" class="px-3 py-1 rounded-xl text-xs font-black transition-all ${emp.paidDec ? 'bg-emerald-600 text-white' : 'bg-slate-200 hover:bg-slate-300 text-slate-800'}">
                ${emp.paidDec ? '✅ 이체완료' : '미지급'}
              </button>
            </td>
          </tr>
        `;
      }
    });

    const totalCostEl = document.getElementById('kpi-total-cost');
    const totalHolEl = document.getElementById('kpi-total-holiday');
    const empCntEl = document.getElementById('kpi-emp-count');
    const contractRatioEl = document.getElementById('kpi-contract-ratio');
    if (totalCostEl) totalCostEl.textContent = fmtWon(sumCost);
    if (totalHolEl) totalHolEl.textContent = fmtWon(sumHoliday);
    if (empCntEl) empCntEl.textContent = `${state.appData.employees.length}명`;
    if (contractRatioEl) contractRatioEl.textContent = `필수서류 완료 ${attachedCnt}/${state.appData.employees.length}`;

    const missing = state.appData.employees.length - attachedCnt;
    document.getElementById('dash-contract-alert')?.classList.toggle('hidden', missing <= 0);
    const reqLabelEl = document.getElementById('dash-req-docs-label');
    if (reqLabelEl) reqLabelEl.textContent = bizInfo.docs.map(d => d.name).join('·');
    const missingCntEl = document.getElementById('dash-missing-count');
    if (missingCntEl) missingCntEl.textContent = `${missing}명`;

    const nowObj = new Date();
    const todayStr = getTodayLocalStr(nowObj);
    const kpiTodayLabel = document.getElementById('kpi-today-workers-label');
    if (kpiTodayLabel) {
      kpiTodayLabel.textContent = `오늘(${nowObj.getMonth() + 1}/${nowObj.getDate()}) 출근 현황`;
    }

    const todayNames = [];
    Object.keys(state.appData.activeShifts || {}).forEach(eid => {
      const e = state.appData.employees.find(x => x.id === Number(eid));
      if (e) todayNames.push(`${e.name}(근무중)`);
    });
    state.appData.attendances.filter(a => a.date === todayStr && !a.absent).forEach(a => {
      const e = state.appData.employees.find(x => x.id === a.empId);
      if (e && !todayNames.some(n => n.startsWith(e.name))) todayNames.push(`${e.name}(완료)`);
    });
    const todayWorkersEl = document.getElementById('kpi-today-workers');
    if (todayWorkersEl) {
      todayWorkersEl.textContent = todayNames.length > 0 ? todayNames.join(', ') : '아직 출근 기록 없음';
    }

    // 현재 출근 중(미퇴근) 직원 강제 마감 섹션 렌더링
    const activeEntries = Object.entries(state.appData.activeShifts || {});
    const activeSec = document.getElementById('boss-active-shifts-section');
    const activeListEl = document.getElementById('boss-active-shifts-list');
    const activeCntEl = document.getElementById('active-shifts-count');
    if (activeSec && activeListEl) {
      activeSec.classList.toggle('hidden', activeEntries.length === 0);
      if (activeCntEl) activeCntEl.textContent = `${activeEntries.length}명 근무중`;
      activeListEl.innerHTML = activeEntries.map(([eidStr, shift]) => {
        const emp = state.appData.employees.find(e => Number(e.id) === Number(eidStr));
        if (!emp) return '';
        const shiftDateObj = shift.startTimestamp ? new Date(Number(shift.startTimestamp)) : null;
        const hasValidTs = shiftDateObj && !Number.isNaN(shiftDateObj.getTime());
        const resolvedDate = hasValidTs ? getTodayLocalStr(shiftDateObj) : (shift.date || todayStr);
        const resolvedTimeSec = hasValidTs
          ? `${String(shiftDateObj.getHours()).padStart(2, '0')}:${String(shiftDateObj.getMinutes()).padStart(2, '0')}:${String(shiftDateObj.getSeconds()).padStart(2, '0')}`
          : (shift.startTimeSecStr || shift.startTimeStr);

        const elapsedMin = Math.max(0, Math.floor((Date.now() - (shift.startTimestamp || Date.now())) / 60000));
        const elapsedLabel = `${Math.floor(elapsedMin / 60)}시간 ${elapsedMin % 60}분 경과`;
        return `
          <div class="p-3.5 rounded-2xl bg-rose-50/70 border border-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div class="space-y-0.5">
              <div class="flex flex-wrap items-center gap-2">
                <span class="px-2 py-0.5 rounded-lg bg-emerald-600 text-white text-[11px] font-black animate-pulse">🟢 근무중</span>
                <span class="font-black text-slate-900 text-sm">${emp.name}</span>
                <span class="text-xs font-bold text-slate-500">(${emp.role})</span>
              </div>
              <div class="text-xs font-bold text-slate-700">
                출근: <strong class="text-slate-900 tabular-nums">${formatKoreanDateTimeLabel(resolvedDate, resolvedTimeSec)}</strong> (${elapsedLabel}) · 계약종료: <strong class="text-indigo-800">${emp.scheduledEnd}</strong>
              </div>
            </div>
            <div class="flex flex-wrap gap-1.5 shrink-0">
              <button type="button" onclick="quickForceCloseShift(${emp.id})" class="px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-black">
                ⚡ 계약종료(${emp.scheduledEnd}) 마감
              </button>
              <button type="button" onclick="openBossForceCloseModal(${emp.id})" class="px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black">
                🔴 시각 지정 마감
              </button>
            </div>
          </div>
        `;
      }).join('');
    }

    const appCntEl = document.getElementById('approval-section-count');
    if (appCntEl) appCntEl.textContent = `${pendingList.length}건 대기`;

    const appListEl = document.getElementById('boss-approval-list');
    if (appListEl) {
      if (pendingList.length === 0) {
        appListEl.innerHTML = `<div class="py-5 text-center text-xs font-bold text-slate-400 bg-slate-50 rounded-2xl border border-dashed border-slate-200">승인 대기 중인 조기출근·연장근무·누락 정정 건이 없습니다.</div>`;
      } else {
        appListEl.innerHTML = pendingList.map(rec => {
          const emp = state.appData.employees.find(e => e.id === rec.empId);
          if (!emp) return '';
          const isCorrection = rec.source === 'CORRECTION';
          const extraTotal = (rec.earlyMin || 0) + (rec.lateMin || 0);
          return `
            <div class="p-4 rounded-2xl ${isCorrection ? 'bg-indigo-50/70 border-2 border-indigo-300' : 'bg-amber-50/70 border-2 border-amber-300'} flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div class="space-y-1">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="px-2 py-0.5 rounded-lg bg-slate-900 text-amber-300 text-xs font-black">${rec.date}</span>
                  <span class="font-black text-slate-900 text-sm">${emp.name}</span>
                  ${isCorrection
                    ? `<span class="px-2 py-0.5 rounded-lg bg-brand-600 text-white text-xs font-black">✍️ 출퇴근 누락 정정 요청</span>`
                    : `<span class="px-2 py-0.5 rounded-lg bg-rose-100 text-rose-800 text-xs font-black">+${extraTotal}분 감지</span>`
                  }
                </div>
                <div class="text-xs font-bold text-slate-700">
                  ${isCorrection
                    ? `요청 근무시간: <strong class="text-brand-800">${rec.actualStart}~${rec.actualEnd}</strong> <span class="text-slate-500">(승인 전 급여 미반영)</span>`
                    : `계약 <strong class="text-indigo-800">${rec.scheduledStart}~${rec.scheduledEnd}</strong> → 실제 GPS <strong class="text-rose-700">${rec.actualStart}~${rec.actualEnd}</strong>`
                  }
                </div>
                <div class="text-xs font-semibold text-slate-600 bg-white/80 px-2.5 py-1 rounded-xl border border-amber-200">💬 ${rec.workerNote || '(사유 미입력)'}</div>
              </div>
              <div class="flex flex-wrap gap-1.5 shrink-0">
                <button type="button" onclick="approveAttendanceFull(${rec.id})" class="px-3 py-2 rounded-xl bg-emerald-600 text-white text-xs font-black">✅ ${isCorrection ? '정정 승인' : '전체 인정'}</button>
                <button type="button" onclick="openPartialApproveModal(${rec.id})" class="px-3 py-2 rounded-xl bg-brand-600 text-white text-xs font-black">⚙️ 일부 인정</button>
                <button type="button" onclick="rejectAttendanceExtra(${rec.id})" class="px-3 py-2 rounded-xl bg-slate-200 text-slate-800 text-xs font-black">❌ ${isCorrection ? '반려' : '미인정'}</button>
              </div>
            </div>
          `;
        }).join('');
      }
    }
  } else {
    const emp = state.appData.employees.find(e => e.id === state.uiState.selectedWorkerId);
    if (!emp) return;
    const calc = calculateMonthlyPayroll(state.appData, emp, 2026, 12);

    const weeklyContractH = Number(emp.weeklyContractHours) || 0;
    const isHolidayEligibleContract = weeklyContractH >= 15;

    const pillEl = document.getElementById('wd-store-pill');
    const nameEl = document.getElementById('wd-name');
    const roleEl = document.getElementById('wd-role');
    const hoursEl = document.getElementById('wd-total-hours');
    const payEl = document.getElementById('wd-net-pay');

    if (pillEl) pillEl.textContent = `🏪 ${state.appData.storeGps.name}`;
    if (nameEl) nameEl.textContent = emp.name;
    if (roleEl) roleEl.textContent = `${emp.role} · 계약 ${emp.scheduledStart}~${emp.scheduledEnd} (주 ${weeklyContractH}h) · 시급 ${fmtWon(emp.hourlyWage)}`;
    if (hoursEl) hoursEl.textContent = `${calc.totalNetHours.toFixed(1)}시간 (${calc.workDays}일)`;
    if (payEl) payEl.textContent = fmtWon(calc.netPay);

    const gaugeBox = document.getElementById('wd-holiday-gauge-box');
    if (gaugeBox) {
      gaugeBox.classList.toggle('hidden', !isHolidayEligibleContract);
    }

    if (isHolidayEligibleContract) {
      const curWkKey = getWeekKey(getTodayLocalStr());
      const wk = calc.weeks[curWkKey] || { netHours: 0, hasAbsent: false };
      const pct = Math.min(100, Math.round((wk.netHours / 15) * 100));
      const wkHrsEl = document.getElementById('wd-week-hours');
      const barEl = document.getElementById('wd-holiday-bar');
      if (wkHrsEl) wkHrsEl.textContent = `${wk.netHours.toFixed(1)}시간 / 15시간`;
      if (barEl) barEl.style.width = `${pct}%`;

      const hBadge = document.getElementById('wd-holiday-badge');
      const hMsg = document.getElementById('wd-holiday-msg');
      if (hBadge && hMsg) {
        if (wk.hasAbsent) {
          hBadge.className = 'text-xs font-extrabold px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-800';
          hBadge.textContent = '결근 미해당';
          hMsg.textContent = '⚠️ 이번 주 결근이 있어 주휴수당 대상에서 제외되었습니다.';
        } else if (wk.netHours >= 15) {
          const wkHoliday = Math.round((Math.min(wk.netHours, 40) / 40) * 8 * emp.hourlyWage);
          hBadge.className = 'text-xs font-extrabold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800';
          hBadge.textContent = '🎉 달성 완료!';
          hMsg.innerHTML = `✅ 이번 주 주휴수당 조건 충족! 예상 주휴수당: <strong class="text-brand-700">${fmtWon(wkHoliday)}</strong>`;
        } else {
          const remain = (15 - wk.netHours).toFixed(1);
          hBadge.className = 'text-xs font-extrabold px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800';
          hBadge.textContent = `${remain}h 남음`;
          hMsg.textContent = `💡 주 15시간 달성까지 ${remain}시간 남았습니다! 개근 시 주휴수당이 지급됩니다.`;
        }
      }
    }

    const myPending = state.appData.attendances.filter(a => a.empId === emp.id && a.approvalStatus === 'pending' && !a.absent);
    document.getElementById('wd-pending-section')?.classList.toggle('hidden', myPending.length === 0);
    const pBadge = document.getElementById('wd-pending-badge');
    if (pBadge) pBadge.textContent = `${myPending.length}건`;

    const pList = document.getElementById('wd-pending-list');
    if (pList) {
      pList.innerHTML = myPending.map(rec => `
        <div class="p-3 rounded-2xl bg-amber-50 border border-amber-300 space-y-2">
          <div class="flex items-center justify-between text-xs font-black">
            <span>${rec.date} · ${rec.source === 'CORRECTION' ? '✍️ 누락 정정 요청' : '실제'} ${rec.actualStart}~${rec.actualEnd}</span>
            <span class="px-2 py-0.5 rounded bg-amber-200 text-amber-950">승인 대기</span>
          </div>
          <div class="flex gap-2">
            <input type="text" id="wnote-${rec.id}" value="${rec.workerNote || ''}" placeholder="사유 입력 (예: 재고 정리 지원)" class="flex-1 px-3 py-1.5 text-xs font-bold border border-amber-300 rounded-xl bg-white" />
            <button type="button" onclick="updateWorkerNote(${rec.id}, document.getElementById('wnote-${rec.id}').value)" class="px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-extrabold shrink-0">저장</button>
          </div>
        </div>
      `).join('');
    }
  }
}