import { format, isValid, parse, startOfDay, addDays, differenceInCalendarDays } from 'date-fns';

export const ISO = 'yyyy-MM-dd';
export const DISPLAY = 'dd MMM yyyy';

/** Parse a stored 'YYYY-MM-DD' string as a LOCAL date at midnight. Returns null if invalid. */
export function parseDate(str) {
  if (!str || typeof str !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(str)) return null;
  const d = parse(str, ISO, new Date());
  return isValid(d) ? startOfDay(d) : null;
}

export function toISODate(date) {
  return format(date, ISO);
}

export function isValidISODate(str) {
  return parseDate(str) !== null;
}

/** Today as a local date at midnight. */
export function today(now = new Date()) {
  return startOfDay(now);
}

export function todayStr(now = new Date()) {
  return toISODate(today(now));
}

export function addDaysStr(n, now = new Date()) {
  return toISODate(addDays(today(now), n));
}

/** '2026-11-25' -> '25 Nov 2026'. Returns '—' for empty / invalid. */
export function formatDisplay(str) {
  const d = parseDate(str);
  return d ? format(d, DISPLAY) : '—';
}

export function formatMonthYear(str) {
  const d = parseDate(str);
  return d ? format(d, 'MMMM yyyy') : '';
}

// ----- Partial dates (day + month, year optional), e.g. birthdays -----
// Stored as 'YYYY-MM-DD', or '--MM-DD' when the year is unknown (ISO 8601 style).

export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Days in a month; with no year, February allows 29 (a 29 Feb birthday). */
export function daysInMonth(month, year) {
  if (month === 2) return !year || (year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)) ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

/** 'YYYY-MM-DD' | '--MM-DD' -> { year (or null), month 1-12, day }, or null if invalid. */
export function parsePartialDate(str) {
  const m = typeof str === 'string' && /^(\d{4}|--)-?(\d{2})-(\d{2})$/.exec(str);
  if (!m) return null;
  const year = m[1] === '--' ? null : Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(month, year)) return null;
  return { year, month, day };
}

export function toPartialDate({ year, month, day }) {
  const p = (n) => String(n).padStart(2, '0');
  return `${year ? String(year).padStart(4, '0') : '-'}-${p(month)}-${p(day)}`;
}

export function isValidPartialDate(str) {
  return parsePartialDate(str) !== null;
}

/** '1990-08-15' -> '15 Aug 1990', '--08-15' -> '15 Aug'. */
export function formatPartialDate(str) {
  const p = parsePartialDate(str);
  if (!p) return '—';
  return `${String(p.day).padStart(2, '0')} ${MONTH_NAMES[p.month - 1].slice(0, 3)}${p.year ? ` ${p.year}` : ''}`;
}

/**
 * Next time this day + month comes round, today included, as 'YYYY-MM-DD'.
 * 29 Feb falls on 28 Feb in non-leap years.
 */
export function nextAnnualDate(str, now = new Date()) {
  const p = parsePartialDate(str);
  if (!p) return null;
  const t = today(now);
  for (const y of [t.getFullYear(), t.getFullYear() + 1]) {
    const d = new Date(y, p.month - 1, Math.min(p.day, daysInMonth(p.month, y)));
    if (d >= t) return toISODate(d);
  }
  return null;
}

/** Age reached on the given 'YYYY-MM-DD' date, or null when the birth year is unknown. */
export function ageOn(partialStr, onStr) {
  const p = parsePartialDate(partialStr);
  const on = parseDate(onStr);
  if (!p?.year || !on) return null;
  return on.getFullYear() - p.year;
}

export function daysBetween(fromStr, toStr) {
  const a = parseDate(fromStr);
  const b = parseDate(toStr);
  if (!a || !b) return null;
  return differenceInCalendarDays(b, a);
}
