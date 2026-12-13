import { LEGAL_MIN_WAGE_2026, GUIDE_WIKI_ITEMS } from '../config/constants.js';
import { state } from '../state/store.js';
import { fmtWon } from '../utils/helpers.js';

export function updateGuideSubTabUI() {
  const isSim = state.uiState.guideSubTab === 'sim';
  document.getElementById('guide-sub-sim').classList.toggle('hidden', !isSim);
  document.getElementById('guide-sub-wiki').classList.toggle('hidden', isSim);
  document.getElementById('btn-guide-sub-sim').className = isSim ? 'px-4 py-2 rounded-xl text-xs sm:text-sm font-black bg-white text-brand-800 shadow-sm' : 'px-4 py-2 rounded-xl text-xs sm:text-sm font-black text-slate-700';
  document.getElementById('btn-guide-sub-wiki').className = !isSim ? 'px-4 py-2 rounded-xl text-xs sm:text-sm font-black bg-white text-brand-800 shadow-sm' : 'px-4 py-2 rounded-xl text-xs sm:text-sm font-black text-slate-700';
}

export function syncSimHours(val) {
  const n = Math.max(20, Math.min(200, Number(val) || 60));
  document.getElementById('sim-total-hours-num').value = n;
  document.getElementById('sim-total-hours-range').value = n;
  renderHiringSimulator();
}

export function syncSimCoreHours(val) {
  const n = Math.max(20, Math.min(40, Number(val) || 30));
  document.getElementById('sim-core-hours-num').value = n;
  document.getElementById('sim-core-hours-range').value = n;
  renderHiringSimulator();
}

export function setSimModel(model) {
  state.uiState.simModel = model;
  ['A', 'B', 'C'].forEach(m => {
    const btn = document.getElementById(`sim-model-${m}`);
    if (btn) btn.className = m === model ? 'text-left p-4 rounded-2xl border-2 border-brand-600 bg-brand-50 space-y-1 shadow-sm' : 'text-left p-4 rounded-2xl border-2 border-slate-200 bg-white space-y-1';
  });
  document.getElementById('sim-core-hours-wrap').classList.toggle('hidden', model !== 'B');
  renderHiringSimulator();
}

export function renderHiringSimulator() {
  updateGuideSubTabUI();
  const totalH = Math.max(20, Math.min(200, Number(document.getElementById('sim-total-hours-num')?.value) || 60));
  const wage = Number(document.getElementById('sim-wage')?.value) || LEGAL_MIN_WAGE_2026;
  const includeSev = document.getElementById('sim-include-severance')?.checked;
  document.getElementById('sim-wage-warn')?.classList.toggle('hidden', wage >= LEGAL_MIN_WAGE_2026);

  const WEEKS_PER_MONTH = 4.345;
  const baseCount = Math.max(1, Math.ceil(totalH / 30));
  const baseMonthBase = Math.round(totalH * wage * WEEKS_PER_MONTH);
  const baseMonthHoliday = Math.round((totalH / 40) * 8 * wage * WEEKS_PER_MONTH);
  const baseGross = baseMonthBase + baseMonthHoliday;
  const baseIns = Math.round(baseGross * 0.106);
  const baseSev = includeSev ? Math.round(baseGross / 12) : 0;
  const baseTotalMonth = baseGross + baseIns + baseSev;

  let recLabel = '', coreCount = 0, coreHours = 0, ultraHours = 0, ultraCount = 0;
  if (state.uiState.simModel === 'A') { recLabel = '모델 A (완전 분할형)'; ultraHours = totalH; ultraCount = Math.ceil(ultraHours / 14); }
  else if (state.uiState.simModel === 'B') { recLabel = '모델 B (하이브리드형)'; coreCount = 1; coreHours = Math.min(totalH, Number(document.getElementById('sim-core-hours-num')?.value) || 30); ultraHours = Math.max(0, totalH - coreHours); ultraCount = ultraHours > 0 ? Math.ceil(ultraHours / 14) : 0; }
  else { recLabel = '모델 C (주말·피크 집중형)'; ultraHours = totalH; ultraCount = Math.ceil(ultraHours / 13.5); }

  const recMonthBase = Math.round(totalH * wage * WEEKS_PER_MONTH);
  const coreMonthBase = Math.round(coreHours * wage * WEEKS_PER_MONTH);
  const coreMonthHoliday = coreHours >= 15 ? Math.round((Math.min(coreHours, 40) / 40) * 8 * wage * WEEKS_PER_MONTH) : 0;
  const ultraMonthBase = Math.round(ultraHours * wage * WEEKS_PER_MONTH);
  const recIns = Math.round((coreMonthBase + coreMonthHoliday) * 0.106) + Math.round(ultraMonthBase * 0.021);
  const recSev = includeSev ? Math.round((coreMonthBase + coreMonthHoliday) / 12) : 0;
  const recTotalMonth = recMonthBase + coreMonthHoliday + recIns + recSev;

  const monthSave = Math.max(0, baseTotalMonth - recTotalMonth);
  const yearSave = monthSave * 12;
  const holidaySavePct = baseMonthHoliday > 0 ? Math.round(((baseMonthHoliday - coreMonthHoliday) / baseMonthHoliday) * 100) : 0;

  document.getElementById('sim-kpi-month-save').textContent = fmtWon(monthSave);
  document.getElementById('sim-kpi-year-save').textContent = fmtWon(yearSave);
  document.getElementById('sim-kpi-holiday-pct').textContent = `${holidaySavePct}% 절감`;
  document.getElementById('sim-th-base').textContent = `기존 통근무 (${baseCount}명)`;
  document.getElementById('sim-th-rec').textContent = `추천 배치 (${recLabel})`;

  const rows = [
    { label: '월 기본급 (×4.345주)', b: baseMonthBase, r: recMonthBase, s: baseMonthBase - recMonthBase },
    { label: '월 주휴수당 (제55조)', b: baseMonthHoliday, r: coreMonthHoliday, s: baseMonthHoliday - coreMonthHoliday },
    { label: '4대보험 사업주 부담금', b: baseIns, r: recIns, s: baseIns - recIns },
    { label: '퇴직금 월 적립 추정액', b: baseSev, r: recSev, s: baseSev - recSev },
    { label: '월 총 실질 인건비', b: baseTotalMonth, r: recTotalMonth, s: monthSave, bold: true },
    { label: '연간 총 실질 인건비', b: baseTotalMonth * 12, r: recTotalMonth * 12, s: yearSave, dark: true }
  ];

  document.getElementById('sim-compare-tbody').innerHTML = rows.map(row => `
    <tr class="${row.dark ? 'bg-slate-900 text-white font-black' : row.bold ? 'bg-brand-50/70 font-black text-slate-900' : 'hover:bg-slate-50'}">
      <td class="py-3 px-4 font-extrabold">${row.label}</td>
      <td class="py-3 px-4 text-right tabular-nums">${fmtWon(row.b)}</td>
      <td class="py-3 px-4 text-right tabular-nums ${row.dark ? 'text-amber-300' : 'text-brand-800 font-black'}">${fmtWon(row.r)}</td>
      <td class="py-3 px-4 text-right tabular-nums ${row.dark ? 'text-emerald-300' : 'text-emerald-700 font-black'}">${row.s > 0 ? '-' + fmtWon(row.s) : '0원'}</td>
    </tr>
  `).join('');

  const perUltra = ultraCount > 0 ? (ultraHours / ultraCount) : 0;
  const daysPerWeek = state.uiState.simModel === 'C' ? 2 : 3;
  const dailyNet = ultraCount > 0 ? (perUltra / daysPerWeek) : 0;
  const dailyBreakMin = dailyNet >= 4 ? 30 : 0;
  document.getElementById('sim-spec-box').innerHTML = `
    <div class="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 font-bold text-slate-800">
      • 추천 채용 인원: ${coreCount > 0 ? `핵심 숙련자 1명(주 ${coreHours}h) + ` : ''}초단시간 알바생 ${ultraCount}명(1인 주 ${perUltra.toFixed(1)}h, 주 ${daysPerWeek}일 × 실근로 ${dailyNet.toFixed(1)}h, 휴게 ${dailyBreakMin}분)<br/>
      • 위 스케줄로 구인 시 <strong>연간 약 ${fmtWon(yearSave)}</strong>의 고정 인건비를 합법적으로 절감할 수 있습니다.
    </div>
  `;
}

export function setGuideCategory(cat) {
  state.uiState.guideCategory = cat;
  renderGuideWiki();
}

export function onGuideSearchInput(val) {
  state.uiState.guideSearch = (val || '').trim().toLowerCase();
  renderGuideWiki();
}

export function toggleGuideItem(id) {
  const idx = state.uiState.guideOpenIds.indexOf(id);
  if (idx === -1) state.uiState.guideOpenIds.push(id);
  else state.uiState.guideOpenIds.splice(idx, 1);
  renderGuideWiki();
}

export function expandAllGuideItems(expand) {
  state.uiState.guideOpenIds = expand ? GUIDE_WIKI_ITEMS.map(x => x.id) : [];
  renderGuideWiki();
}

export function renderGuideWiki() {
  const cats = [
    { key: 'all', label: '전체' },
    { key: 'labor', label: '근로기준법 & 주휴수당' },
    { key: 'tax', label: '4대보험 & 세무 실무' },
    { key: 'severance', label: '퇴직금 & 연차' },
    { key: 'contract', label: '계약·과태료 예방' }
  ];
  const catEl = document.getElementById('guide-cat-filters');
  if (catEl) {
    catEl.innerHTML = cats.map(c => `<button onclick="setGuideCategory('${c.key}')" class="px-3 py-1.5 rounded-xl text-xs font-extrabold border-2 ${state.uiState.guideCategory === c.key ? 'bg-slate-900 text-white border-slate-900' : 'bg-slate-50 text-slate-700 border-slate-200'}">${c.label}</button>`).join('');
  }
  const listEl = document.getElementById('guide-wiki-list');
  if (!listEl) return;

  const filtered = GUIDE_WIKI_ITEMS.filter(item => {
    if (state.uiState.guideCategory !== 'all' && item.cat !== state.uiState.guideCategory) return false;
    if (state.uiState.guideSearch && !(item.title + ' ' + item.catLabel + ' ' + item.body).toLowerCase().includes(state.uiState.guideSearch)) return false;
    return true;
  });

  listEl.innerHTML = filtered.map(item => {
    const isOpen = state.uiState.guideOpenIds.includes(item.id);
    return `
      <div class="bg-white rounded-3xl border-2 ${isOpen ? 'border-brand-300 shadow-md' : 'border-slate-200 shadow-sm'} overflow-hidden">
        <button onclick="toggleGuideItem(${item.id})" class="w-full p-4 sm:p-5 text-left flex items-center justify-between gap-3 hover:bg-slate-50/80">
          <div class="space-y-1">
            <div class="flex items-center gap-1.5">
              <span class="px-2 py-0.5 rounded-lg text-[11px] font-black border ${item.badgeCls}">${item.badge}</span>
              <span class="text-[11px] font-extrabold text-slate-400">${item.catLabel}</span>
            </div>
            <div class="text-sm sm:text-base font-black text-slate-900">${item.title}</div>
          </div>
          <span class="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-xs font-black text-slate-600 shrink-0">${isOpen ? '▲' : '▼'}</span>
        </button>
        ${isOpen ? `<div class="px-4 sm:px-5 pb-5 pt-2 border-t border-slate-100 text-xs sm:text-sm font-medium text-slate-700 space-y-3"><div>${item.body}</div><button onclick="${item.ctaAction}" class="px-3.5 py-2 rounded-xl bg-brand-50 hover:bg-brand-100 text-brand-800 border border-brand-200 text-xs font-black">${item.ctaLabel}</button></div>` : ''}
      </div>
    `;
  }).join('');
}