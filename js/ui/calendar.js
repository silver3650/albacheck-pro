import { state, saveData, showToast } from '../state/store.js';
import {
  getKoreanHolidayName,
  getEmpDisplayInfo,
  getEmpColor,
  fmtWon,
  calcStayHours,
  calcLegalBreakMin,
  getTodayLocalStr,
  formatKoreanDateTimeLabel
} from '../utils/helpers.js';
import { computeCappedSchedule, makeAtt, analyzeAttendance, getApprovalStatusBadge, getAttendanceSourceBadge, calculateMonthlyPayroll } from '../utils/laborEngine.js';

function isBossMode() {
  return state.uiState.authRole === 'boss' && state.uiState.mode === 'boss';
}

function getStoreGraceOptions() {
  const g = state.appData?.storeGps || {};
  return {
    earlyGraceMin: g.earlyGraceMin ?? 15,
    lateGraceMin: g.lateGraceMin ?? 15
  };
}

export function changeCalendarMonth(delta) {
  state.uiState.calMonth += delta;
  if (state.uiState.calMonth > 12) { state.uiState.calMonth = 1; state.uiState.calYear++; }
  if (state.uiState.calMonth < 1) { state.uiState.calMonth = 12; state.uiState.calYear--; }
  renderCalendar();
}

export function goCalendarToday() {
  const now = new Date();
  state.uiState.calYear = now.getFullYear();
  state.uiState.calMonth = now.getMonth() + 1;
  state.uiState.calSelectedDate = getTodayLocalStr(now);
  resetCalendarInlineForm();
  renderCalendar();
}

export function setCalFilterEmp(empId) {
  state.uiState.calFilterEmpId = empId;
  renderCalendar();
}

export function selectCalendarDate(dateStr) {
  state.uiState.calSelectedDate = dateStr;
  resetCalendarInlineForm();
  renderCalendar();
}

export function renderCalendar() {
  const isBoss = isBossMode();
  const targetWorkerId = Number(state.uiState.selectedWorkerId);
  const nowObj = new Date();
  const todayStr = getTodayLocalStr(nowObj);

  document.getElementById('cal-month-label').textContent = `${state.uiState.calYear}.${String(state.uiState.calMonth).padStart(2, '0')}`;
  const todayBtn = document.getElementById('btn-cal-today');
  if (todayBtn) {
    todayBtn.textContent = `오늘(${nowObj.getMonth() + 1}/${nowObj.getDate()})`;
  }
  document.getElementById('btn-cal-store-gps').classList.toggle('hidden', !isBoss);
  document.getElementById('cal-boss-filter').classList.toggle('hidden', !isBoss);
  document.getElementById('cal-worker-summary').classList.toggle('hidden', isBoss);

  if (isBoss) {
    const chipsEl = document.getElementById('cal-filter-chips');
    chipsEl.innerHTML = `
      <button onclick="setCalFilterEmp('all')" class="px-3 py-1 rounded-xl text-xs font-extrabold border-2 ${state.uiState.calFilterEmpId === 'all' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-300'}">전체 (${state.appData.employees.length}명)</button>
      ${state.appData.employees.map(emp => {
        const active = state.uiState.calFilterEmpId === emp.id;
        const col = getEmpColor(emp);
        const disp = getEmpDisplayInfo(emp, state.appData.employees);
        return `<button onclick="setCalFilterEmp(${emp.id})" class="px-3 py-1 rounded-xl text-xs font-extrabold border-2 inline-flex items-center gap-1.5 ${active ? 'bg-brand-600 text-white border-brand-600' : 'bg-white text-slate-700 border-slate-300'}"><span class="w-2 h-2 rounded-full ${active ? 'bg-white' : col.dot}"></span>${disp.uniqueName}</button>`;
      }).join('')}
    `;
  } else {
    const emp = state.appData.employees.find(e => Number(e.id) === targetWorkerId);
    if (emp) {
      const calc = calculateMonthlyPayroll(state.appData, emp, state.uiState.calYear, state.uiState.calMonth);
      document.getElementById('cal-worker-summary-text').textContent = `${emp.name}님의 ${state.uiState.calMonth}월 근무: 총 ${calc.workDays}일 · 실근로 ${calc.totalNetHours.toFixed(1)}h`;
      document.getElementById('cal-worker-summary-pay').textContent = `예상 실수령: ${fmtWon(calc.netPay)}`;
    }
  }

  const gridEl = document.getElementById('calendar-grid');
  gridEl.innerHTML = '';
  const firstDay = new Date(state.uiState.calYear, state.uiState.calMonth - 1, 1).getDay();
  const daysInMonth = new Date(state.uiState.calYear, state.uiState.calMonth, 0).getDate();
  const totalCells = Math.ceil((firstDay + daysInMonth) / 7) * 7;

  for (let i = 0; i < totalCells; i++) {
    const dayNum = i - firstDay + 1;
    if (dayNum < 1 || dayNum > daysInMonth) { gridEl.innerHTML += `<div class="cal-cell bg-slate-50/70 p-1.5"></div>`; continue; }
    const dateStr = `${state.uiState.calYear}-${String(state.uiState.calMonth).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
    const isSelected = state.uiState.calSelectedDate === dateStr;
    const isToday = dateStr === todayStr;
    const dow = i % 7;
    const holidayName = getKoreanHolidayName(dateStr);
    const isRedDay = dow === 0 || Boolean(holidayName);
    const dayColor = isRedDay ? 'text-rose-600' : dow === 6 ? 'text-sky-600' : 'text-slate-800';

    let dayAtts = state.appData.attendances.filter(a => a.date === dateStr);
    if (isBoss) {
      if (state.uiState.calFilterEmpId !== 'all') dayAtts = dayAtts.filter(a => Number(a.empId) === Number(state.uiState.calFilterEmpId));
    } else {
      dayAtts = dayAtts.filter(a => Number(a.empId) === targetWorkerId);
    }

    let liveBadges = '';
    Object.entries(state.appData.activeShifts || {}).forEach(([eidStr, shift]) => {
      const eid = Number(eidStr);
      if (shift.date !== dateStr) return;
      if (!isBoss && eid !== targetWorkerId) return;
      if (isBoss && state.uiState.calFilterEmpId !== 'all' && Number(state.uiState.calFilterEmpId) !== eid) return;
      const emp = state.appData.employees.find(e => Number(e.id) === eid);
      if (emp) liveBadges += `<div class="px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-black truncate animate-pulse">🟢 ${getEmpDisplayInfo(emp, state.appData.employees).shortUniqueName}</div>`;
    });

    const badgesHtml = dayAtts.map(a => {
      const emp = state.appData.employees.find(e => e.id === a.empId);
      if (!emp) return '';
      const col = getEmpColor(emp);
      const disp = getEmpDisplayInfo(emp, state.appData.employees);
      if (a.absent) return `<div class="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px] font-black truncate">결근 · ${disp.shortUniqueName}</div>`;
      const res = analyzeAttendance(a);
      return `<div class="px-1.5 py-0.5 rounded ${col.bg} ${col.text} border ${col.border} text-[10px] font-extrabold truncate">${a.approvalStatus === 'pending' ? '⏳' : ''}${disp.shortUniqueName} ${res.netHours.toFixed(1)}h</div>`;
    }).join('');

    gridEl.innerHTML += `
      <div onclick="selectCalendarDate('${dateStr}')" class="cal-cell p-1.5 cursor-pointer transition-all flex flex-col gap-1 ${isSelected ? 'bg-indigo-50 ring-2 ring-inset ring-brand-600' : holidayName ? 'bg-rose-50/40 hover:bg-rose-50/70' : 'bg-white hover:bg-slate-50'}">
        <div class="flex items-center justify-between gap-1">
          <span class="text-xs font-black ${dayColor} ${isToday ? 'px-1.5 py-0.5 rounded-full bg-brand-600 text-white' : ''}">${dayNum}</span>
          ${holidayName ? `<span class="text-[9px] font-black text-rose-600 truncate">${holidayName}</span>` : ''}
        </div>
        <div class="space-y-1 overflow-hidden">${liveBadges}${badgesHtml}</div>
      </div>
    `;
  }
  renderCalendarDetailPanel();
}

export function renderCalendarDetailPanel() {
  const isBoss = isBossMode();
  const targetWorkerId = Number(state.uiState.selectedWorkerId);
  const dateStr = state.uiState.calSelectedDate;
  const dObj = new Date(dateStr + 'T00:00:00');
  const dayNames = ['일', '월', '화', '수', '목', '금', '토'];
  const holidayName = getKoreanHolidayName(dateStr);
  const isRedDay = dObj.getDay() === 0 || Boolean(holidayName);
  const dateTitleEl = document.getElementById('cal-detail-date');
  dateTitleEl.className = `text-lg font-black ${isRedDay ? 'text-rose-600' : 'text-slate-900'}`;
  dateTitleEl.textContent = `${dateStr} (${dayNames[dObj.getDay()]})${holidayName ? ` · ${holidayName}` : ''}`;

  let recs = state.appData.attendances.filter(a => a.date === dateStr);
  if (!isBoss) recs = recs.filter(a => Number(a.empId) === targetWorkerId);
  document.getElementById('cal-detail-count').textContent = `${recs.length}건`;

  const listEl = document.getElementById('cal-detail-list');
  if (recs.length === 0) {
    listEl.innerHTML = `<div class="py-5 text-center text-xs font-bold text-slate-400 bg-slate-50 rounded-2xl border border-dashed border-slate-200">선택된 날짜에 근태 기록이 없습니다.</div>`;
  } else {
    listEl.innerHTML = recs.map(r => {
      const emp = state.appData.employees.find(e => e.id === r.empId);
      if (!emp) return '';
      const disp = getEmpDisplayInfo(emp, state.appData.employees);
      const res = analyzeAttendance(r);
      return `
        <div class="p-3 rounded-2xl border-2 ${r.approvalStatus === 'pending' ? 'border-amber-300 bg-amber-50/40' : 'border-slate-200 bg-slate-50/60'} space-y-1.5">
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-1.5 flex-wrap">
              <span class="font-black text-slate-900 text-sm">${disp.uniqueName}</span>
              ${getAttendanceSourceBadge(r.source)}
              ${getApprovalStatusBadge(r)}
            </div>
            <div class="flex items-center gap-1 shrink-0">
              <button onclick="editCalendarRecord(${r.id})" class="px-2 py-1 rounded-lg bg-white border border-slate-300 text-[11px] font-extrabold">수정</button>
              <button onclick="deleteCalendarRecord(${r.id})" class="px-2 py-1 rounded-lg bg-white border border-slate-300 text-[11px] font-extrabold text-rose-700">삭제</button>
            </div>
          </div>
          ${r.absent
            ? `<div class="text-xs font-black text-rose-700">🚫 결근 처리</div>`
            : (r.source === 'CORRECTION' && (r.approvalStatus === 'pending' || r.approvalStatus === 'rejected'))
              ? `<div class="text-xs font-bold text-amber-900">• 요청: <strong>${formatKoreanDateTimeLabel(r.date, r.actualStart)} ~ ${formatKoreanDateTimeLabel(r.date, r.actualEnd)}</strong> (${r.approvalStatus === 'rejected' ? '반려됨 · 급여 미반영' : '사장님 승인 대기 중 · 0h'})</div>`
              : `<div class="text-xs font-bold text-slate-700">• 인정: <strong class="text-slate-900">${formatKoreanDateTimeLabel(r.date, r.approvedStart)} ~ ${r.approvedEnd}</strong> (실근로 <strong class="text-brand-700">${res.netHours.toFixed(1)}h</strong> · ${fmtWon(Math.round(res.netHours * emp.hourlyWage))})</div>`
          }
          ${r.workerNote ? `<div class="text-[11px] font-semibold text-slate-500">💬 ${r.workerNote}</div>` : ''}
          ${isBoss && r.approvalStatus === 'pending' && !r.absent ? `
            <div class="flex gap-1.5 pt-1">
              <button onclick="approveAttendanceFull(${r.id})" class="flex-1 py-1.5 rounded-xl bg-emerald-600 text-white text-[11px] font-black">✅ 전체인정</button>
              <button onclick="openPartialApproveModal(${r.id})" class="flex-1 py-1.5 rounded-xl bg-brand-600 text-white text-[11px] font-black">⚙️ 일부인정</button>
              <button onclick="rejectAttendanceExtra(${r.id})" class="flex-1 py-1.5 rounded-xl bg-slate-300 text-slate-800 text-[11px] font-black">❌ 미인정</button>
            </div>
          ` : ''}
        </div>
      `;
    }).join('');
  }
}

export function resetCalendarInlineForm() {
  const editInput = document.getElementById('cif-edit-id');
  if (!editInput) return;
  editInput.value = '';
  document.getElementById('cal-form-title').innerHTML = `<i class="fa-solid fa-pen-to-square text-brand-600"></i> 이 날짜에 근태 바로 기록`;
  document.getElementById('btn-cif-submit').textContent = '캘린더에 저장';
  document.getElementById('btn-cal-form-cancel-edit').classList.add('hidden');
  document.getElementById('cif-absent').checked = false;
  document.getElementById('cif-memo').value = '';

  const isBoss = isBossMode();
  document.getElementById('cif-emp-wrap').classList.toggle('hidden', !isBoss);
  const empSel = document.getElementById('cif-emp');
  empSel.innerHTML = state.appData.employees.map(e => `<option value="${e.id}">${getEmpDisplayInfo(e, state.appData.employees).uniqueName} (${e.role})</option>`).join('');
  if (!isBoss) empSel.value = state.uiState.selectedWorkerId;
  else if (state.uiState.calFilterEmpId !== 'all') empSel.value = state.uiState.calFilterEmpId;
  onCifEmpChange();
}

export function onCifEmpChange() {
  const empId = isBossMode() ? Number(document.getElementById('cif-emp').value) : Number(state.uiState.selectedWorkerId);
  const emp = state.appData.employees.find(e => Number(e.id) === empId);
  if (!emp) return;
  document.getElementById('cif-scheduled-info').innerHTML = `<span>📌 기본 계약: <strong>${emp.scheduledStart}~${emp.scheduledEnd}</strong></span><span>시급 ${fmtWon(emp.hourlyWage)}</span>`;
  if (!document.getElementById('cif-edit-id').value) {
    document.getElementById('cif-start').value = emp.scheduledStart || '17:00';
    document.getElementById('cif-end').value = emp.scheduledEnd || '22:00';
  }
  onCifTimeChange();
}

export function onCifTimeChange() {
  const s = document.getElementById('cif-start').value;
  const e = document.getElementById('cif-end').value;
  if (document.getElementById('cif-auto-break').checked) {
    document.getElementById('cif-break').value = calcLegalBreakMin(calcStayHours(s, e));
  }
  updateCifPreview();
}

export function updateCifPreview() {
  const empId = isBossMode() ? Number(document.getElementById('cif-emp').value) : Number(state.uiState.selectedWorkerId);
  const emp = state.appData.employees.find(e => Number(e.id) === empId);
  if (!emp) return;
  const prevEl = document.getElementById('cif-preview');
  if (document.getElementById('cif-absent').checked) {
    prevEl.innerHTML = `<span class="text-rose-700 font-black">🚫 결근으로 기록됩니다.</span>`;
    return;
  }
  const s = document.getElementById('cif-start').value;
  const e = document.getElementById('cif-end').value;
  const brk = Number(document.getElementById('cif-break').value) || 0;
  const grace = getStoreGraceOptions();
  const cap = computeCappedSchedule(s, e, emp.scheduledStart, emp.scheduledEnd, grace);
  const effStart = isBossMode() ? s : cap.approvedStart;
  const effEnd = isBossMode() ? e : cap.approvedEnd;
  const net = Math.max(0, calcStayHours(effStart, effEnd) - brk / 60);
  const graceNote = !isBossMode() && cap.approvalStatus === 'normal' && (cap.rawEarlyMin > 0 || cap.rawLateMin > 0)
    ? ` <span class="text-emerald-700">(유예시간 내 계약시간 자동인정)</span>`
    : '';
  prevEl.innerHTML = `<div>적용: <strong>${effStart}~${effEnd}</strong> (휴게 ${brk}분 → 실근로 <strong class="text-brand-700">${net.toFixed(1)}h</strong>)${graceNote}</div>`;
}

export function handleCalendarInlineSubmit(e, renderAll) {
  e.preventDefault();
  const editId = document.getElementById('cif-edit-id').value;
  const isBoss = isBossMode();
  const empId = isBoss ? Number(document.getElementById('cif-emp').value) : Number(state.uiState.selectedWorkerId);
  const emp = state.appData.employees.find(x => Number(x.id) === empId);
  if (!emp) return;

  const s = document.getElementById('cif-start').value;
  const endTime = document.getElementById('cif-end').value;
  const brk = Number(document.getElementById('cif-break').value) || 0;
  const absent = document.getElementById('cif-absent').checked;
  const memo = document.getElementById('cif-memo').value.trim();
  const grace = getStoreGraceOptions();

  const rec = makeAtt(
    editId ? Number(editId) : Date.now(),
    emp.id,
    state.uiState.calSelectedDate,
    s,
    endTime,
    emp.scheduledStart,
    emp.scheduledEnd,
    'MANUAL',
    memo,
    absent,
    grace
  );
  if (!absent) {
    rec.breakMin = brk;
    if (isBoss) {
      rec.approvedStart = s;
      rec.approvedEnd = endTime;
      rec.approvalStatus = (rec.earlyMin > 0 || rec.lateMin > 0) ? 'approved_full' : 'normal';
    }
  }

  if (editId) {
    const idx = state.appData.attendances.findIndex(a => a.id === Number(editId));
    if (idx !== -1) state.appData.attendances[idx] = rec;
    showToast('근태 기록이 수정되었습니다.', 'success');
  } else {
    state.appData.attendances.push(rec);
    showToast(`${state.uiState.calSelectedDate} 근태가 저장되었습니다.`, 'success');
  }
  saveData(); resetCalendarInlineForm(); renderAll();
}

export function editCalendarRecord(attId) {
  const rec = state.appData.attendances.find(a => a.id === attId);
  if (!rec) return;
  document.getElementById('cif-edit-id').value = rec.id;
  document.getElementById('cal-form-title').innerHTML = `<i class="fa-solid fa-pen text-amber-600"></i> 근태 기록 수정 중`;
  document.getElementById('btn-cif-submit').textContent = '수정 내용 저장';
  document.getElementById('btn-cal-form-cancel-edit').classList.remove('hidden');
  if (isBossMode()) document.getElementById('cif-emp').value = rec.empId;
  document.getElementById('cif-start').value = rec.actualStart;
  document.getElementById('cif-end').value = rec.actualEnd;
  document.getElementById('cif-break').value = rec.breakMin;
  document.getElementById('cif-auto-break').checked = false;
  document.getElementById('cif-absent').checked = !!rec.absent;
  document.getElementById('cif-memo').value = rec.workerNote || '';
  onCifEmpChange();
}

export function deleteCalendarRecord(attId, renderAll) {
  state.appData.attendances = state.appData.attendances.filter(a => a.id !== attId);
  saveData(); resetCalendarInlineForm(); renderAll();
  showToast('근태 기록이 삭제되었습니다.');
}