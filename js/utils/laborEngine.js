import { timeToMin, minToTime, calcStayHours, calcLegalBreakMin, getWeekKey } from './helpers.js';

function resolveGraceMinutes(val, fallback = 15) {
  if (val === undefined || val === null || val === '') return fallback;
  const num = Number(val);
  return Number.isFinite(num) ? Math.max(0, num) : fallback;
}

/**
 * 실제 출퇴근 시간과 기본 계약시간, 매장별 허용 유예시간(출근 전/퇴근 후 N분)을 비교해
 * 인정 근무시간 및 승인 필요 여부를 산출
 */
export function computeCappedSchedule(actualStart, actualEnd, schedStart, schedEnd, graceOptions = {}) {
  let aS = timeToMin(actualStart);
  let aE = timeToMin(actualEnd);
  if (aE <= aS) aE += 1440;

  let sS = timeToMin(schedStart);
  let sE = timeToMin(schedEnd);
  if (sE <= sS) sE += 1440;

  // 자정 전후(예: 00:00 출근인데 23:50 체크) 날짜 경계 보정
  if (sS - aS < -720) {
    aS -= 1440;
    aE -= 1440;
  } else if (aS - sS < -720) {
    aS += 1440;
    aE += 1440;
  }

  const earlyGrace = resolveGraceMinutes(graceOptions?.earlyGraceMin, 15);
  const lateGrace = resolveGraceMinutes(graceOptions?.lateGraceMin, 15);

  const rawEarlyMin = Math.max(0, sS - aS);
  const rawLateMin = Math.max(0, aE - sE);

  // 허용 유예시간 이내의 출퇴근은 승인 요청 없이 계약시간 그대로 인정
  const earlyMin = rawEarlyMin > earlyGrace ? rawEarlyMin : 0;
  const lateMin = rawLateMin > lateGrace ? rawLateMin : 0;

  const appS = Math.max(aS, sS);
  const appE = Math.min(aE, sE);
  const validAppE = appE > appS ? appE : aE;
  const validAppS = appE > appS ? appS : aS;

  const approvedStart = minToTime(validAppS);
  const approvedEnd = minToTime(validAppE);
  const stayH = calcStayHours(approvedStart, approvedEnd);
  const autoBreakMin = calcLegalBreakMin(stayH);
  const approvalStatus = (earlyMin > 0 || lateMin > 0) ? 'pending' : 'normal';

  return {
    approvedStart,
    approvedEnd,
    earlyMin,
    lateMin,
    rawEarlyMin,
    rawLateMin,
    autoBreakMin,
    approvalStatus
  };
}

/**
 * 단일 근태 레코드 객체 생성
 */
export function makeAtt(
  id,
  empId,
  date,
  actualStart,
  actualEnd,
  schedStart,
  schedEnd,
  source = 'MANUAL',
  workerNote = '',
  absent = false,
  graceOptions = {}
) {
  if (absent) {
    return {
      id,
      empId,
      date,
      actualStart: actualStart || schedStart,
      actualEnd: actualEnd || schedEnd,
      scheduledStart: schedStart,
      scheduledEnd: schedEnd,
      approvedStart: schedStart,
      approvedEnd: schedEnd,
      breakMin: 0,
      earlyMin: 0,
      lateMin: 0,
      approvalStatus: 'normal',
      source,
      workerNote,
      absent: true
    };
  }
  const cap = computeCappedSchedule(actualStart, actualEnd, schedStart, schedEnd, graceOptions);
  return {
    id,
    empId,
    date,
    actualStart,
    actualEnd,
    scheduledStart: schedStart,
    scheduledEnd: schedEnd,
    approvedStart: cap.approvedStart,
    approvedEnd: cap.approvedEnd,
    breakMin: cap.autoBreakMin,
    earlyMin: cap.earlyMin,
    lateMin: cap.lateMin,
    approvalStatus: cap.approvalStatus,
    source,
    workerNote,
    absent: false
  };
}

/**
 * 승인된 근태 기록 1건의 체류시간·실근로시간·연장·야간시간 분석
 */
export function analyzeAttendance(rec) {
  if (rec.absent) return { stayHours: 0, netHours: 0, overtimeHours: 0, nightHours: 0 };
  // 출퇴근 누락 정정 요청(CORRECTION)은 사장님 승인 전·반려 시 급여에 반영하지 않음
  if (rec.source === 'CORRECTION' && (rec.approvalStatus === 'pending' || rec.approvalStatus === 'rejected')) {
    return { stayHours: 0, netHours: 0, overtimeHours: 0, nightHours: 0 };
  }
  const stayHours = calcStayHours(rec.approvedStart, rec.approvedEnd);
  const netHours = Math.max(0, stayHours - (rec.breakMin || 0) / 60);
  const overtimeHours = Math.max(0, netHours - 8);

  let s = timeToMin(rec.approvedStart);
  let e = timeToMin(rec.approvedEnd);
  if (e <= s) e += 1440;
  let nightMin = 0;
  for (let m = s; m < e; m++) {
    const mod = m % 1440;
    if (mod >= 1320 || mod < 360) nightMin++;
  }
  const nightHours = Math.max(0, (nightMin - (rec.breakMin || 0) * (nightMin / Math.max(1, e - s))) / 60);
  return { stayHours, netHours, overtimeHours, nightHours };
}

/**
 * 승인 상태 배지 HTML 반환
 */
export function getApprovalStatusBadge(rec) {
  if (rec.absent) return '';
  if (rec.approvalStatus === 'pending') return `<span class="px-2 py-0.5 rounded-md text-[10px] font-black bg-amber-200 text-amber-950 border border-amber-400">⏳ 승인대기</span>`;
  if (rec.approvalStatus === 'approved_full') return `<span class="px-2 py-0.5 rounded-md text-[10px] font-black bg-emerald-100 text-emerald-800 border border-emerald-300">✅ 전체인정</span>`;
  if (rec.approvalStatus === 'approved_partial') return `<span class="px-2 py-0.5 rounded-md text-[10px] font-black bg-indigo-100 text-indigo-800 border border-indigo-300">⚙️ 일부인정</span>`;
  if (rec.approvalStatus === 'rejected') return `<span class="px-2 py-0.5 rounded-md text-[10px] font-black bg-slate-200 text-slate-700 border border-slate-300">❌ ${rec.source === 'CORRECTION' ? '정정반려' : '초과미인정'}</span>`;
  return '';
}

/**
 * 근태 기록 출처 배지 HTML 반환
 */
export function getAttendanceSourceBadge(source) {
  if (source === 'GPS') return `<span class="px-1.5 py-0.5 rounded-md text-[10px] font-black bg-emerald-50 text-emerald-800 border border-emerald-200">📍GPS</span>`;
  if (source === 'CORRECTION') return `<span class="px-1.5 py-0.5 rounded-md text-[10px] font-black bg-amber-50 text-amber-900 border border-amber-300">✍️정정요청</span>`;
  if (source === 'FORCE_CLOSE') return `<span class="px-1.5 py-0.5 rounded-md text-[10px] font-black bg-rose-50 text-rose-800 border border-rose-200">🔴강제마감</span>`;
  return `<span class="px-1.5 py-0.5 rounded-md text-[10px] font-black bg-slate-100 text-slate-600 border border-slate-200">✍️수동입력</span>`;
}

/**
 * 직원별 월간 기본급·주휴수당·가산수당·4대보험/원천세·실수령액 산출
 */
export function calculateMonthlyPayroll(storeData, emp, year, month) {
  const prefix = `${year}-${String(month).padStart(2, '0')}-`;
  const recs = storeData.attendances.filter(a => a.empId === emp.id && a.date.startsWith(prefix));

  let totalNetHours = 0;
  let totalOvertimeHours = 0;
  let totalNightHours = 0;
  let workDays = 0;
  const weeks = {};

  recs.forEach(r => {
    const wk = getWeekKey(r.date);
    if (!weeks[wk]) weeks[wk] = { netHours: 0, hasAbsent: false };
    if (r.absent) {
      weeks[wk].hasAbsent = true;
      return;
    }
    const res = analyzeAttendance(r);
    totalNetHours += res.netHours;
    totalOvertimeHours += res.overtimeHours;
    totalNightHours += res.nightHours;
    workDays++;
    weeks[wk].netHours += res.netHours;
  });

  let totalHolidayHours = 0;
  let eligibleWeeksCount = 0;
  Object.values(weeks).forEach(w => {
    if (!w.hasAbsent && w.netHours >= 15) {
      eligibleWeeksCount++;
      totalHolidayHours += (Math.min(w.netHours, 40) / 40) * 8;
    }
  });

  const basePay = Math.round(totalNetHours * emp.hourlyWage);
  const holidayPay = Math.round(totalHolidayHours * emp.hourlyWage);
  const extraPay = storeData.workplaceSize === 'over5'
    ? Math.round((totalOvertimeHours + totalNightHours) * emp.hourlyWage * 0.5)
    : 0;
  const grossPay = basePay + holidayPay + extraPay;

  const deductions = { empPension: 0, empHealth: 0, empCare: 0, empEmploy: 0, incomeTax: 0, localTax: 0 };
  let bossBurden = 0;

  if (emp.taxType === '4ins') {
    deductions.empPension = Math.floor((grossPay * 0.045) / 10) * 10;
    deductions.empHealth = Math.floor((grossPay * 0.03545) / 10) * 10;
    deductions.empCare = Math.floor((deductions.empHealth * 0.1295) / 10) * 10;
    deductions.empEmploy = Math.floor((grossPay * 0.009) / 10) * 10;
    deductions.incomeTax = grossPay > 1060000 ? Math.floor(((grossPay - 1060000) * 0.03) / 10) * 10 : 0;
    deductions.localTax = Math.floor((deductions.incomeTax * 0.1) / 10) * 10;
    bossBurden = Math.round(grossPay * 0.106);
  } else if (emp.taxType === '3.3') {
    deductions.incomeTax = Math.floor((grossPay * 0.03) / 10) * 10;
    deductions.localTax = Math.floor((grossPay * 0.003) / 10) * 10;
  } else if (emp.taxType === 'daily') {
    recs.filter(r => !r.absent).forEach(r => {
      const res = analyzeAttendance(r);
      const dayGross = res.netHours * emp.hourlyWage;
      if (dayGross > 150000) {
        const taxBase = dayGross - 150000;
        const dTax = Math.floor((taxBase * 0.06 * 0.45) / 10) * 10;
        deductions.incomeTax += dTax;
        deductions.localTax += Math.floor((dTax * 0.1) / 10) * 10;
      }
    });
  }

  const totalDeduction = Object.values(deductions).reduce((a, b) => a + b, 0);
  const netPay = Math.max(0, grossPay - totalDeduction);

  return {
    totalNetHours,
    totalOvertimeHours,
    totalNightHours,
    workDays,
    weeks,
    totalHolidayHours,
    eligibleWeeksCount,
    basePay,
    holidayPay,
    extraPay,
    grossPay,
    deductions,
    totalDeduction,
    netPay,
    bossBurden
  };
}