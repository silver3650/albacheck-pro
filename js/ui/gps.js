import { state, saveData, showToast } from '../state/store.js';
import {
  timeToMin,
  minToTime,
  calcDistanceMeters,
  getTodayLocalStr,
  getCurrentTimeStr,
  getCurrentTimeWithSecStr,
  formatKoreanDateLabel,
  formatKoreanDateTimeLabel
} from '../utils/helpers.js';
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

  const now = new Date();
  const todayStr = getTodayLocalStr(now);
  const nowTimeSecStr = getCurrentTimeWithSecStr(now);
  const nowKoLabel = formatKoreanDateTimeLabel(todayStr, nowTimeSecStr);

  const active = state.appData.activeShifts[emp.id];
  const btnIn = document.getElementById('btn-gps-clockin');
  const btnOut = document.getElementById('btn-gps-clockout');

  if (active) {
    const startDate = active.date || todayStr;
    const startKoLabel = formatKoreanDateTimeLabel(startDate, active.startTimeSecStr || active.startTimeStr);
    document.getElementById('gps-shift-status-text').innerHTML = `<span class="text-emerald-400">🟢 실시간 근무 중</span> <span class="text-slate-300 text-[11px] tabular-nums">· 현재 ${nowKoLabel}</span>`;
    document.getElementById('gps-shift-start-label').textContent = `출근 일시: ${startKoLabel}`;
    btnIn.disabled = true; btnOut.disabled = !isInside;
  } else {
    document.getElementById('gps-shift-status-text').innerHTML = `현재 상태: 출근 전 <span class="text-amber-300 text-[11px] tabular-nums">· 현재 ${nowKoLabel}</span>`;
    document.getElementById('gps-shift-start-label').textContent = `오늘 날짜: ${formatKoreanDateLabel(todayStr)} (출근 전)`;
    document.getElementById('gps-live-timer').textContent = '00:00:00';
    btnIn.disabled = !isInside; btnOut.disabled = true;
  }
  updateLiveTimerTick();
}

export function handleGpsClockIn(renderAll) {
  const emp = state.appData.employees.find(e => e.id === state.uiState.selectedWorkerId);
  if (!emp) return;
  const now = new Date();
  const todayStr = getTodayLocalStr(now);
  const timeStr = getCurrentTimeStr(now);
  const timeSecStr = getCurrentTimeWithSecStr(now);
  const startKoLabel = formatKoreanDateTimeLabel(todayStr, timeSecStr);

  state.appData.activeShifts[emp.id] = {
    date: todayStr,
    startTimestamp: now.getTime(),
    startTimeStr: timeStr,
    startTimeSecStr: timeSecStr
  };
  state.uiState.calYear = now.getFullYear();
  state.uiState.calMonth = now.getMonth() + 1;
  state.uiState.calSelectedDate = todayStr;

  saveData();
  renderAll();
  showToast(`📍 ${emp.name}님 ${startKoLabel} 출근완료!`, 'success');
}

export function handleGpsClockOut(renderAll) {
  const emp = state.appData.employees.find(e => e.id === state.uiState.selectedWorkerId);
  const active = emp ? state.appData.activeShifts[emp.id] : null;
  if (!emp || !active) return;

  const now = new Date();
  const outDateStr = getTodayLocalStr(now);
  const inDateStr = active.date || outDateStr;
  let endStr = getCurrentTimeStr(now);
  const endSecStr = getCurrentTimeWithSecStr(now);
  if (endStr === active.startTimeStr && outDateStr === inDateStr) {
    endStr = minToTime(timeToMin(active.startTimeStr) + 1);
  }

  const startKoLabel = formatKoreanDateTimeLabel(inDateStr, active.startTimeSecStr || active.startTimeStr);
  const endKoLabel = formatKoreanDateTimeLabel(outDateStr, endSecStr);
  const noteText = inDateStr === outDateStr
    ? `GPS 실시간 출퇴근 (${startKoLabel} ~ ${endKoLabel})`
    : `GPS 야간 출퇴근 (${startKoLabel} ~ ${endKoLabel})`;

  const newRec = makeAtt(
    Date.now(),
    emp.id,
    inDateStr,
    active.startTimeStr,
    endStr,
    emp.scheduledStart,
    emp.scheduledEnd,
    'GPS',
    noteText
  );
  state.appData.attendances.push(newRec);
  delete state.appData.activeShifts[emp.id];

  state.uiState.calYear = now.getFullYear();
  state.uiState.calMonth = now.getMonth() + 1;
  state.uiState.calSelectedDate = inDateStr;

  saveData();
  renderAll();
  showToast(`📍 퇴근 확인 완료! (${startKoLabel} ~ ${endKoLabel})`, 'success');
}

export function handleSimulateEarlyClockOut(renderAll) {
  const emp = state.appData.employees.find(e => e.id === state.uiState.selectedWorkerId);
  if (!emp) return;
  const now = new Date();
  const todayStr = getTodayLocalStr(now);
  const schedS = emp.scheduledStart || '17:00', schedE = emp.scheduledEnd || '22:00';
  const earlyActualStart = minToTime(timeToMin(schedS) - 60);
  state.appData.attendances.push(makeAtt(Date.now(), emp.id, todayStr, earlyActualStart, schedE, schedS, schedE, 'GPS', '오픈 준비 지원을 위해 1시간 일찍 출근했습니다.'));
  delete state.appData.activeShifts[emp.id];
  state.uiState.calYear = now.getFullYear();
  state.uiState.calMonth = now.getMonth() + 1;
  state.uiState.calSelectedDate = todayStr;
  saveData();
  renderAll();
  showToast(`⚡ 조기출근(${formatKoreanDateTimeLabel(todayStr, earlyActualStart)}~${schedE}) 기록! 사장님 승인 전까지 계약시간만 적용됩니다.`, 'success');
}

export function handleSimulate4hClockOut(renderAll) {
  const emp = state.appData.employees.find(e => e.id === state.uiState.selectedWorkerId);
  if (!emp) return;
  const now = new Date();
  const todayStr = getTodayLocalStr(now);
  const schedS = emp.scheduledStart || '17:00', schedE = emp.scheduledEnd || '22:00';
  const end4h = minToTime(timeToMin(schedS) + 240);
  state.appData.attendances.push(makeAtt(Date.now(), emp.id, todayStr, schedS, end4h, schedS, schedE, 'GPS', '테스트용 4시간 근무 퇴근'));
  delete state.appData.activeShifts[emp.id];
  state.uiState.calYear = now.getFullYear();
  state.uiState.calMonth = now.getMonth() + 1;
  state.uiState.calSelectedDate = todayStr;
  saveData();
  renderAll();
  showToast(`📍 ${formatKoreanDateTimeLabel(todayStr, schedS)} ~ ${end4h} (4시간 근무) 퇴근이 반영되었습니다.`, 'success');
}

export function updateLiveTimerTick() {
  const now = new Date();
  const todayStr = getTodayLocalStr(now);
  const nowKoLabel = formatKoreanDateTimeLabel(todayStr, getCurrentTimeWithSecStr(now));

  const emp = state.appData?.employees?.find(e => e.id === state.uiState.selectedWorkerId);
  const active = emp ? state.appData.activeShifts?.[emp.id] : null;
  const statusEl = document.getElementById('gps-shift-status-text');
  const timerEl = document.getElementById('gps-live-timer');

  if (!active) {
    if (statusEl) {
      statusEl.innerHTML = `현재 상태: 출근 전 <span class="text-amber-300 text-[11px] tabular-nums">· 현재 ${nowKoLabel}</span>`;
    }
    return;
  }

  if (statusEl) {
    statusEl.innerHTML = `<span class="text-emerald-400">🟢 실시간 근무 중</span> <span class="text-slate-300 text-[11px] tabular-nums">· 현재 ${nowKoLabel}</span>`;
  }
  if (!timerEl) return;
  const elapsedSec = Math.max(0, Math.floor((Date.now() - active.startTimestamp) / 1000));
  timerEl.textContent = `${String(Math.floor(elapsedSec / 3600)).padStart(2, '0')}:${String(Math.floor((elapsedSec % 3600) / 60)).padStart(2, '0')}:${String(elapsedSec % 60).padStart(2, '0')}`;
}