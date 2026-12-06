// Calendar dates as ISO strings (YYYY-MM-DD). Activities happen on whole days, so no time zones are involved: a date
// means the same day everywhere. Arithmetic uses UTC to avoid daylight saving time shifts.

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

/** True for a real calendar date in ISO format between years 1900 and 2200. */
export function isIsoDate(value) {
  if (typeof value !== 'string') return false;
  const m = ISO.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return y >= 1900 && y <= 2200 && mo >= 1 && mo <= 12 && d >= 1 && d <= daysInMonth(y, mo);
}

export function parts(iso) {
  return { year: Number(iso.slice(0, 4)), month: Number(iso.slice(5, 7)), day: Number(iso.slice(8, 10)) };
}

export function toIso(year, month, day) {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function isLeapYear(year) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year, month) {
  return [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
}

export function daysInYear(year) {
  return isLeapYear(year) ? 366 : 365;
}

/** 1 for 1 January. */
export function dayOfYear(iso) {
  const { year, month, day } = parts(iso);
  return (Date.UTC(year, month - 1, day) - Date.UTC(year, 0, 1)) / 86_400_000 + 1;
}

export function addDays(iso, days) {
  const { year, month, day } = parts(iso);
  const d = new Date(Date.UTC(year, month - 1, day + days));
  return toIso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/** Days from a to b (positive when b is later). */
export function daysBetween(a, b) {
  const pa = parts(a);
  const pb = parts(b);
  return (Date.UTC(pb.year, pb.month - 1, pb.day) - Date.UTC(pa.year, pa.month - 1, pa.day)) / 86_400_000;
}

/** 0 = Monday … 6 = Sunday. */
export function weekday(iso) {
  const { year, month, day } = parts(iso);
  return (new Date(Date.UTC(year, month - 1, day)).getUTCDay() + 6) % 7;
}

/** Today's date on this device. */
export function today(now = new Date()) {
  return toIso(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

/** The quarter (1–4) of a month (1–12). */
export function quarterOf(month) {
  return Math.floor((month - 1) / 3) + 1;
}
