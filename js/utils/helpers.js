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