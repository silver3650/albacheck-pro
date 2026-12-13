import { TODAY_STR } from '../config/constants.js';
import { state, saveData, showToast } from '../state/store.js';
import { timeToMin, minToTime, calcDistanceMeters } from '../utils/helpers.js';
import { makeAtt } from '../utils/laborEngine.js';

export function setGpsSimMode(mode) {
  state.uiState.gpsSimMode = mode;
  ['real', 'inside', 'outside'].forEach(m => {
    const btn = document.getElementById(`gps-sim-${m}`);
    if (!btn) return;
    btn.className = m === mode
      ? (m === 'outside' ? 'px-2 py-1 rounded-lg text-[11px] font-extrabold bg-rose-600 text-white shadow-sm' : 'px-2 py-1 rounded-lg text-[11px] font-extrabold bg-emerald-600 text-white shadow-sm')
      : 'px-2 py-1 rounded-lg text-[11px] font-extrabold text-slate-600';
  });
  if (mode === 'real' && 'geolocation' in navigator) {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        state.uiState.realGpsDistance = calcDistanceMeters(
          pos.coords.latitude, pos.coords.longitude,
          state.appData.storeGps.lat, state.appData.storeGps.lng
        );
        state.uiState.realGpsError = null;
        renderGpsWidget();
      },
      () => {
        state.uiState.realGpsError = '위치 권한 차단됨 (시뮬 모드 이용)';
        renderGpsWidget();
      }
    );
  }
  renderGpsWidget();
}

export function getEffectiveGpsDistance() {
  if (state.uiState.gpsSimMode === 'inside') return 18;
  if (state.uiState.gpsSimMode === 'outside') return 320;
  return state.uiState.realGpsDistance;
}

export function updateGpsWidgetVisibility() {
  const show = state.uiState.mode === 'worker' && (state.uiState.activeTab === 'dashboard' || state.uiState.activeTab === 'calendar');
  document.getElementById('worker-gps-widget').classList.toggle('hidden', !show);
  if (show) renderGpsWidget();
}

export function renderGpsWidget() {
  const emp = state.appData.employees.find(e => e.id === state.uiState.selectedWorkerId);
  if (!emp) return;
  document.getElementById('gps-store-title').textContent = state.appData.storeGps.name;
  document.getElementById('gps-scheduled-badge').textContent = `오늘 계약: ${emp.scheduledStart} ~ ${emp.scheduledEnd}`;

  const dist = getEffectiveGpsDistance();
  const radius = state.appData.storeGps.radius || 100;
  const isInside = dist !== null && dist <= radius;
  const statusBadge = document.getElementById('gps-status-badge');

  if (state.uiState.gpsSimMode === 'real' && state.uiState.realGpsError) {
    statusBadge.className = 'inline-flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-black bg-rose-100 text-rose-900 border border-rose-300';
    statusBadge.textContent = `⚠️ ${state.uiState.realGpsError}`;
  } else if (dist === null) {
    statusBadge.className = 'inline-flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-black bg-slate-100 text-slate-800 border border-slate-300';
    statusBadge.textContent = '📡 실제 GPS 위치 확인 중...';
  } else if (isInside) {
    statusBadge.className = 'inline-flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-black bg-emerald-100 text-emerald-900 border border-emerald-300';
    statusBadge.textContent = `📍 매장 반경 내 (${dist}m / 허용 ${radius}m) · 출퇴근 가능`;
  } else {
    statusBadge.className = 'inline-flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-black bg-rose-100 text-rose-900 border border-rose-300';
    statusBadge.textContent = `🚫 매장 반경 이탈 (${dist}m / 허용 ${radius}m) · 출퇴근 차단`;
  }

  const active = state.appData.activeShifts[emp.id];
  const btnIn = document.getElementById('btn-gps-clockin');
  const btnOut = document.getElementById('btn-gps-clockout');

  if (active) {
    document.getElementById('gps-shift-status-text').innerHTML = `<span class="text-emerald-400">🟢 실시간 근무 중</span>`;
    document.getElementById('gps-shift-start-label').textContent = `출근 시각: ${active.startTimeStr}`;
    btnIn.disabled = true; btnOut.disabled = !isInside;
  } else {
    document.getElementById('gps-shift-status-text').textContent = '현재 상태: 출근 전';
    document.getElementById('gps-shift-start-label').textContent = '출근 시각: -';
    document.getElementById('gps-live-timer').textContent = '00:00:00';
    btnIn.disabled = !isInside; btnOut.disabled = true;
  }
  updateLiveTimerTick();
}

export function handleGpsClockIn(renderAll) {
  const emp = state.appData.employees.find(e => e.id === state.uiState.selectedWorkerId);
  if (!emp) return;
  const now = new Date();
  const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  state.appData.activeShifts[emp.id] = { date: TODAY_STR, startTimestamp: Date.now(), startTimeStr: timeStr };
  saveData(); state.uiState.calSelectedDate = TODAY_STR; renderAll();
  showToast(`📍 ${emp.name}님 ${timeStr} GPS 출근완료!`, 'success');
}

export function handleGpsClockOut(renderAll) {
  const emp = state.appData.employees.find(e => e.id === state.uiState.selectedWorkerId);
  const active = emp ? state.appData.activeShifts[emp.id] : null;
  if (!emp || !active) return;
  const now = new Date();
  let endStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  if (endStr === active.startTimeStr) endStr = minToTime(timeToMin(active.startTimeStr) + 60);
  const newRec = makeAtt(Date.now(), emp.id, active.date, active.startTimeStr, endStr, emp.scheduledStart, emp.scheduledEnd, 'GPS', 'GPS 실시간 퇴근');
  state.appData.attendances.push(newRec);
  delete state.appData.activeShifts[emp.id];
  saveData(); state.uiState.calSelectedDate = active.date; renderAll();
  showToast('📍 퇴근 완료! 캘린더에 근태가 반영되었습니다.', 'success');
}

export function handleSimulateEarlyClockOut(renderAll) {
  const emp = state.appData.employees.find(e => e.id === state.uiState.selectedWorkerId);
  if (!emp) return;
  const schedS = emp.scheduledStart || '17:00', schedE = emp.scheduledEnd || '22:00';
  const earlyActualStart = minToTime(timeToMin(schedS) - 60);
  state.appData.attendances.push(makeAtt(Date.now(), emp.id, TODAY_STR, earlyActualStart, schedE, schedS, schedE, 'GPS', '오픈 준비 지원을 위해 1시간 일찍 출근했습니다.'));
  delete state.appData.activeShifts[emp.id];
  saveData(); state.uiState.calSelectedDate = TODAY_STR; renderAll();
  showToast(`⚡ 조기출근(${earlyActualStart}~${schedE}) 기록! 사장님 승인 전까지 계약시간만 적용됩니다.`, 'success');
}

export function handleSimulate4hClockOut(renderAll) {
  const emp = state.appData.employees.find(e => e.id === state.uiState.selectedWorkerId);
  if (!emp) return;
  const schedS = emp.scheduledStart || '17:00', schedE = emp.scheduledEnd || '22:00';
  const end4h = minToTime(timeToMin(schedS) + 240);
  state.appData.attendances.push(makeAtt(Date.now(), emp.id, TODAY_STR, schedS, end4h, schedS, schedE, 'GPS', '테스트용 4시간 근무 퇴근'));
  delete state.appData.activeShifts[emp.id];
  saveData(); state.uiState.calSelectedDate = TODAY_STR; renderAll();
  showToast(`📍 ${TODAY_STR} 4시간 근무 퇴근이 반영되었습니다.`, 'success');
}

export function updateLiveTimerTick() {
  const emp = state.appData?.employees?.find(e => e.id === state.uiState.selectedWorkerId);
  const active = emp ? state.appData.activeShifts?.[emp.id] : null;
  const timerEl = document.getElementById('gps-live-timer');
  if (!active || !timerEl) return;
  const elapsedSec = Math.max(0, Math.floor((Date.now() - active.startTimestamp) / 1000));
  timerEl.textContent = `${String(Math.floor(elapsedSec / 3600)).padStart(2, '0')}:${String(Math.floor((elapsedSec % 3600) / 60)).padStart(2, '0')}:${String(elapsedSec % 60).padStart(2, '0')}`;
}