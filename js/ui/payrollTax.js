import { state, saveData, showToast } from '../state/store.js';
import { fmtWon, getTaxLabel } from '../utils/helpers.js';
import { calculateMonthlyPayroll } from '../utils/laborEngine.js';
import { getStoreSubscription } from './admin.js';
import { getBossOwnedStores } from './modals.js';
import { openImageViewer } from './employees.js';

// =========================================================================
// 세무사 리포트 귀속 연월 상태 및 유틸리티
// =========================================================================

const taxReportState = {
  year: 2026,
  month: 12
};

function getTargetYmKey() {
  return `${taxReportState.year}-${String(taxReportState.month).padStart(2, '0')}`;
}

function parseWonDigits(raw) {
  const digits = String(raw ?? '').replace(/[^\d]/g, '');
  return digits ? Number(digits) : 0;
}

function formatCommaNumber(num) {
  return Math.round(Number(num) || 0).toLocaleString('ko-KR');
}

function escapeAttr(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function formatTaxAmountInput(inputEl) {
  if (!inputEl) return;
  const num = parseWonDigits(inputEl.value);
  inputEl.value = num > 0 ? formatCommaNumber(num) : '';
  updateTaxSalesLiveSummary();
}

/**
 * 매장별 세무·매출 설정 객체 정규화
 */
function ensureStoreTaxData(store) {
  if (!store) return null;
  if (!store.taxData || typeof store.taxData !== 'object') {
    store.taxData = {
      accountantName: '',
      accountantContact: '',
      includeNonTaxMeal: true,
      monthlySales: {},
      reportLogs: []
    };
  }
  if (!store.taxData.monthlySales || typeof store.taxData.monthlySales !== 'object') {
    store.taxData.monthlySales = {};
  }
  if (!Array.isArray(store.taxData.reportLogs)) {
    store.taxData.reportLogs = [];
  }
  if (typeof store.taxData.includeNonTaxMeal !== 'boolean') {
    store.taxData.includeNonTaxMeal = true;
  }
  return store.taxData;
}

function getMonthSalesRecord(store, ymKey) {
  const td = ensureStoreTaxData(store);
  const raw = td?.monthlySales?.[ymKey] || {};
  return {
    card: Number(raw.card) || 0,
    cash: Number(raw.cash) || 0,
    delivery: Number(raw.delivery) || 0,
    etc: Number(raw.etc) || 0,
    memo: raw.memo || '',
    receipts: Array.isArray(raw.receipts) ? raw.receipts : []
  };
}

function calcStoreMonthlySummary(store, year, month) {
  const ymKey = `${year}-${String(month).padStart(2, '0')}`;
  const td = ensureStoreTaxData(store);
  const sales = getMonthSalesRecord(store, ymKey);
  const totalSales = sales.card + sales.cash + sales.delivery + sales.etc;

  let grossPay = 0;
  let totalDeduction = 0;
  let netPay = 0;
  let bossBurden = 0;
  let holidayPay = 0;
  let totalHours = 0;
  let newHireCount = 0;
  let resignedCount = 0;
  const typeCounts = { '4ins': 0, '3.3': 0, daily: 0, none: 0 };

  const employeeRows = (store.employees || []).map(emp => {
    const c = calculateMonthlyPayroll(store, emp, year, month);
    const nonTaxMeal = (td.includeNonTaxMeal && emp.taxType === '4ins' && c.grossPay > 0)
      ? Math.min(200000, c.grossPay)
      : 0;
    const taxablePay = Math.max(0, c.grossPay - nonTaxMeal);

    grossPay += c.grossPay;
    totalDeduction += c.totalDeduction;
    netPay += c.netPay;
    bossBurden += c.bossBurden;
    holidayPay += c.holidayPay;
    totalHours += c.totalNetHours;
    if (typeCounts[emp.taxType] !== undefined) typeCounts[emp.taxType] += 1;
    if (String(emp.hireDate || '').startsWith(ymKey)) newHireCount += 1;
    if (emp.accessBlocked) resignedCount += 1;

    return { emp, calc: c, nonTaxMeal, taxablePay };
  });

  const totalLaborCost = grossPay + bossBurden;
  const laborRatio = totalSales > 0 ? (totalLaborCost / totalSales) * 100 : 0;

  return {
    store,
    ymKey,
    sales,
    totalSales,
    grossPay,
    totalDeduction,
    netPay,
    bossBurden,
    holidayPay,
    totalHours,
    totalLaborCost,
    laborRatio,
    newHireCount,
    resignedCount,
    typeCounts,
    employeeRows
  };
}

function getExportTargetStores(scope = 'current') {
  if (scope !== 'all') {
    return state.appData ? [state.appData] : [];
  }
  if (state.uiState.isAdminInspect) {
    return state.rootData?.stores || [];
  }
  const owned = getBossOwnedStores();
  if (owned.length > 0) return owned;
  return state.appData ? [state.appData] : [];
}

export function renderPayrollTab() {
  if (!state.appData) return;
  const tbody = document.getElementById('payroll-tbody');
  const tfoot = document.getElementById('payroll-tfoot');
  const mCards = document.getElementById('payroll-mobile-cards');
  if (!tbody || !tfoot) return;

  tbody.innerHTML = '';
  if (mCards) mCards.innerHTML = '';
  let sHrs = 0, sBase = 0, sHol = 0, sExt = 0, sGross = 0, sNet = 0;

  state.appData.employees.forEach(emp => {
    const c = calculateMonthlyPayroll(state.appData, emp, 2026, 12);
    sHrs += c.totalNetHours;
    sBase += c.basePay;
    sHol += c.holidayPay;
    sExt += c.extraPay;
    sGross += c.grossPay;
    sNet += c.netPay;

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

export function changeTaxReportMonth(ymVal, renderAll) {
  if (!ymVal || !ymVal.includes('-')) return;
  const [y, m] = ymVal.split('-').map(Number);
  if (!y || !m) return;
  taxReportState.year = y;
  taxReportState.month = m;
  if (typeof renderAll === 'function') renderAll();
  else renderTaxTab();
}

function updateTaxSalesLiveSummary() {
  if (!state.appData) return;
  const card = parseWonDigits(document.getElementById('tax-sale-card')?.value);
  const cash = parseWonDigits(document.getElementById('tax-sale-cash')?.value);
  const delivery = parseWonDigits(document.getElementById('tax-sale-delivery')?.value);
  const etc = parseWonDigits(document.getElementById('tax-sale-etc')?.value);
  const totalSales = card + cash + delivery + etc;

  const summary = calcStoreMonthlySummary(state.appData, taxReportState.year, taxReportState.month);
  const totalSalesEl = document.getElementById('tax-kpi-total-sales');
  const ratioEl = document.getElementById('tax-kpi-labor-ratio');
  const ratioBadgeEl = document.getElementById('tax-kpi-labor-badge');

  if (totalSalesEl) totalSalesEl.textContent = fmtWon(totalSales);
  const ratio = totalSales > 0 ? (summary.totalLaborCost / totalSales) * 100 : 0;
  if (ratioEl) ratioEl.textContent = totalSales > 0 ? `${ratio.toFixed(1)}%` : '-';
  if (ratioBadgeEl) {
    if (totalSales <= 0) {
      ratioBadgeEl.className = 'text-[11px] font-bold text-slate-400 mt-0.5';
      ratioBadgeEl.textContent = '매출을 입력하면 인건비율이 계산됩니다';
    } else if (ratio <= 25) {
      ratioBadgeEl.className = 'text-[11px] font-black text-emerald-700 mt-0.5';
      ratioBadgeEl.textContent = '✅ 안정 구간 (25% 이하)';
    } else if (ratio <= 35) {
      ratioBadgeEl.className = 'text-[11px] font-black text-amber-700 mt-0.5';
      ratioBadgeEl.textContent = '⚠️ 관리 권장 (25% ~ 35%)';
    } else {
      ratioBadgeEl.className = 'text-[11px] font-black text-rose-700 mt-0.5';
      ratioBadgeEl.textContent = '🚨 인건비 비중 높음 (35% 초과)';
    }
  }
}

export function saveTaxMonthlySales(e, renderAll) {
  if (e && typeof e.preventDefault === 'function') e.preventDefault();
  if (!state.appData) return;

  const td = ensureStoreTaxData(state.appData);
  const ymKey = getTargetYmKey();
  const prevRec = getMonthSalesRecord(state.appData, ymKey);

  td.accountantName = (document.getElementById('tax-acc-name')?.value || '').trim();
  td.accountantContact = (document.getElementById('tax-acc-contact')?.value || '').trim();
  td.includeNonTaxMeal = Boolean(document.getElementById('tax-nontax-meal')?.checked);
  td.monthlySales[ymKey] = {
    card: parseWonDigits(document.getElementById('tax-sale-card')?.value),
    cash: parseWonDigits(document.getElementById('tax-sale-cash')?.value),
    delivery: parseWonDigits(document.getElementById('tax-sale-delivery')?.value),
    etc: parseWonDigits(document.getElementById('tax-sale-etc')?.value),
    memo: (document.getElementById('tax-sale-memo')?.value || '').trim(),
    receipts: prevRec.receipts
  };

  saveData();
  if (typeof renderAll === 'function') renderAll();
  else renderTaxTab();
  showToast(`💾 ${taxReportState.year}년 ${taxReportState.month}월 매출 및 세무사 전달 정보가 저장되었습니다.`, 'success');
}

export function handleTaxReceiptUpload(event, renderAll) {
  if (!state.appData) return;
  const files = Array.from(event?.target?.files || []);
  if (files.length === 0) return;

  const td = ensureStoreTaxData(state.appData);
  const ymKey = getTargetYmKey();
  const curRec = getMonthSalesRecord(state.appData, ymKey);

  files.forEach(file => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const maxW = 960;
        let w = img.width;
        let h = img.height;
        if (w > maxW) {
          h = Math.round((h * maxW) / w);
          w = maxW;
        }
        canvas.width = w;
        canvas.height = h;
        canvas.getContext('2d').drawImage(img, 0, 0, w, h);
        const compressedUrl = canvas.toDataURL('image/jpeg', 0.72);
        curRec.receipts.push({
          id: `rcpt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: file.name || `매출마감증빙_${ymKey}.jpg`,
          dataUrl: compressedUrl
        });
        td.monthlySales[ymKey] = curRec;
        saveData();
        if (typeof renderAll === 'function') renderAll();
        else renderTaxTab();
        showToast('📷 매출 정산 증빙 이미지가 압축 첨부되었습니다.', 'success');
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  });
  event.target.value = '';
}

export function removeTaxReceipt(idx, renderAll) {
  if (!state.appData) return;
  const td = ensureStoreTaxData(state.appData);
  const ymKey = getTargetYmKey();
  const curRec = getMonthSalesRecord(state.appData, ymKey);
  curRec.receipts.splice(idx, 1);
  td.monthlySales[ymKey] = curRec;
  saveData();
  if (typeof renderAll === 'function') renderAll();
  else renderTaxTab();
  showToast('첨부된 매출 증빙 이미지를 삭제했습니다.', 'info');
}

export function openTaxReceiptViewer(idx) {
  if (!state.appData) return;
  const curRec = getMonthSalesRecord(state.appData, getTargetYmKey());
  const item = curRec.receipts[idx];
  if (item) openImageViewer(item.dataUrl, item.name);
}

// =========================================================================
// 엑셀(.xlsx) 표 테두리 · 부드러운 배경색 · 가독성 스타일 유틸리티
// =========================================================================

const EXCEL_BORDERS = {
  grid: {
    top: { style: 'thin', color: { rgb: 'CBD5E1' } },
    bottom: { style: 'thin', color: { rgb: 'CBD5E1' } },
    left: { style: 'thin', color: { rgb: 'CBD5E1' } },
    right: { style: 'thin', color: { rgb: 'CBD5E1' } }
  },
  header: {
    top: { style: 'medium', color: { rgb: '6366F1' } },
    bottom: { style: 'medium', color: { rgb: '6366F1' } },
    left: { style: 'thin', color: { rgb: 'A5B4FC' } },
    right: { style: 'thin', color: { rgb: 'A5B4FC' } }
  },
  total: {
    top: { style: 'thin', color: { rgb: '64748B' } },
    bottom: { style: 'double', color: { rgb: '334155' } },
    left: { style: 'thin', color: { rgb: 'CBD5E1' } },
    right: { style: 'thin', color: { rgb: 'CBD5E1' } }
  },
  noteBox: {
    top: { style: 'thin', color: { rgb: 'CBD5E1' } },
    bottom: { style: 'thin', color: { rgb: 'CBD5E1' } },
    left: { style: 'thin', color: { rgb: 'CBD5E1' } },
    right: { style: 'thin', color: { rgb: 'CBD5E1' } }
  }
};

/**
 * 시트 상단 메인 타이틀 배너 스타일 적용
 */
function styleSheetTitleBanner(ws, rowIdx, colCount, bgRgb = 'EEF2FF', textRgb = '1E1B4B') {
  const XLSX = window.XLSX;
  if (!ws || !XLSX) return;
  ws['!merges'] = ws['!merges'] || [];
  ws['!merges'].push({ s: { r: rowIdx, c: 0 }, e: { r: rowIdx, c: colCount - 1 } });

  for (let c = 0; c < colCount; c++) {
    const addr = XLSX.utils.encode_cell({ r: rowIdx, c });
    if (!ws[addr]) ws[addr] = { t: 's', v: '' };
    ws[addr].s = {
      font: { name: '맑은 고딕', sz: 13, bold: true, color: { rgb: textRgb } },
      fill: { patternType: 'solid', fgColor: { rgb: bgRgb } },
      alignment: { horizontal: 'left', vertical: 'center', indent: 1 },
      border: {
        top: { style: 'medium', color: { rgb: '4F46E5' } },
        bottom: { style: 'medium', color: { rgb: '4F46E5' } },
        left: c === 0 ? { style: 'medium', color: { rgb: '4F46E5' } } : undefined,
        right: c === colCount - 1 ? { style: 'medium', color: { rgb: '4F46E5' } } : undefined
      }
    };
  }
}

/**
 * 섹션 소제목 스타일 적용
 */
function styleSectionTitle(ws, rowIdx, colCount, textRgb = '1E293B') {
  const XLSX = window.XLSX;
  if (!ws || !XLSX) return;
  ws['!merges'] = ws['!merges'] || [];
  ws['!merges'].push({ s: { r: rowIdx, c: 0 }, e: { r: rowIdx, c: colCount - 1 } });

  for (let c = 0; c < colCount; c++) {
    const addr = XLSX.utils.encode_cell({ r: rowIdx, c });
    if (!ws[addr]) ws[addr] = { t: 's', v: '' };
    ws[addr].s = {
      font: { name: '맑은 고딕', sz: 10.5, bold: true, color: { rgb: textRgb } },
      alignment: { horizontal: 'left', vertical: 'center' }
    };
  }
}

/**
 * 표 블록 전체(헤더 · 데이터 · 합계 행)에 테두리, 부드러운 배경색, 정렬, 세자리 콤마 서식 일괄 적용
 */
function styleExcelTableBlock(ws, {
  headerRow,
  dataStartRow,
  dataEndRow,
  totalRow = null,
  colCount,
  headerBg = 'E0E7FF',
  headerText = '1E1B4B',
  totalBg = 'FEF3C7',
  centerCols = [],
  rightCols = [],
  numFormatFn = null
}) {
  const XLSX = window.XLSX;
  if (!ws || !XLSX) return;

  const centerSet = new Set(centerCols);
  const rightSet = new Set(rightCols);

  // 1. 필드명 헤더 행 (부드러운 배경색 + 2줄 줄바꿈 + 테두리)
  for (let c = 0; c < colCount; c++) {
    const addr = XLSX.utils.encode_cell({ r: headerRow, c });
    if (!ws[addr]) ws[addr] = { t: 's', v: '' };
    ws[addr].s = {
      font: { name: '맑은 고딕', sz: 9.5, bold: true, color: { rgb: headerText } },
      fill: { patternType: 'solid', fgColor: { rgb: headerBg } },
      border: EXCEL_BORDERS.header,
      alignment: { horizontal: 'center', vertical: 'center', wrapText: true }
    };
  }

  // 2. 데이터 행 (전체 격자 테두리 + 은은한 짝수행 줄무늬 배경 + 세자리 콤마)
  for (let r = dataStartRow; r <= dataEndRow; r++) {
    const isEven = (r - dataStartRow) % 2 === 1;
    const rowBg = isEven ? 'F8FAFC' : 'FFFFFF';
    for (let c = 0; c < colCount; c++) {
      const addr = XLSX.utils.encode_cell({ r, c });
      if (!ws[addr]) ws[addr] = { t: 's', v: '' };
      const cell = ws[addr];
      const isNum = cell.t === 'n';
      if (isNum) {
        cell.z = typeof numFormatFn === 'function' ? numFormatFn(r, c) : '#,##0';
      }
      const horiz = (isNum || rightSet.has(c)) ? 'right' : centerSet.has(c) ? 'center' : 'left';
      cell.s = {
        font: {
          name: '맑은 고딕',
          sz: 9.5,
          bold: c === 0,
          color: { rgb: '0F172A' }
        },
        fill: { patternType: 'solid', fgColor: { rgb: rowBg } },
        border: EXCEL_BORDERS.grid,
        alignment: { horizontal: horiz, vertical: 'center', wrapText: true }
      };
    }
  }

  // 3. 합계 행 (부드러운 앰버 배경색 + 상하단 강조 테두리)
  if (typeof totalRow === 'number') {
    for (let c = 0; c < colCount; c++) {
      const addr = XLSX.utils.encode_cell({ r: totalRow, c });
      if (!ws[addr]) ws[addr] = { t: 's', v: '' };
      const cell = ws[addr];
      const isNum = cell.t === 'n';
      if (isNum) {
        cell.z = typeof numFormatFn === 'function' ? numFormatFn(totalRow, c) : '#,##0';
      }
      const horiz = (isNum || rightSet.has(c)) ? 'right' : centerSet.has(c) ? 'center' : 'left';
      cell.s = {
        font: { name: '맑은 고딕', sz: 10, bold: true, color: { rgb: '1E293B' } },
        fill: { patternType: 'solid', fgColor: { rgb: totalBg } },
        border: EXCEL_BORDERS.total,
        alignment: { horizontal: horiz, vertical: 'center', wrapText: true }
      };
    }
  }
}

/**
 * 더존(SmartA/WEHAGO) · 세무사랑Pro 호환 3시트 엑셀 워크북 생성
 * - 가로 스크롤 부담이 없도록 10~16열 컴팩트 구조로 설계
 * - 모든 표에 테두리, 부드러운 필드명 배경색, 세자리 콤마(#,##0) 적용
 */
function buildTaxExcelWorkbook(targetStores, year, month) {
  const XLSX = window.XLSX;
  if (!XLSX) return null;

  const ymKey = `${year}-${String(month).padStart(2, '0')}`;
  const summaries = targetStores.map(st => calcStoreMonthlySummary(st, year, month));

  // =========================================================================
  // [시트 1] 월간 손익 요약 + 근로자별 인건비·원천징수 요약 (12열 정렬 통일)
  // =========================================================================
  const S1_COLS = 12;
  const ws1Aoa = [
    [`[알바체크 PRO] ${year}년 ${month}월 매장별 매출 및 근로자별 인건비 정산서 (귀속: ${ymKey})`],
    [],
    ['1. 매장별 월간 매출 · 총 인건비 손익 요약'],
    [
      '매장명 (상호)', '사업자번호\n(대표자)',
      '카드매출\n(POS)', '현금매출', '배달앱\n매출', '기타매출', '월 총매출\n합계',
      '급여\n세전합계', '사업주\n4대보험', '월 총인건비\n(세전+사업주)', '매출대비\n인건비율', '실수령\n지급합계'
    ]
  ];

  const ws1StoreHeaderRow = 3;
  const ws1StoreStartRow = ws1Aoa.length;
  summaries.forEach(s => {
    const bizOwnerText = `${s.store.storeGps?.bizNumber || '-'}\n(${s.store.storeGps?.ownerName || '-'})`;
    ws1Aoa.push([
      s.store.storeGps?.name || s.store.id,
      bizOwnerText,
      s.sales.card,
      s.sales.cash,
      s.sales.delivery,
      s.sales.etc,
      s.totalSales,
      s.grossPay,
      s.bossBurden,
      s.totalLaborCost,
      s.totalSales > 0 ? Number(s.laborRatio.toFixed(1)) : 0,
      s.netPay
    ]);
  });

  const ws1StoreEndRow = ws1Aoa.length - 1;
  let ws1StoreTotalRow = null;
  if (summaries.length > 1) {
    const sumSales = summaries.reduce((a, b) => a + b.totalSales, 0);
    const sumGross = summaries.reduce((a, b) => a + b.grossPay, 0);
    const sumBoss = summaries.reduce((a, b) => a + b.bossBurden, 0);
    const sumLabor = sumGross + sumBoss;
    ws1StoreTotalRow = ws1Aoa.length;
    ws1Aoa.push([
      `▶ 전체 매장 통합 합계 (${summaries.length}곳)`,
      '-',
      summaries.reduce((a, b) => a + b.sales.card, 0),
      summaries.reduce((a, b) => a + b.sales.cash, 0),
      summaries.reduce((a, b) => a + b.sales.delivery, 0),
      summaries.reduce((a, b) => a + b.sales.etc, 0),
      sumSales,
      sumGross,
      sumBoss,
      sumLabor,
      sumSales > 0 ? Number(((sumLabor / sumSales) * 100).toFixed(1)) : 0,
      summaries.reduce((a, b) => a + b.netPay, 0)
    ]);
  }

  // 전달 메모가 있는 경우 표 바로 아래에 깔끔한 1줄 메모 박스로 표시
  const memoLines = summaries
    .filter(s => s.sales.memo)
    .map(s => `[${s.store.storeGps?.name || s.store.id}] ${s.sales.memo}`);
  let ws1MemoRow = null;
  if (memoLines.length > 0) {
    ws1MemoRow = ws1Aoa.length;
    ws1Aoa.push([`📌 세무사 전달 메모: ${memoLines.join('  /  ')}`]);
  }

  ws1Aoa.push([]);
  const ws1WorkerSecRow = ws1Aoa.length;
  ws1Aoa.push(['2. 근로자별 인건비 및 원천징수 요약 (원천세 신고용)']);
  const ws1WorkerHeaderRow = ws1Aoa.length;
  ws1Aoa.push([
    '매장명', '근로자 성명\n(신고유형)', '근무일 /\n인정시간', '적용시급',
    '기본급', '주휴·가산\n수당', '과세급여', '비과세 식대\n(20만 한도)',
    '세전급여\n총액', '근로자\n원천공제', '차인지급액\n(실수령)', '사업주\n4대보험'
  ]);

  const ws1WorkerStartRow = ws1Aoa.length;
  let w1Base = 0, w1HolExt = 0, w1Taxable = 0, w1Meal = 0, w1Gross = 0, w1Ded = 0, w1Net = 0, w1Boss = 0;
  let w1Count = 0;

  summaries.forEach(s => {
    s.employeeRows.forEach(({ emp, calc, nonTaxMeal, taxablePay }) => {
      w1Count += 1;
      const holAndExt = calc.holidayPay + calc.extraPay;
      w1Base += calc.basePay;
      w1HolExt += holAndExt;
      w1Taxable += taxablePay;
      w1Meal += nonTaxMeal;
      w1Gross += calc.grossPay;
      w1Ded += calc.totalDeduction;
      w1Net += calc.netPay;
      w1Boss += calc.bossBurden;

      const statusSuffix = emp.accessBlocked ? ' · 퇴사' : '';
      ws1Aoa.push([
        s.store.storeGps?.name || s.store.id,
        `${emp.name}\n[${getTaxLabel(emp.taxType)}${statusSuffix}]`,
        `${calc.workDays}일 / ${calc.totalNetHours.toFixed(1)}h`,
        emp.hourlyWage,
        calc.basePay,
        holAndExt,
        taxablePay,
        nonTaxMeal,
        calc.grossPay,
        calc.totalDeduction,
        calc.netPay,
        calc.bossBurden
      ]);
    });
  });

  if (w1Count === 0) {
    ws1Aoa.push([targetStores[0]?.storeGps?.name || '', '등록된 근로자 없음', '-', 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  }
  const ws1WorkerEndRow = ws1Aoa.length - 1;
  const ws1WorkerTotalRow = ws1Aoa.length;
  ws1Aoa.push([
    '▶ 근로자 전체 합계',
    `총 ${w1Count}명`,
    '-',
    '',
    w1Base,
    w1HolExt,
    w1Taxable,
    w1Meal,
    w1Gross,
    w1Ded,
    w1Net,
    w1Boss
  ]);

  const ws1 = XLSX.utils.aoa_to_sheet(ws1Aoa);
  styleSheetTitleBanner(ws1, 0, S1_COLS, 'EEF2FF', '1E1B4B');
  styleSectionTitle(ws1, 2, S1_COLS, '1E293B');
  styleExcelTableBlock(ws1, {
    headerRow: ws1StoreHeaderRow,
    dataStartRow: ws1StoreStartRow,
    dataEndRow: ws1StoreEndRow,
    totalRow: ws1StoreTotalRow,
    colCount: S1_COLS,
    headerBg: 'E0E7FF',
    headerText: '1E1B4B',
    totalBg: 'FEF3C7',
    centerCols: [1],
    numFormatFn: (_r, c) => (c === 10 ? '0.0"%"' : '#,##0')
  });

  if (ws1MemoRow !== null) {
    ws1['!merges'] = ws1['!merges'] || [];
    ws1['!merges'].push({ s: { r: ws1MemoRow, c: 0 }, e: { r: ws1MemoRow, c: S1_COLS - 1 } });
    for (let c = 0; c < S1_COLS; c++) {
      const addr = XLSX.utils.encode_cell({ r: ws1MemoRow, c });
      if (!ws1[addr]) ws1[addr] = { t: 's', v: '' };
      ws1[addr].s = {
        font: { name: '맑은 고딕', sz: 9, bold: true, color: { rgb: '334155' } },
        fill: { patternType: 'solid', fgColor: { rgb: 'F1F5F9' } },
        border: EXCEL_BORDERS.noteBox,
        alignment: { horizontal: 'left', vertical: 'center', indent: 1, wrapText: true }
      };
    }
  }

  styleSectionTitle(ws1, ws1WorkerSecRow, S1_COLS, '0F172A');
  styleExcelTableBlock(ws1, {
    headerRow: ws1WorkerHeaderRow,
    dataStartRow: ws1WorkerStartRow,
    dataEndRow: ws1WorkerEndRow,
    totalRow: ws1WorkerTotalRow,
    colCount: S1_COLS,
    headerBg: 'E0F2FE',
    headerText: '0C4A6E',
    totalBg: 'FEF3C7',
    centerCols: [1, 2],
    numFormatFn: () => '#,##0'
  });

  ws1['!cols'] = [
    { wch: 20 }, { wch: 16 }, { wch: 14 }, { wch: 12 },
    { wch: 14 }, { wch: 13 }, { wch: 14 }, { wch: 14 },
    { wch: 14 }, { wch: 13 }, { wch: 14 }, { wch: 13 }
  ];
  ws1['!rows'] = [];
  ws1['!rows'][0] = { hpt: 30 };
  ws1['!rows'][2] = { hpt: 22 };
  ws1['!rows'][ws1StoreHeaderRow] = { hpt: 28 };
  for (let r = ws1StoreStartRow; r <= ws1StoreEndRow; r++) ws1['!rows'][r] = { hpt: 26 };
  if (ws1StoreTotalRow !== null) ws1['!rows'][ws1StoreTotalRow] = { hpt: 24 };
  if (ws1MemoRow !== null) ws1['!rows'][ws1MemoRow] = { hpt: 22 };
  ws1['!rows'][ws1WorkerSecRow] = { hpt: 22 };
  ws1['!rows'][ws1WorkerHeaderRow] = { hpt: 28 };
  for (let r = ws1WorkerStartRow; r <= ws1WorkerEndRow; r++) ws1['!rows'][r] = { hpt: 26 };
  ws1['!rows'][ws1WorkerTotalRow] = { hpt: 24 };
  ws1['!pageSetup'] = { orientation: 'landscape', fitToWidth: 1, fitToHeight: 0 };

  // =========================================================================
  // [시트 2] 원천세·급여대장 (16열 컴팩트 상세 공제표 + 하단 계좌 명단)
  // =========================================================================
  const S2_COLS = 16;
  const ws2Aoa = [
    [`[알바체크 PRO] ${year}년 ${month}월 근로자별 원천세 · 상세 급여대장 (귀속: ${ymKey})`],
    [],
    ['1. 근로자별 급여 · 4대보험 · 원천징수 세부 내역'],
    [
      '매장명', '근로자 성명', '신고유형', '입사일 /\n재직상태', '근무일 /\n인정시간',
      '기본급+\n주휴·가산', '과세급여', '비과세\n식대', '세전급여\n총액',
      '국민연금', '건강·장기\n요양보험', '고용보험', '소득세+\n지방세',
      '공제합계', '차인지급액\n(실수령)', '사업주\n4대보험'
    ]
  ];

  const ws2HeaderRow = 3;
  const ws2StartRow = ws2Aoa.length;
  let t2PaySum = 0, t2Taxable = 0, t2Meal = 0, t2Gross = 0;
  let t2Pen = 0, t2HealthCare = 0, t2Emp = 0, t2IncLoc = 0;
  let t2Ded = 0, t2Net = 0, t2Boss = 0;
  let workerTotalCount = 0;
  const bankListRows = [];

  summaries.forEach(s => {
    s.employeeRows.forEach(({ emp, calc, nonTaxMeal, taxablePay }) => {
      workerTotalCount += 1;
      const healthAndCare = calc.deductions.empHealth + calc.deductions.empCare;
      const incAndLoc = calc.deductions.incomeTax + calc.deductions.localTax;

      t2PaySum += calc.grossPay;
      t2Taxable += taxablePay;
      t2Meal += nonTaxMeal;
      t2Gross += calc.grossPay;
      t2Pen += calc.deductions.empPension;
      t2HealthCare += healthAndCare;
      t2Emp += calc.deductions.empEmploy;
      t2IncLoc += incAndLoc;
      t2Ded += calc.totalDeduction;
      t2Net += calc.netPay;
      t2Boss += calc.bossBurden;

      ws2Aoa.push([
        s.store.storeGps?.name || s.store.id,
        emp.name,
        getTaxLabel(emp.taxType),
        `${emp.hireDate || '-'}\n(${emp.accessBlocked ? '퇴사' : '재직중'})`,
        `${calc.workDays}일 / ${calc.totalNetHours.toFixed(1)}h`,
        calc.grossPay,
        taxablePay,
        nonTaxMeal,
        calc.grossPay,
        calc.deductions.empPension,
        healthAndCare,
        calc.deductions.empEmploy,
        incAndLoc,
        calc.totalDeduction,
        calc.netPay,
        calc.bossBurden
      ]);

      bankListRows.push([
        s.store.storeGps?.name || s.store.id,
        emp.name,
        emp.role || '-',
        emp.phone || '-',
        emp.bank ? `${emp.bank} ${emp.account || ''}`.trim() : '-',
        emp.paidDec ? '✅ 이체완료' : '지급예정'
      ]);
    });
  });

  if (workerTotalCount === 0) {
    ws2Aoa.push([targetStores[0]?.storeGps?.name || '', '등록된 근로자 없음', '-', '-', '-', 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  }
  const ws2EndRow = ws2Aoa.length - 1;
  const ws2TotalRow = ws2Aoa.length;
  ws2Aoa.push([
    '▶ 급여대장 합계',
    `총 ${workerTotalCount}명`,
    '-', '-', '-',
    t2PaySum,
    t2Taxable,
    t2Meal,
    t2Gross,
    t2Pen,
    t2HealthCare,
    t2Emp,
    t2IncLoc,
    t2Ded,
    t2Net,
    t2Boss
  ]);

  // 2. 하단 근로자 급여계좌 및 연락처 명단 (6열)
  ws2Aoa.push([]);
  const ws2BankSecRow = ws2Aoa.length;
  ws2Aoa.push(['2. 근로자 연락처 및 급여 이체 계좌 명단']);
  const ws2BankHeaderRow = ws2Aoa.length;
  ws2Aoa.push(['매장명', '근로자 성명', '담당직책', '휴대폰 연락처', '급여 이체 계좌', '지급상태']);
  const ws2BankStartRow = ws2Aoa.length;
  if (bankListRows.length === 0) {
    ws2Aoa.push([targetStores[0]?.storeGps?.name || '', '등록된 근로자 없음', '-', '-', '-', '-']);
  } else {
    bankListRows.forEach(r => ws2Aoa.push(r));
  }
  const ws2BankEndRow = ws2Aoa.length - 1;

  const ws2 = XLSX.utils.aoa_to_sheet(ws2Aoa);
  styleSheetTitleBanner(ws2, 0, S2_COLS, 'EEF2FF', '1E1B4B');
  styleSectionTitle(ws2, 2, S2_COLS, '1E293B');
  styleExcelTableBlock(ws2, {
    headerRow: ws2HeaderRow,
    dataStartRow: ws2StartRow,
    dataEndRow: ws2EndRow,
    totalRow: ws2TotalRow,
    colCount: S2_COLS,
    headerBg: 'E0E7FF',
    headerText: '1E1B4B',
    totalBg: 'FEF3C7',
    centerCols: [1, 2, 3, 4],
    numFormatFn: () => '#,##0'
  });

  styleSectionTitle(ws2, ws2BankSecRow, 6, '1E293B');
  styleExcelTableBlock(ws2, {
    headerRow: ws2BankHeaderRow,
    dataStartRow: ws2BankStartRow,
    dataEndRow: ws2BankEndRow,
    totalRow: null,
    colCount: 6,
    headerBg: 'F1F5F9',
    headerText: '1E293B',
    centerCols: [1, 3, 5]
  });

  ws2['!cols'] = [
    { wch: 18 }, { wch: 12 }, { wch: 13 }, { wch: 14 }, { wch: 13 },
    { wch: 13 }, { wch: 13 }, { wch: 12 }, { wch: 14 },
    { wch: 12 }, { wch: 13 }, { wch: 11 }, { wch: 12 },
    { wch: 13 }, { wch: 14 }, { wch: 13 }
  ];
  ws2['!rows'] = [];
  ws2['!rows'][0] = { hpt: 30 };
  ws2['!rows'][2] = { hpt: 22 };
  ws2['!rows'][ws2HeaderRow] = { hpt: 28 };
  for (let r = ws2StartRow; r <= ws2EndRow; r++) ws2['!rows'][r] = { hpt: 26 };
  ws2['!rows'][ws2TotalRow] = { hpt: 24 };
  ws2['!rows'][ws2BankSecRow] = { hpt: 22 };
  ws2['!rows'][ws2BankHeaderRow] = { hpt: 24 };
  for (let r = ws2BankStartRow; r <= ws2BankEndRow; r++) ws2['!rows'][r] = { hpt: 22 };
  ws2['!pageSetup'] = { orientation: 'landscape', fitToWidth: 1, fitToHeight: 0 };

  // =========================================================================
  // [시트 3] 월간 매출 정산 상세 (10열 컴팩트 표)
  // =========================================================================
  const S3_COLS = 10;
  const ws3Aoa = [
    [`[알바체크 PRO] ${year}년 ${month}월 매장별 매출 정산 내역 (귀속: ${ymKey})`],
    [],
    [
      '귀속연월', '매장명', '사업자번호',
      '카드매출\n(POS)', '현금매출', '배달앱매출\n(배민·쿠팡 등)', '기타매출', '월 총매출\n합계',
      '담당세무사\n(연락처)', '전달 메모'
    ]
  ];

  const ws3HeaderRow = 2;
  const ws3StartRow = ws3Aoa.length;
  summaries.forEach(s => {
    const accInfo = [s.store.taxData?.accountantName, s.store.taxData?.accountantContact]
      .filter(Boolean)
      .join('\n') || '-';
    ws3Aoa.push([
      ymKey,
      s.store.storeGps?.name || s.store.id,
      s.store.storeGps?.bizNumber || '-',
      s.sales.card,
      s.sales.cash,
      s.sales.delivery,
      s.sales.etc,
      s.totalSales,
      accInfo,
      s.sales.memo || '-'
    ]);
  });

  const ws3EndRow = ws3Aoa.length - 1;
  let ws3TotalRow = null;
  if (summaries.length > 1) {
    ws3TotalRow = ws3Aoa.length;
    ws3Aoa.push([
      ymKey,
      `▶ 전체 매출 합계 (${summaries.length}곳)`,
      '-',
      summaries.reduce((a, b) => a + b.sales.card, 0),
      summaries.reduce((a, b) => a + b.sales.cash, 0),
      summaries.reduce((a, b) => a + b.sales.delivery, 0),
      summaries.reduce((a, b) => a + b.sales.etc, 0),
      summaries.reduce((a, b) => a + b.totalSales, 0),
      '-',
      '-'
    ]);
  }

  const ws3 = XLSX.utils.aoa_to_sheet(ws3Aoa);
  styleSheetTitleBanner(ws3, 0, S3_COLS, 'EEF2FF', '1E1B4B');
  styleExcelTableBlock(ws3, {
    headerRow: ws3HeaderRow,
    dataStartRow: ws3StartRow,
    dataEndRow: ws3EndRow,
    totalRow: ws3TotalRow,
    colCount: S3_COLS,
    headerBg: 'E0E7FF',
    headerText: '1E1B4B',
    totalBg: 'FEF3C7',
    centerCols: [0, 2, 8],
    numFormatFn: () => '#,##0'
  });

  ws3['!cols'] = [
    { wch: 11 }, { wch: 20 }, { wch: 15 }, { wch: 15 }, { wch: 14 },
    { wch: 16 }, { wch: 13 }, { wch: 16 }, { wch: 20 }, { wch: 28 }
  ];
  ws3['!rows'] = [];
  ws3['!rows'][0] = { hpt: 30 };
  ws3['!rows'][ws3HeaderRow] = { hpt: 28 };
  for (let r = ws3StartRow; r <= ws3EndRow; r++) ws3['!rows'][r] = { hpt: 26 };
  if (ws3TotalRow !== null) ws3['!rows'][ws3TotalRow] = { hpt: 24 };
  ws3['!pageSetup'] = { orientation: 'landscape', fitToWidth: 1, fitToHeight: 0 };

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws1, '월간_손익_신고요약');
  XLSX.utils.book_append_sheet(wb, ws2, '원천세_급여대장');
  XLSX.utils.book_append_sheet(wb, ws3, '매출_정산상세');

  return wb;
}

/**
 * 카카오톡 보고용 요약문 생성 (매출 내역 + 근로자별 원천징수·인건비 구분 표시)
 */
function buildTaxKakaoSummaryText(targetStores, year, month) {
  const ymLabel = `${year}년 ${month}월`;
  const summaries = targetStores.map(st => calcStoreMonthlySummary(st, year, month));
  const firstTd = ensureStoreTaxData(targetStores[0]);
  const accLine = firstTd?.accountantName ? `${firstTd.accountantName}님 안녕하세요!` : '세무사님 안녕하세요!';

  const blocks = summaries.map(s => {
    const g = s.store.storeGps || {};
    const ratioStr = s.totalSales > 0 ? `${s.laborRatio.toFixed(1)}%` : '미입력';

    const workerLines = s.employeeRows.length > 0
      ? s.employeeRows.map(({ emp, calc, nonTaxMeal, taxablePay }, idx) => {
          const statusTag = emp.accessBlocked ? ' · 퇴사' : '';
          const mealDetail = nonTaxMeal > 0
            ? ` (과세 ${fmtWon(taxablePay)} / 비과세식대 ${fmtWon(nonTaxMeal)})`
            : '';
          const bossDetail = calc.bossBurden > 0
            ? ` · 사업주4대보험 +${fmtWon(calc.bossBurden)}`
            : '';
          return `  ${idx + 1}) ${emp.name} [${getTaxLabel(emp.taxType)}${statusTag}] : 세전 ${fmtWon(calc.grossPay)}${mealDetail} · 공제 -${fmtWon(calc.totalDeduction)} · 실수령 ${fmtWon(calc.netPay)}${bossDetail}`;
        }).join('\n')
      : '  • 등록된 근로자 없음';

    return `🏪 [${g.name || s.store.id}] (사업자 ${g.bizNumber || '-'})
[1. 월간 매출 내역]
• 총 매출: ${fmtWon(s.totalSales)} (카드 ${fmtWon(s.sales.card)} / 현금 ${fmtWon(s.sales.cash)} / 배달 ${fmtWon(s.sales.delivery)}${s.sales.etc > 0 ? ` / 기타 ${fmtWon(s.sales.etc)}` : ''})

[2. 근로자별 인건비 · 원천징수 내역 (${s.employeeRows.length}명)]
${workerLines}

[3. 인건비 합계]
• 급여 세전합계: ${fmtWon(s.grossPay)} (주휴 ${fmtWon(s.holidayPay)} 포함)
• 근로자 공제합계: -${fmtWon(s.totalDeduction)} / 실수령 지급합계: ${fmtWon(s.netPay)}
• 사업주 4대보험 추정: +${fmtWon(s.bossBurden)} / 총 인건비: ${fmtWon(s.totalLaborCost)} (인건비율 ${ratioStr})${s.sales.memo ? `\n• 전달 메모: ${s.sales.memo}` : ''}`;
  }).join('\n\n────────────────────\n\n');

  const grandFooter = summaries.length > 1
    ? `\n\n📊 [다점포 통합 합계 (${summaries.length}개 매장)]\n• 전체 매출 합계: ${fmtWon(summaries.reduce((a, b) => a + b.totalSales, 0))}\n• 전체 급여 세전합계: ${fmtWon(summaries.reduce((a, b) => a + b.grossPay, 0))}\n• 전체 인건비 합계(사업주분 포함): ${fmtWon(summaries.reduce((a, b) => a + b.totalLaborCost, 0))}`
    : '';

  return `[알바체크 PRO · ${ymLabel} 매출 및 근로자별 인건비 정산 자료]
${accLine}
${ymLabel} 원천세 신고용 근로자별 급여 내역과 월 매출 자료 전달드립니다. 첨부된 엑셀(.xlsx) 파일에서도 동일한 내역을 확인하실 수 있습니다.

${blocks}${grandFooter}

감사합니다.`;
}

function recordTaxReportLog(scope, methodLabel) {
  if (!state.appData) return;
  const td = ensureStoreTaxData(state.appData);
  const ymKey = getTargetYmKey();
  td.reportLogs.unshift({
    id: `log-${Date.now()}`,
    ymKey,
    scope,
    method: methodLabel,
    createdAt: new Date().toISOString()
  });
  td.reportLogs = td.reportLogs.slice(0, 8);
  saveData();
}

async function copyTextSafe(text) {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (e) { /* fallback below */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    return true;
  } catch (e) {
    return false;
  }
}

function getExportFilename(targetStores, scope) {
  const ymKey = getTargetYmKey();
  const baseName = scope === 'all' && targetStores.length > 1
    ? `알바체크PRO_다점포통합_${targetStores.length}곳`
    : (targetStores[0]?.storeGps?.name || '매장').replace(/[\\/:*?"<>|\s]+/g, '_');
  return `${baseName}_${ymKey}_세무사제출용.xlsx`;
}

export function exportTaxReportExcel(scope = 'current', renderAll) {
  if (!state.appData) return;
  const targetStores = getExportTargetStores(scope);
  if (targetStores.length === 0) return;

  const wb = buildTaxExcelWorkbook(targetStores, taxReportState.year, taxReportState.month);
  if (!wb || !window.XLSX) {
    showToast('엑셀 라이브러리를 불러오는 중입니다. 잠시 후 다시 시도해 주세요.', 'warning');
    return;
  }

  const filename = getExportFilename(targetStores, scope);
  window.XLSX.writeFile(wb, filename);
  recordTaxReportLog(scope, scope === 'all' ? '다점포 통합 엑셀 다운로드' : '단일 매장 엑셀 다운로드');
  if (typeof renderAll === 'function') renderAll();
  else renderTaxAccountantCenter();
  showToast(`📥 [${filename}] 세무사 제출용 엑셀 파일이 다운로드되었습니다!`, 'success');
}

export async function shareTaxReportToKakao(scope = 'current', renderAll) {
  if (!state.appData) return;
  const targetStores = getExportTargetStores(scope);
  if (targetStores.length === 0) return;

  const summaryText = buildTaxKakaoSummaryText(targetStores, taxReportState.year, taxReportState.month);
  const wb = buildTaxExcelWorkbook(targetStores, taxReportState.year, taxReportState.month);
  const filename = getExportFilename(targetStores, scope);

  // 모바일 브라우저에서 Web Share API 파일 공유 지원 시 바로 카카오톡으로 엑셀+요약 공유
  if (wb && window.XLSX && navigator.share && typeof File === 'function') {
    try {
      const wbOut = window.XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
      const file = new File([wbOut], filename, {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      });
      if (!navigator.canShare || navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: `${taxReportState.year}년 ${taxReportState.month}월 세무사 정산 자료`,
          text: summaryText,
          files: [file]
        });
        recordTaxReportLog(scope, '카톡/모바일 파일 바로 공유');
        if (typeof renderAll === 'function') renderAll();
        else renderTaxAccountantCenter();
        showToast('💬 세무사 정산 자료 공유가 완료되었습니다!', 'success');
        return;
      }
    } catch (err) {
      if (err?.name === 'AbortError') return;
      console.warn('Web Share fallback:', err);
    }
  }

  // PC 및 미지원 브라우저: 카톡 보고 요약문 자동 복사 + 엑셀 다운로드 동시 실행
  const copied = await copyTextSafe(summaryText);
  if (wb && window.XLSX) {
    window.XLSX.writeFile(wb, filename);
  }
  recordTaxReportLog(scope, '카톡 보고문 복사 + 엑셀 다운로드');
  if (typeof renderAll === 'function') renderAll();
  else renderTaxAccountantCenter();

  showToast(
    copied
      ? '💬 근로자별 인건비 보고문 복사 + 📥 엑셀 다운로드 완료! 세무사 카톡방에 붙여넣고 엑셀을 첨부하세요.'
      : '📥 엑셀 파일이 다운로드되었습니다. 세무사 카톡방에 첨부해 전송해 주세요.',
    'success'
  );
}

export async function copyTaxSummaryText(scope = 'current') {
  if (!state.appData) return;
  const targetStores = getExportTargetStores(scope);
  if (targetStores.length === 0) return;

  const summaryText = buildTaxKakaoSummaryText(targetStores, taxReportState.year, taxReportState.month);
  const ok = await copyTextSafe(summaryText);
  showToast(
    ok ? '📋 근로자별 인건비·매출 카톡 보고문이 복사되었습니다! 카톡방에 붙여넣기 하세요.' : '복사에 실패했습니다.',
    ok ? 'success' : 'warning'
  );
}

function renderTaxAccountantCenter() {
  const container = document.getElementById('tax-accountant-center');
  if (!container || !state.appData) return;

  const ymKey = getTargetYmKey();
  const td = ensureStoreTaxData(state.appData);
  const sales = getMonthSalesRecord(state.appData, ymKey);
  const summary = calcStoreMonthlySummary(state.appData, taxReportState.year, taxReportState.month);

  const sub = getStoreSubscription(state.appData);
  const isBusiness = sub.plan === 'business' || Boolean(state.uiState.isAdminInspect);
  const ownedStores = getExportTargetStores('all');
  const multiCount = ownedStores.length;

  let ratioBadgeHtml = `<div id="tax-kpi-labor-badge" class="text-[11px] font-bold text-slate-400 mt-0.5">매출을 입력하면 인건비율이 계산됩니다</div>`;
  if (summary.totalSales > 0) {
    if (summary.laborRatio <= 25) {
      ratioBadgeHtml = `<div id="tax-kpi-labor-badge" class="text-[11px] font-black text-emerald-700 mt-0.5">✅ 안정 구간 (25% 이하)</div>`;
    } else if (summary.laborRatio <= 35) {
      ratioBadgeHtml = `<div id="tax-kpi-labor-badge" class="text-[11px] font-black text-amber-700 mt-0.5">⚠️ 관리 권장 (25% ~ 35%)</div>`;
    } else {
      ratioBadgeHtml = `<div id="tax-kpi-labor-badge" class="text-[11px] font-black text-rose-700 mt-0.5">🚨 인건비 비중 높음 (35% 초과)</div>`;
    }
  }

  const workerPreviewRowsHtml = summary.employeeRows.length > 0
    ? summary.employeeRows.map(({ emp, calc, nonTaxMeal, taxablePay }) => `
        <div class="p-3 rounded-2xl bg-white border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <div class="space-y-0.5">
            <div class="flex flex-wrap items-center gap-1.5">
              <span class="font-black text-slate-900 text-sm">${emp.name}</span>
              <span class="px-2 py-0.5 rounded-md bg-indigo-50 text-brand-800 border border-indigo-200 text-[11px] font-black">${getTaxLabel(emp.taxType)}</span>
              ${emp.accessBlocked ? `<span class="px-2 py-0.5 rounded-md bg-slate-200 text-slate-600 text-[10px] font-black">퇴사</span>` : ''}
              ${nonTaxMeal > 0 ? `<span class="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-black">과세 ${fmtWon(taxablePay)} / 비과세식대 ${fmtWon(nonTaxMeal)}</span>` : ''}
            </div>
            <div class="text-[11px] font-semibold text-slate-500">
              실근로 ${calc.totalNetHours.toFixed(1)}h · 기본 ${fmtWon(calc.basePay)} + 주휴 ${fmtWon(calc.holidayPay)}${calc.extraPay > 0 ? ` + 가산 ${fmtWon(calc.extraPay)}` : ''}
            </div>
          </div>
          <div class="flex flex-wrap items-center gap-3 sm:text-right tabular-nums">
            <div>
              <div class="text-[10px] font-bold text-slate-400">세전급여</div>
              <div class="font-extrabold text-slate-800">${fmtWon(calc.grossPay)}</div>
            </div>
            <div>
              <div class="text-[10px] font-bold text-slate-400">원천공제</div>
              <div class="font-extrabold text-rose-700">-${fmtWon(calc.totalDeduction)}</div>
            </div>
            <div>
              <div class="text-[10px] font-bold text-slate-400">실수령액</div>
              <div class="font-black text-brand-800 text-sm">${fmtWon(calc.netPay)}</div>
            </div>
            <div>
              <div class="text-[10px] font-bold text-slate-400">사업주4대보험</div>
              <div class="font-extrabold text-amber-800">+${fmtWon(calc.bossBurden)}</div>
            </div>
          </div>
        </div>
      `).join('')
    : `<div class="p-4 rounded-2xl bg-white border border-dashed border-slate-300 text-center text-xs font-bold text-slate-400">등록된 근로자가 없습니다.</div>`;

  const logsHtml = td.reportLogs.length > 0
    ? td.reportLogs.slice(0, 4).map(log => {
        const dt = new Date(log.createdAt);
        const dtLabel = Number.isNaN(dt.getTime()) ? '' : dt.toLocaleString('ko-KR', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
        return `<span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-slate-100 text-slate-700 text-[11px] font-bold">✅ ${log.ymKey} · ${log.method} (${dtLabel})</span>`;
      }).join('')
    : `<span class="text-[11px] font-semibold text-slate-400">아직 전송·다운로드 이력이 없습니다.</span>`;

  container.innerHTML = `
    <div class="bg-white rounded-3xl border-2 border-amber-300 p-5 sm:p-6 shadow-sm space-y-5">
      <!-- 상단 타이틀 & 귀속연월 선택 -->
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div class="space-y-1">
          <div class="flex flex-wrap items-center gap-2">
            <span class="px-2.5 py-0.5 rounded-lg bg-amber-200 text-amber-950 text-[11px] font-black">🏢 Business 플랜 전용 · 세무사 원클릭 전송</span>
            ${isBusiness
              ? `<span class="px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-800 text-[11px] font-black">활성화됨</span>`
              : `<button type="button" onclick="openBossSubRequestModal()" class="px-2.5 py-0.5 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-[11px] font-black">체험중 · Business 업그레이드 →</button>`
            }
          </div>
          <h2 class="text-lg sm:text-xl font-black text-slate-900">📤 세무사 제출용 근로자별 인건비 · 월간 매출 마감 센터</h2>
          <p class="text-xs font-bold text-slate-500">근로자별 원천징수 내역과 월 매출이 세자리 콤마 적용 엑셀(.xlsx) 및 카톡 보고문으로 구분 생성됩니다.</p>
        </div>
        <div class="flex items-center gap-2 shrink-0">
          <label for="tax-report-month-input" class="text-xs font-black text-slate-600 whitespace-nowrap">귀속연월</label>
          <input type="month" id="tax-report-month-input" value="${ymKey}" onchange="changeTaxReportMonth(this.value)" class="px-3 py-2 text-xs sm:text-sm font-black border-2 border-slate-300 rounded-xl bg-slate-50 focus:border-brand-600 focus:outline-none tabular-nums" />
        </div>
      </div>

      <!-- 핵심 손익·인건비율 KPI 3칸 -->
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div class="p-4 rounded-2xl bg-slate-900 text-white">
          <div class="text-xs font-bold text-slate-300">${taxReportState.month}월 총 매출 (${state.appData.storeGps?.name || ''})</div>
          <div id="tax-kpi-total-sales" class="text-xl sm:text-2xl font-black text-amber-300 tabular-nums mt-1">${fmtWon(summary.totalSales)}</div>
          <div class="text-[11px] font-semibold text-slate-400 mt-0.5">카드·현금·배달앱·기타 합산</div>
        </div>
        <div class="p-4 rounded-2xl bg-indigo-50/70 border border-indigo-200">
          <div class="text-xs font-extrabold text-brand-800">${taxReportState.month}월 총 인건비 (근로자 ${summary.employeeRows.length}명)</div>
          <div class="text-xl sm:text-2xl font-black text-brand-900 tabular-nums mt-1">${fmtWon(summary.totalLaborCost)}</div>
          <div class="text-[11px] font-bold text-indigo-700 mt-0.5">세전 ${fmtWon(summary.grossPay)} + 사업주4대보험 ${fmtWon(summary.bossBurden)}</div>
        </div>
        <div class="p-4 rounded-2xl bg-slate-50 border border-slate-200">
          <div class="text-xs font-extrabold text-slate-500">매출 대비 인건비율</div>
          <div id="tax-kpi-labor-ratio" class="text-xl sm:text-2xl font-black text-slate-900 tabular-nums mt-1">${summary.totalSales > 0 ? `${summary.laborRatio.toFixed(1)}%` : '-'}</div>
          ${ratioBadgeHtml}
        </div>
      </div>

      <!-- 월간 매출 간편 입력 & 세무사 정보 폼 -->
      <form onsubmit="saveTaxMonthlySales(event)" class="p-4 sm:p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="text-xs sm:text-sm font-black text-slate-900">1. ${taxReportState.year}년 ${taxReportState.month}월 매출 간편 입력 (원)</div>
          <label class="flex items-center gap-1.5 text-xs font-extrabold text-brand-800 cursor-pointer bg-white px-3 py-1.5 rounded-xl border border-indigo-200">
            <input type="checkbox" id="tax-nontax-meal" ${td.includeNonTaxMeal ? 'checked' : ''} class="rounded accent-brand-600" />
            <span>4대보험 직원 비과세 식대(월 20만 한도) 엑셀 자동 분리</span>
          </label>
        </div>

        <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label class="block text-[11px] font-extrabold text-slate-600 mb-1">💳 카드 매출 (POS)</label>
            <input type="text" inputmode="numeric" id="tax-sale-card" value="${sales.card > 0 ? formatCommaNumber(sales.card) : ''}" oninput="formatTaxAmountInput(this)" placeholder="0" class="w-full px-3 py-2 text-sm font-black border-2 border-slate-300 rounded-xl bg-white text-right tabular-nums focus:border-brand-600 focus:outline-none" />
          </div>
          <div>
            <label class="block text-[11px] font-extrabold text-slate-600 mb-1">💵 현금 매출</label>
            <input type="text" inputmode="numeric" id="tax-sale-cash" value="${sales.cash > 0 ? formatCommaNumber(sales.cash) : ''}" oninput="formatTaxAmountInput(this)" placeholder="0" class="w-full px-3 py-2 text-sm font-black border-2 border-slate-300 rounded-xl bg-white text-right tabular-nums focus:border-brand-600 focus:outline-none" />
          </div>
          <div>
            <label class="block text-[11px] font-extrabold text-slate-600 mb-1">🛵 배달앱 (배민·쿠팡·요기요)</label>
            <input type="text" inputmode="numeric" id="tax-sale-delivery" value="${sales.delivery > 0 ? formatCommaNumber(sales.delivery) : ''}" oninput="formatTaxAmountInput(this)" placeholder="0" class="w-full px-3 py-2 text-sm font-black border-2 border-slate-300 rounded-xl bg-white text-right tabular-nums focus:border-brand-600 focus:outline-none" />
          </div>
          <div>
            <label class="block text-[11px] font-extrabold text-slate-600 mb-1">🧾 기타 매출 (계좌이체 등)</label>
            <input type="text" inputmode="numeric" id="tax-sale-etc" value="${sales.etc > 0 ? formatCommaNumber(sales.etc) : ''}" oninput="formatTaxAmountInput(this)" placeholder="0" class="w-full px-3 py-2 text-sm font-black border-2 border-slate-300 rounded-xl bg-white text-right tabular-nums focus:border-brand-600 focus:outline-none" />
          </div>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label class="block text-[11px] font-extrabold text-slate-600 mb-1">담당 세무사 / 기장 사무실</label>
            <input type="text" id="tax-acc-name" value="${escapeAttr(td.accountantName)}" placeholder="예: 성남세무회계 김세무사" class="w-full px-3 py-2 text-xs sm:text-sm font-bold border-2 border-slate-300 rounded-xl bg-white" />
          </div>
          <div>
            <label class="block text-[11px] font-extrabold text-slate-600 mb-1">세무사 이메일 · 연락처 (메모)</label>
            <input type="text" id="tax-acc-contact" value="${escapeAttr(td.accountantContact)}" placeholder="예: tax@office.kr" class="w-full px-3 py-2 text-xs sm:text-sm font-bold border-2 border-slate-300 rounded-xl bg-white" />
          </div>
          <div>
            <label class="block text-[11px] font-extrabold text-slate-600 mb-1">세무사 전달 특이사항 메모</label>
            <input type="text" id="tax-sale-memo" value="${escapeAttr(sales.memo)}" placeholder="예: 신규 입사자 4대보험 취득 신고 요청" class="w-full px-3 py-2 text-xs sm:text-sm font-bold border-2 border-slate-300 rounded-xl bg-white" />
          </div>
        </div>

        <!-- 매출 마감 증빙 사진 첨부 & 저장 버튼 -->
        <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200">
          <div class="flex flex-wrap items-center gap-2">
            <label class="px-3 py-2 rounded-xl bg-white hover:bg-slate-100 border-2 border-slate-300 text-slate-800 text-xs font-black cursor-pointer">
              <i class="fa-solid fa-camera mr-1"></i> POS·배달앱 정산 캡처 첨부 (${sales.receipts.length})
              <input type="file" accept="image/*" multiple onchange="handleTaxReceiptUpload(event)" class="hidden" />
            </label>
            ${sales.receipts.map((r, idx) => `
              <div class="relative inline-block">
                <img src="${r.dataUrl}" alt="${escapeAttr(r.name)}" onclick="openTaxReceiptViewer(${idx})" class="w-10 h-10 object-cover rounded-lg border-2 border-brand-300 cursor-pointer hover:opacity-80" />
                <button type="button" onclick="removeTaxReceipt(${idx})" class="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-rose-600 text-white text-[10px] font-black shadow">✕</button>
              </div>
            `).join('')}
          </div>
          <button type="submit" class="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-brand-600 text-white text-xs sm:text-sm font-black shadow-sm transition-colors">
            💾 ${taxReportState.month}월 매출·설정 저장
          </button>
        </div>
      </form>

      <!-- 근로자별 인건비·원천징수 전송 내역 미리보기 -->
      <div class="p-4 sm:p-5 rounded-2xl bg-indigo-50/50 border border-indigo-200 space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="text-xs sm:text-sm font-black text-indigo-950">2. 세무사 전달용 근로자별 인건비 · 원천징수 내역 (${summary.employeeRows.length}명)</div>
          <span class="text-[11px] font-bold text-brand-700">엑셀 및 카톡 보고서에 근로자별로 구분 포함되어 전송됩니다</span>
        </div>
        <div class="space-y-2">${workerPreviewRowsHtml}</div>
      </div>

      <!-- 원클릭 세무사 전송 액션 버튼 바 -->
      <div class="space-y-2.5">
        <div class="text-xs sm:text-sm font-black text-slate-900">3. 세무사 사무실 자료 전송 (더존 · 세무사랑 호환 3시트 통합 엑셀)</div>
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          <button type="button" onclick="exportTaxReportExcel('current')" class="py-3 px-4 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-black shadow-sm transition-all flex items-center justify-center gap-1.5">
            <i class="fa-solid fa-file-excel"></i> 현재 매장 엑셀(.xlsx)
          </button>
          <button type="button" onclick="exportTaxReportExcel('all')" class="py-3 px-4 rounded-2xl bg-brand-600 hover:bg-brand-700 text-white text-xs sm:text-sm font-black shadow-sm transition-all flex items-center justify-center gap-1.5">
            <i class="fa-solid fa-building"></i> 다점포 통합 엑셀 (${multiCount}곳)
          </button>
          <button type="button" onclick="shareTaxReportToKakao('${multiCount > 1 ? 'all' : 'current'}')" class="py-3 px-4 rounded-2xl bg-kakao-yellow hover:brightness-95 text-kakao-brown text-xs sm:text-sm font-black shadow-sm transition-all flex items-center justify-center gap-1.5">
            <i class="fa-solid fa-comment"></i> 세무사 카톡 전송·공유
          </button>
          <button type="button" onclick="copyTaxSummaryText('${multiCount > 1 ? 'all' : 'current'}')" class="py-3 px-4 rounded-2xl bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 text-xs sm:text-sm font-black transition-all flex items-center justify-center gap-1.5">
            <i class="fa-solid fa-copy"></i> 카톡 보고 요약 복사
          </button>
        </div>
      </div>

      <!-- 최근 세무사 전송 이력 -->
      <div class="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-2">
        <span class="text-[11px] font-black text-slate-500">🕒 최근 전송·내보내기 이력:</span>
        ${logsHtml}
      </div>
    </div>
  `;
}

export function renderTaxTab() {
  renderTaxAccountantCenter();

  const monthBadge = document.getElementById('tax-table-month-badge');
  if (monthBadge) {
    monthBadge.textContent = `${taxReportState.year}년 ${taxReportState.month}월 기준`;
  }

  const tbody = document.getElementById('tax-tbody');
  const tfoot = document.getElementById('tax-tfoot');
  const mCards = document.getElementById('tax-mobile-cards');
  tbody.innerHTML = '';
  if (mCards) mCards.innerHTML = '';
  let sGross = 0, sDed = 0, sNet = 0, sBoss = 0;

  state.appData.employees.forEach(emp => {
    const c = calculateMonthlyPayroll(state.appData, emp, taxReportState.year, taxReportState.month);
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