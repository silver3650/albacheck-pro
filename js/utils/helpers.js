import { EMP_COLORS, KR_HOLIDAYS } from '../config/constants.js';

export function getKoreanHolidayName(dateStr) {
  return KR_HOLIDAYS[dateStr] || null;
}

export function getEmpDisplayInfo(emp, allEmployees = []) {
  const name = (emp && emp.name) ? emp.name.trim() : '';
  const sameFullNameList = allEmployees.filter(e => e.name.trim() === name);
  const isDuplicateFullName = sameFullNameList.length > 1;
  const phoneLast4 = (emp.phone && emp.phone.replace(/\D/g, '').length >= 4)
    ? emp.phone.replace(/\D/g, '').slice(-4)
    : '';

  const givenName = name.length >= 2 ? name.slice(1, 3) : name;
  const avatarText = isDuplicateFullName && phoneLast4
    ? `${name.slice(0, 1)}${phoneLast4.slice(-2)}`
    : givenName;

  const uniqueName = isDuplicateFullName
    ? (phoneLast4 ? `${name}(${phoneLast4})` : `${name}(${emp.role || emp.id})`)
    : name;

  const shortUniqueName = isDuplicateFullName && phoneLast4
    ? `${name}(${phoneLast4.slice(-2)})`
    : name;

  return { avatarText, uniqueName, shortUniqueName, isDuplicateFullName };
}

export function timeToMin(timeStr) {
  if (!timeStr || !timeStr.includes(':')) return 0;
  const [h, m] = timeStr.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function minToTime(mins) {
  const m = ((mins % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

export function calcStayHours(startStr, endStr) {
  let s = timeToMin(startStr);
  let e = timeToMin(endStr);
  if (e <= s) e += 1440;
  return (e - s) / 60;
}

export function calcLegalBreakMin(stayHours) {
  if (stayHours >= 8) return 60;
  if (stayHours >= 4) return 30;
  return 0;
}

export function fmtWon(num) {
  return Math.round(num || 0).toLocaleString('ko-KR') + '원';
}

export function getTaxLabel(taxType) {
  if (taxType === '4ins') return '4대보험';
  if (taxType === '3.3') return '3.3% 사업소득';
  if (taxType === 'daily') return '일용근로소득';
  return '미적용';
}

export function getEmpColor(emp) {
  return EMP_COLORS[(emp.colorIdx || 0) % EMP_COLORS.length];
}

export function getWeekKey(dateStr) {
  const d = new Date(dateStr + 'T00:00:00');
  const day = d.getDay();
  const diffToMon = (day === 0 ? -6 : 1 - day);
  const mon = new Date(d);
  mon.setDate(d.getDate() + diffToMon);
  return `${mon.getFullYear()}-${String(mon.getMonth() + 1).padStart(2, '0')}-${String(mon.getDate()).padStart(2, '0')}`;
}

export function calcDistanceMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

/**
 * 한국 휴대폰(010-0000-0000) 및 일반 지역번호 자동 하이픈 포맷팅
 */
export function formatKoreanPhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '').slice(0, 11);
  if (!digits) return '';

  // 서울 지역번호 (02)
  if (digits.startsWith('02')) {
    if (digits.length <= 2) return digits;
    if (digits.length <= 5) return `${digits.slice(0, 2)}-${digits.slice(2)}`;
    if (digits.length <= 9) return `${digits.slice(0, 2)}-${digits.slice(2, 5)}-${digits.slice(5)}`;
    return `${digits.slice(0, 2)}-${digits.slice(2, 6)}-${digits.slice(6, 10)}`;
  }

  // 휴대폰 010 번호 (3-4-4)
  if (digits.startsWith('010')) {
    if (digits.length <= 3) return digits;
    if (digits.length <= 7) return `${digits.slice(0, 3)}-${digits.slice(3)}`;
    return `${digits.slice(0, 3)}-${digits.slice(3, 7)}-${digits.slice(7, 11)}`;
  }

  // 기타 휴대폰(011 등) 및 지역번호(031 등)
  if (digits.length <= 3) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 3)}-${digits.slice(3)}`;
  if (digits.length <= 10) return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
  return `${digits.slice(0, 3)}-${digits.slice(3, 7)}-${digits.slice(7, 11)}`;
}

/**
 * input 요소의 oninput 핸들러용 자동 하이픈 변환 함수
 */
export function formatPhoneInput(inputEl) {
  if (!inputEl) return;
  inputEl.value = formatKoreanPhone(inputEl.value);
}

/**
 * 기기 로컬 시간대 기준 오늘 날짜('YYYY-MM-DD') 반환
 */
export function getTodayLocalStr(dateObj = new Date()) {
  const d = dateObj instanceof Date ? dateObj : new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * 기기 로컬 시간대 기준 현재 시각('HH:MM') 반환
 */
export function getCurrentTimeStr(dateObj = new Date()) {
  const d = dateObj instanceof Date ? dateObj : new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/**
 * 기기 로컬 시간대 기준 현재 시각('HH:MM:SS') 반환
 */
export function getCurrentTimeWithSecStr(dateObj = new Date()) {
  const d = dateObj instanceof Date ? dateObj : new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
}

/**
 * 'YYYY-MM-DD' -> '12/14(월)' 형식 반환
 */
export function formatKoreanDateLabel(dateStr) {
  if (!dateStr || !dateStr.includes('-')) return '';
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  const dayNames = ['일', '월', '화', '수', '목', '금', '토'];
  return `${String(m).padStart(2, '0')}/${String(d).padStart(2, '0')}(${dayNames[dt.getDay()]})`;
}

/**
 * 'YYYY-MM-DD' + 'HH:MM(:SS)' -> '12/14(월) 22:00:00' 형식 반환
 */
export function formatKoreanDateTimeLabel(dateStr, timeStr = '') {
  const datePart = formatKoreanDateLabel(dateStr);
  if (!timeStr || !timeStr.includes(':')) return datePart;
  const parts = timeStr.split(':');
  const hh = String(parts[0] || '00').padStart(2, '0');
  const mm = String(parts[1] || '00').padStart(2, '0');
  const ss = String(parts[2] !== undefined ? parts[2] : '00').padStart(2, '0');
  return `${datePart} ${hh}:${mm}:${ss}`.trim();
}