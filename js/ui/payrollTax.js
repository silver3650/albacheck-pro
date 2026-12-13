import { state, saveData, showToast } from '../state/store.js';
import { fmtWon, getTaxLabel } from '../utils/helpers.js';
import { calculateMonthlyPayroll } from '../utils/laborEngine.js';

export function renderPayrollTab() {
  const tbody = document.getElementById('payroll-tbody');
  const tfoot = document.getElementById('payroll-tfoot');
  const mCards = document.getElementById('payroll-mobile-cards');
  tbody.innerHTML = '';
  if (mCards) mCards.innerHTML = '';
  let sHrs = 0, sBase = 0, sHol = 0, sExt = 0, sGross = 0, sNet = 0;

  state.appData.employees.forEach(emp => {
    const c = calculateMonthlyPayroll(state.appData, emp, 2026, 12);
    sHrs += c.totalNetHours; sBase += c.basePay; sHol += c.holidayPay; sExt += c.extraPay; sGross += c.grossPay; sNet += c.netPay;

    if (mCards) {
      mCards.innerHTML += `
        <div class="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
          <div class="flex items-center justify-between border-b border-slate-200 pb-2">
            <div><span class="font-black text-slate-900">${emp.name}</span> <span class="text-xs text-slate-500">시급 ${fmtWon(emp.hourlyWage)}</span></div>
            <button onclick="openPayslipModal(${emp.id})" class="px-3 py-1 rounded-xl bg-slate-900 text-white text-xs font-black">명세서</button>
          </div>
          <div class="flex justify-between text-xs font-bold text-slate-600">
            <span>실근로 ${c.totalNetHours.toFixed(1)}h · 주휴 ${fmtWon(c.holidayPay)}</span>
            <span class="text-sm font-black text-brand-800">${fmtWon(c.netPay)}</span>
          </div>
        </div>
      `;
    }

    tbody.innerHTML += `
      <tr class="hover:bg-slate-50">
        <td class="py-3.5 px-3"><div class="font-black text-slate-900">${emp.name}</div><div class="text-xs font-bold text-slate-500 tabular-nums">${fmtWon(emp.hourlyWage)}</div></td>
        <td class="py-3.5 px-3 text-right font-bold tabular-nums">${c.totalNetHours.toFixed(1)}h</td>
        <td class="py-3.5 px-3 text-right font-bold tabular-nums">${fmtWon(c.basePay)}</td>
        <td class="py-3.5 px-3 text-right"><div class="font-extrabold tabular-nums text-brand-700">${fmtWon(c.holidayPay)}</div><div class="text-[11px] font-semibold text-slate-500">${c.eligibleWeeksCount}주 충족</div></td>
        <td class="py-3.5 px-3 text-right font-bold tabular-nums text-indigo-700">${fmtWon(c.extraPay)}</td>
        <td class="py-3.5 px-3 text-right font-bold tabular-nums">${fmtWon(c.grossPay)}</td>
        <td class="py-3.5 px-3 text-right font-black tabular-nums text-brand-800 text-base">${fmtWon(c.netPay)}</td>
        <td class="py-3.5 px-3 text-center"><button onclick="openPayslipModal(${emp.id})" class="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-700 text-white text-xs font-extrabold">명세서</button></td>
      </tr>
    `;
  });

  tfoot.innerHTML = `
    <tr>
      <td class="py-3.5 px-3">합계 (${state.appData.employees.length}명)</td>
      <td class="py-3.5 px-3 text-right tabular-nums">${sHrs.toFixed(1)}h</td>
      <td class="py-3.5 px-3 text-right tabular-nums">${fmtWon(sBase)}</td>
      <td class="py-3.5 px-3 text-right tabular-nums text-brand-700">${fmtWon(sHol)}</td>
      <td class="py-3.5 px-3 text-right tabular-nums text-indigo-700">${fmtWon(sExt)}</td>
      <td class="py-3.5 px-3 text-right tabular-nums">${fmtWon(sGross)}</td>
      <td class="py-3.5 px-3 text-right tabular-nums text-brand-800 text-base">${fmtWon(sNet)}</td>
      <td></td>
    </tr>
  `;
}

export function renderTaxTab() {
  const tbody = document.getElementById('tax-tbody');
  const tfoot = document.getElementById('tax-tfoot');
  const mCards = document.getElementById('tax-mobile-cards');
  tbody.innerHTML = '';
  if (mCards) mCards.innerHTML = '';
  let sGross = 0, sDed = 0, sNet = 0, sBoss = 0;

  state.appData.employees.forEach(emp => {
    const c = calculateMonthlyPayroll(state.appData, emp, 2026, 12);
    sGross += c.grossPay; sDed += c.totalDeduction; sNet += c.netPay; sBoss += c.bossBurden;

    if (mCards) {
      mCards.innerHTML += `
        <div class="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
          <div class="flex items-center justify-between">
            <span class="font-black text-slate-900">${emp.name}</span>
            <select onchange="changeEmpTaxType(${emp.id}, this.value)" class="px-2.5 py-1 text-xs font-extrabold border border-slate-300 rounded-xl bg-white">
              <option value="4ins" ${emp.taxType === '4ins' ? 'selected' : ''}>4대보험</option>
              <option value="3.3" ${emp.taxType === '3.3' ? 'selected' : ''}>3.3% 사업소득</option>
              <option value="daily" ${emp.taxType === 'daily' ? 'selected' : ''}>일용근로소득</option>
              <option value="none" ${emp.taxType === 'none' ? 'selected' : ''}>미적용</option>
            </select>
          </div>
          <div class="flex justify-between text-xs font-bold text-slate-600">
            <span>공제 -${fmtWon(c.totalDeduction)} · 사업주 +${fmtWon(c.bossBurden)}</span>
            <span class="text-sm font-black text-brand-800">${fmtWon(c.netPay)}</span>
          </div>
        </div>
      `;
    }

    tbody.innerHTML += `
      <tr class="hover:bg-slate-50">
        <td class="py-3.5 px-4 font-black text-slate-900">${emp.name}</td>
        <td class="py-3.5 px-4">
          <select onchange="changeEmpTaxType(${emp.id}, this.value)" class="px-2.5 py-1.5 text-xs font-extrabold border-2 border-slate-300 rounded-xl bg-white">
            <option value="4ins" ${emp.taxType === '4ins' ? 'selected' : ''}>4대보험</option>
            <option value="3.3" ${emp.taxType === '3.3' ? 'selected' : ''}>3.3% 사업소득</option>
            <option value="daily" ${emp.taxType === 'daily' ? 'selected' : ''}>일용근로소득</option>
            <option value="none" ${emp.taxType === 'none' ? 'selected' : ''}>미적용</option>
          </select>
        </td>
        <td class="py-3.5 px-4 text-right font-bold tabular-nums">${fmtWon(c.grossPay)}</td>
        <td class="py-3.5 px-4 text-right font-bold tabular-nums text-rose-700">-${fmtWon(c.totalDeduction)}</td>
        <td class="py-3.5 px-4 text-right font-black tabular-nums text-brand-800 text-base">${fmtWon(c.netPay)}</td>
        <td class="py-3.5 px-4 text-right font-extrabold tabular-nums text-amber-800">+${fmtWon(c.bossBurden)}</td>
      </tr>
    `;
  });

  tfoot.innerHTML = `
    <tr>
      <td colspan="2" class="py-3.5 px-4">합계</td>
      <td class="py-3.5 px-4 text-right tabular-nums">${fmtWon(sGross)}</td>
      <td class="py-3.5 px-4 text-right tabular-nums text-rose-700">-${fmtWon(sDed)}</td>
      <td class="py-3.5 px-4 text-right tabular-nums text-brand-800 text-base">${fmtWon(sNet)}</td>
      <td class="py-3.5 px-4 text-right tabular-nums text-amber-800">+${fmtWon(sBoss)}</td>
    </tr>
  `;
}

export function changeEmpTaxType(empId, newType, renderAll) {
  const emp = state.appData.employees.find(e => e.id === empId);
  if (!emp) return;
  emp.taxType = newType;
  saveData(); renderAll();
  showToast(`${emp.name}님의 세무 유형이 [${getTaxLabel(newType)}]로 변경되었습니다.`, 'success');
}

export function openPayslipModal(empId) {
  const targetId = empId ?? state.uiState.selectedWorkerId;
  const emp = state.appData.employees.find(e => e.id === targetId);
  if (!emp) return;
  const c = calculateMonthlyPayroll(state.appData, emp, 2026, 12);
  document.getElementById('payslip-store-name').textContent = `사업장명: ${state.appData.storeGps.name}`;
  document.getElementById('modal-emp-info').innerHTML = `
    <div><span class="text-slate-500">성명:</span> <strong class="text-slate-900">${emp.name}</strong></div>
    <div><span class="text-slate-500">세무유형:</span> <strong class="text-slate-900">${getTaxLabel(emp.taxType)}</strong></div>
    <div><span class="text-slate-500">적용시급:</span> <strong class="text-slate-900 tabular-nums">${fmtWon(emp.hourlyWage)}</strong></div>
    <div><span class="text-slate-500">총 인정근로:</span> <strong class="text-slate-900 tabular-nums">${c.totalNetHours.toFixed(1)}시간 (${c.workDays}일)</strong></div>
  `;
  document.getElementById('modal-pay-details').innerHTML = `
    <div class="flex justify-between p-3"><span class="text-slate-600 font-semibold">기본급</span><span class="font-extrabold tabular-nums">${fmtWon(c.basePay)}</span></div>
    <div class="flex justify-between p-3"><span class="text-slate-600 font-semibold">주휴수당 (${c.eligibleWeeksCount}주 충족)</span><span class="font-extrabold tabular-nums text-brand-700">${fmtWon(c.holidayPay)}</span></div>
    <div class="flex justify-between p-3"><span class="text-slate-600 font-semibold">연장·야간 가산수당</span><span class="font-extrabold tabular-nums">${fmtWon(c.extraPay)}</span></div>
    <div class="flex justify-between p-3 bg-slate-100 font-black"><span>지급 합계 (세전)</span><span class="tabular-nums">${fmtWon(c.grossPay)}</span></div>
  `;
  document.getElementById('modal-deduct-details').innerHTML = `
    <div class="flex justify-between p-2.5"><span class="text-slate-600">국민연금 (4.5%)</span><span class="tabular-nums font-bold">${fmtWon(c.deductions.empPension)}</span></div>
    <div class="flex justify-between p-2.5"><span class="text-slate-600">건강·장기요양보험</span><span class="tabular-nums font-bold">${fmtWon(c.deductions.empHealth + c.deductions.empCare)}</span></div>
    <div class="flex justify-between p-2.5"><span class="text-slate-600">고용보험 (0.9%)</span><span class="tabular-nums font-bold">${fmtWon(c.deductions.empEmploy)}</span></div>
    <div class="flex justify-between p-2.5"><span class="text-slate-600">소득세 및 지방소득세</span><span class="tabular-nums font-bold">${fmtWon(c.deductions.incomeTax + c.deductions.localTax)}</span></div>
    <div class="flex justify-between p-3 bg-rose-50 font-black text-rose-700"><span>공제 합계</span><span class="tabular-nums">-${fmtWon(c.totalDeduction)}</span></div>
  `;
  document.getElementById('modal-net-total').textContent = fmtWon(c.netPay);
  document.getElementById('modal-formula-box').innerHTML = `
    <div class="font-black text-amber-900">📌 산출 근거 (근로기준법 제48조 필수 기재)</div>
    <div>• 기본급: 12월 인정 실근로 ${c.totalNetHours.toFixed(1)}시간 × 시급 ${fmtWon(emp.hourlyWage)}</div>
    <div>• 주휴수당: 주 15시간 이상 개근 주차(${c.eligibleWeeksCount}주) 합계 ${c.totalHolidayHours.toFixed(1)}시간 × 시급 ${fmtWon(emp.hourlyWage)}</div>
  `;
  document.getElementById('payslip-modal').classList.remove('hidden');
}

export function closePayslipModal() {
  document.getElementById('payslip-modal').classList.add('hidden');
}