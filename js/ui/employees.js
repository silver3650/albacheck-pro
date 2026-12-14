import { EMP_COLORS, LEGAL_MIN_WAGE_2026, TODAY_STR, BUSINESS_REQUIRED_DOCS, DOC_CATEGORY_LABELS } from '../config/constants.js';
import { state, saveData, showToast } from '../state/store.js';
import { getEmpColor, getEmpDisplayInfo, fmtWon, getTaxLabel } from '../utils/helpers.js';

export function renderEmployeesTab() {
  const isBoss = state.uiState.mode === 'boss';
  document.getElementById('emp-boss-view').classList.toggle('hidden', !isBoss);
  document.getElementById('emp-worker-view').classList.toggle('hidden', isBoss);

  const bizInfo = BUSINESS_REQUIRED_DOCS[state.appData.storeGps.bizType || 'food'] || BUSINESS_REQUIRED_DOCS.food;

  if (isBoss) {
    const subEl = document.getElementById('emp-tab-req-subtitle');
    if (subEl) {
      subEl.textContent = `[${bizInfo.label}] 필수 제출 서류: ${bizInfo.docs.map(d => d.name).join(', ')} (자동 이미지 압축 보관)`;
    }
    const grid = document.getElementById('emp-cards-grid');
    if (state.appData.employees.length === 0) {
      grid.innerHTML = `<div class="col-span-full py-10 text-center bg-white rounded-3xl border-2 border-dashed border-slate-300 text-sm font-bold text-slate-500">아직 등록된 직원이 없습니다. [카톡 초대링크] 또는 [+ 신규 직원 등록]을 이용해 주세요!</div>`;
      return;
    }
    grid.innerHTML = state.appData.employees.map(emp => {
      const col = getEmpColor(emp);
      const disp = getEmpDisplayInfo(emp, state.appData.employees);
      const contracts = emp.contracts || [];
      const docStatusBadges = bizInfo.docs.map(reqDoc => {
        const isAttached = contracts.some(c => (c.docType || 'contract') === reqDoc.key);
        return `<span class="px-2 py-0.5 rounded-md text-[10px] font-black ${isAttached ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-700'}">${isAttached ? '✓' : '!'} ${DOC_CATEGORY_LABELS[reqDoc.key] || reqDoc.name}</span>`;
      }).join('');
      const isBlocked = Boolean(emp.accessBlocked);

      return `
        <div class="bg-white rounded-3xl border-2 ${isBlocked ? 'border-slate-300 bg-slate-50/70' : 'border-slate-200'} p-5 shadow-sm flex flex-col justify-between gap-4">
          <div class="space-y-3">
            <div class="flex items-start justify-between gap-2">
              <div class="flex items-center gap-3">
                <div class="w-11 h-11 rounded-2xl ${col.bg} ${col.text} border ${col.border} font-black text-sm flex items-center justify-center shrink-0">${disp.avatarText}</div>
                <div>
                  <div class="flex items-center gap-1.5 flex-wrap">
                    <h3 class="text-lg font-black text-slate-900">${disp.uniqueName}</h3>
                    ${isBlocked ? `<span class="px-2 py-0.5 rounded-md bg-slate-600 text-white text-[10px] font-black">근무 종료(퇴사)</span>` : ''}
                  </div>
                  <p class="text-xs font-bold text-slate-500">${emp.role}</p>
                </div>
              </div>
              <span class="px-2.5 py-1 rounded-xl text-xs font-black bg-slate-100 text-slate-700">첨부 ${contracts.length}장</span>
            </div>

            <div class="flex flex-wrap gap-1">${docStatusBadges}</div>

            <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-700 space-y-1">
              <div class="flex justify-between"><span class="text-slate-500">계약 근무시간:</span><span class="font-black text-indigo-800">${emp.scheduledStart} ~ ${emp.scheduledEnd} (주 ${emp.weeklyContractHours || 0}h)</span></div>
              <div class="flex justify-between"><span class="text-slate-500">적용 시급:</span><span class="font-black text-slate-900 tabular-nums">${fmtWon(emp.hourlyWage)}</span></div>
              <div class="flex justify-between"><span class="text-slate-500">세무 유형:</span><span>${getTaxLabel(emp.taxType)}</span></div>
              <div class="flex justify-between"><span class="text-slate-500">급여계좌:</span><span>${emp.bank ? `${emp.bank} ${emp.account}` : '-'}</span></div>
            </div>

            ${contracts.length > 0 ? `
              <div class="grid grid-cols-3 gap-2">
                ${contracts.map((c, cIdx) => `
                  <div class="relative">
                    <img src="${c.dataUrl}" alt="${c.name}" onclick="openEmployeeContractViewer(${emp.id}, ${cIdx})" class="w-full h-20 object-cover rounded-xl border border-slate-300 cursor-pointer hover:opacity-80" />
                    <span class="absolute bottom-1 left-1 px-1.5 py-0.2 rounded bg-slate-900/80 text-white text-[9px] font-black">${DOC_CATEGORY_LABELS[c.docType || 'contract'] || '서류'}</span>
                  </div>
                `).join('')}
              </div>
            ` : ''}
          </div>
          <div class="space-y-2">
            <button onclick="openEmployeeModal(${emp.id})" class="w-full py-2.5 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-black">정보 수정 & 서류 압축첨부</button>
            <button onclick="toggleEmployeeAccessBlock(${emp.id})" class="w-full py-2 rounded-2xl text-xs font-black border transition-colors ${isBlocked ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-300' : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-300'}">
              ${isBlocked ? '🔄 재근무 전환 (접속 허용)' : '👋 퇴사 처리 (근무 종료)'}
            </button>
          </div>
        </div>
      `;
    }).join('');
  } else {
    const emp = state.appData.employees.find(e => e.id === state.uiState.selectedWorkerId);
    if (!emp) return;
    const contracts = emp.contracts || [];
    document.getElementById('emp-worker-detail-card').innerHTML = `
      <div class="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div>
          <span class="px-2.5 py-0.5 rounded-lg bg-emerald-100 text-emerald-900 text-xs font-black">🏪 ${state.appData.storeGps.name} 소속</span>
          <h2 class="text-2xl font-black text-slate-900 mt-1">${emp.name}님의 인사 · 근로계약 정보</h2>
        </div>
        <span class="px-3 py-1.5 rounded-xl bg-brand-50 text-brand-800 text-xs font-black">시급 ${fmtWon(emp.hourlyWage)}</span>
      </div>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs sm:text-sm font-bold text-slate-700">
        <div class="p-3.5 rounded-2xl bg-slate-50 border border-slate-200">담당 업무: <strong class="text-slate-900">${emp.role}</strong></div>
        <div class="p-3.5 rounded-2xl bg-slate-50 border border-slate-200">계약 근무시간: <strong class="text-indigo-800">${emp.scheduledStart} ~ ${emp.scheduledEnd} (주 ${emp.weeklyContractHours || 0}h)</strong></div>
        <div class="p-3.5 rounded-2xl bg-slate-50 border border-slate-200">입사일: <strong class="text-slate-900">${emp.hireDate || '-'}</strong></div>
        <div class="p-3.5 rounded-2xl bg-slate-50 border border-slate-200">급여 계좌: <strong class="text-slate-900">${emp.bank ? `${emp.bank} ${emp.account}` : '미등록'}</strong></div>
      </div>
      <div class="space-y-3">
        <div class="p-3.5 rounded-2xl bg-amber-50 border border-amber-300 text-xs font-bold text-amber-950">
          📌 <strong>[${bizInfo.label}] 필수 제출 서류 안내:</strong> ${bizInfo.docs.map(d => d.name).join(', ')}<br/>
          <span class="text-[11px] font-semibold text-amber-800">${bizInfo.notice}</span>
        </div>
        <h3 class="text-base font-black text-slate-900">📄 내 표준근로계약서 · 필수서류 사본 (${contracts.length}장)</h3>
        ${contracts.length === 0
          ? `<div class="py-8 text-center rounded-2xl bg-slate-50 border-2 border-dashed border-slate-300 text-xs font-bold text-slate-500">사장님이 아직 근로계약서·필수서류 사진을 업로드하지 않았습니다.</div>`
          : `<div class="grid grid-cols-2 sm:grid-cols-3 gap-4">${contracts.map((c, cIdx) => `<div onclick="openEmployeeContractViewer(${emp.id}, ${cIdx})" class="rounded-2xl overflow-hidden border-2 border-slate-200 hover:border-brand-500 cursor-pointer shadow-sm"><img src="${c.dataUrl}" alt="${c.name}" class="w-full h-56 object-cover" /><div class="p-2 text-center text-xs font-extrabold text-slate-700 bg-slate-50 truncate">[${DOC_CATEGORY_LABELS[c.docType || 'contract'] || '서류'}] ${c.name}</div></div>`).join('')}</div>`
        }
      </div>
    `;
  }
}

export function openEmployeeModal(empId) {
  const isEdit = empId !== null;
  const emp = isEdit ? state.appData.employees.find(e => e.id === empId) : null;
  const bizInfo = BUSINESS_REQUIRED_DOCS[state.appData.storeGps.bizType || 'food'] || BUSINESS_REQUIRED_DOCS.food;
  const guideEl = document.getElementById('em-req-docs-guide');
  if (guideEl) {
    guideEl.innerHTML = `<strong>[${bizInfo.label}]</strong> 필수 서류: ${bizInfo.docs.map(d => d.name).join(', ')} (고화질 자동 압축 저장)`;
  }
  document.getElementById('emp-modal-title').textContent = isEdit ? `${emp.name} 직원 정보 및 필수서류` : '신규 직원 등록';
  document.getElementById('em-id').value = isEdit ? emp.id : '';
  document.getElementById('em-name').value = isEdit ? emp.name : '';
  document.getElementById('em-role').value = isEdit ? emp.role : '';
  document.getElementById('em-phone').value = isEdit ? (emp.phone || '') : '';
  document.getElementById('em-hire').value = isEdit ? (emp.hireDate || TODAY_STR) : TODAY_STR;
  document.getElementById('em-sched-start').value = isEdit ? (emp.scheduledStart || '17:00') : '17:00';
  document.getElementById('em-sched-end').value = isEdit ? (emp.scheduledEnd || '22:00') : '22:00';
  document.getElementById('em-weekly-hours').value = isEdit ? (emp.weeklyContractHours ?? 14) : 14;
  document.getElementById('em-wage').value = isEdit ? emp.hourlyWage : LEGAL_MIN_WAGE_2026;
  document.getElementById('em-tax').value = isEdit ? emp.taxType : '4ins';
  document.getElementById('em-bank').value = isEdit ? (emp.bank || '') : '';
  document.getElementById('em-account').value = isEdit ? (emp.account || '') : '';
  document.getElementById('em-emergency').value = isEdit ? (emp.emergency || '') : '';
  document.getElementById('em-memo').value = isEdit ? (emp.memo || '') : '';
  checkModalMinWage(document.getElementById('em-wage').value);
  document.getElementById('btn-em-delete').classList.toggle('hidden', !isEdit);
  state.uiState.modalContractsTemp = isEdit && emp.contracts ? JSON.parse(JSON.stringify(emp.contracts)) : [];
  renderModalContractGallery();
  document.getElementById('emp-modal').classList.remove('hidden');
}

export function closeEmployeeModal() {
  document.getElementById('emp-modal').classList.add('hidden');
}

export function checkModalMinWage(val) {
  document.getElementById('em-wage-warn').classList.toggle('hidden', Number(val) >= LEGAL_MIN_WAGE_2026);
}

export function handleContractUpload(event) {
  const files = Array.from(event.target.files || []);
  const docType = document.getElementById('em-doc-category')?.value || 'contract';
  files.forEach(file => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const maxW = 960;
        let w = img.width, h = img.height;
        if (w > maxW) { h = Math.round((h * maxW) / w); w = maxW; }
        canvas.width = w; canvas.height = h;
        canvas.getContext('2d').drawImage(img, 0, 0, w, h);
        const compressedDataUrl = canvas.toDataURL('image/jpeg', 0.72);
        const approxKb = Math.round((compressedDataUrl.length * 3) / 4 / 1024);
        state.uiState.modalContractsTemp.push({
          id: 'c-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
          docType,
          name: file.name || `${DOC_CATEGORY_LABELS[docType]}.jpg`,
          dataUrl: compressedDataUrl
        });
        renderModalContractGallery();
        showToast(`[${DOC_CATEGORY_LABELS[docType]}] 이미지가 용량 최적화(${approxKb}KB)되어 첨부되었습니다.`, 'success');
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  });
  event.target.value = '';
}

export function renderModalContractGallery() {
  const g = document.getElementById('em-contract-gallery');
  if (state.uiState.modalContractsTemp.length === 0) {
    g.innerHTML = `<div class="col-span-full py-5 text-center text-xs font-bold text-brand-700 bg-white/70 rounded-xl border border-dashed border-brand-300">첨부된 사진이 없습니다. 서류 종류를 선택 후 촬영·첨부하세요.</div>`;
    return;
  }
  g.innerHTML = state.uiState.modalContractsTemp.map((c, idx) => `
    <div class="relative rounded-xl overflow-hidden border-2 border-brand-300 bg-white aspect-[3/4]">
      <img src="${c.dataUrl}" alt="${c.name}" onclick="openTempContractViewer(${idx})" class="w-full h-full object-cover cursor-pointer" />
      <span class="absolute bottom-1.5 left-1.5 px-2 py-0.5 rounded-md bg-slate-900/85 text-white text-[10px] font-black">${DOC_CATEGORY_LABELS[c.docType || 'contract'] || '서류'}</span>
      <button type="button" onclick="removeTempContract(${idx})" class="absolute top-1.5 right-1.5 w-7 h-7 rounded-full bg-rose-600 text-white text-xs font-black shadow-md">✕</button>
    </div>
  `).join('');
}

export function removeTempContract(idx) {
  state.uiState.modalContractsTemp.splice(idx, 1);
  renderModalContractGallery();
}

export function saveEmployeeForm(e, renderAll) {
  e.preventDefault();
  const idVal = document.getElementById('em-id').value;
  const payload = {
    name: document.getElementById('em-name').value.trim(),
    role: document.getElementById('em-role').value.trim(),
    phone: document.getElementById('em-phone').value.trim(),
    hireDate: document.getElementById('em-hire').value,
    scheduledStart: document.getElementById('em-sched-start').value,
    scheduledEnd: document.getElementById('em-sched-end').value,
    weeklyContractHours: Number(document.getElementById('em-weekly-hours').value) || 0,
    hourlyWage: Number(document.getElementById('em-wage').value) || LEGAL_MIN_WAGE_2026,
    taxType: document.getElementById('em-tax').value,
    bank: document.getElementById('em-bank').value.trim(),
    account: document.getElementById('em-account').value.trim(),
    emergency: document.getElementById('em-emergency').value.trim(),
    memo: document.getElementById('em-memo').value.trim(),
    contracts: state.uiState.modalContractsTemp
  };
  if (idVal) {
    const idx = state.appData.employees.findIndex(x => x.id === Number(idVal));
    if (idx !== -1) state.appData.employees[idx] = { ...state.appData.employees[idx], ...payload };
    showToast(`${payload.name}님 정보가 수정되었습니다.`, 'success');
  } else {
    state.appData.employees.push({ id: Date.now(), colorIdx: state.appData.employees.length % EMP_COLORS.length, paidDec: false, ...payload });
    showToast(`${payload.name}님이 신규 등록되었습니다.`, 'success');
  }
  saveData(); closeEmployeeModal(); renderAll();
}

export function deleteCurrentEmployee(renderAll) {
  const idVal = Number(document.getElementById('em-id').value);
  if (!idVal) return;
  state.appData.employees = state.appData.employees.filter(e => e.id !== idVal);
  state.appData.attendances = state.appData.attendances.filter(a => a.empId !== idVal);
  saveData(); closeEmployeeModal(); renderAll();
  showToast('직원 정보가 삭제되었습니다.');
}

export function toggleEmployeeAccessBlock(empId, renderAll) {
  const emp = state.appData?.employees?.find(e => Number(e.id) === Number(empId));
  if (!emp) return;
  emp.accessBlocked = !emp.accessBlocked;
  emp.blockedAt = emp.accessBlocked ? new Date().toISOString() : null;
  if (emp.accessBlocked && state.appData.activeShifts?.[emp.id]) {
    delete state.appData.activeShifts[emp.id];
  }
  saveData();
  if (typeof renderAll === 'function') renderAll();
  showToast(
    emp.accessBlocked
      ? `👋 ${emp.name}님이 [${state.appData.storeGps.name}] 퇴사(근무 종료) 처리되었습니다. (급여·근태 기록은 안전하게 보관됩니다)`
      : `🔄 ${emp.name}님이 재근무 상태로 전환되었습니다.`,
    emp.accessBlocked ? 'info' : 'success'
  );
}

export function openEmployeeContractViewer(empId, cIdx) {
  const emp = state.appData.employees.find(e => e.id === empId);
  const c = emp && emp.contracts ? emp.contracts[cIdx] : null;
  if (c) openImageViewer(c.dataUrl, c.name);
}

export function openTempContractViewer(idx) {
  const c = state.uiState.modalContractsTemp[idx];
  if (c) openImageViewer(c.dataUrl, c.name);
}

export function openImageViewer(dataUrl, title) {
  document.getElementById('viewer-img').src = dataUrl;
  document.getElementById('viewer-title').textContent = title || '근로계약서';
  const dl = document.getElementById('viewer-download');
  dl.href = dataUrl; dl.download = title || '근로계약서.jpg';
  document.getElementById('image-viewer-modal').classList.remove('hidden');
}

export function closeImageViewer() {
  document.getElementById('image-viewer-modal').classList.add('hidden');
}