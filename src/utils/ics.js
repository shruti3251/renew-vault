/**
 * Minimal RFC 5545 (iCalendar) generator, no library.
 * Each item produces two all-day events (reminder date + expiry date), each
 * with a VALARM using an ABSOLUTE trigger at 09:00 local time (converted to
 * UTC, as RFC 5545 requires for DATE-TIME triggers). No "-P1M" durations.
 */
import { addDays } from 'date-fns';
import { parseDate, formatDisplay, parsePartialDate, formatPartialDate } from './dates';
import { downloadFile, safeFilename } from './download';

const CRLF = '\r\n';

function escapeText(str) {
  return String(str ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

/** Fold lines longer than 75 octets (UTF-8 aware). */
function fold(line) {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const out = [];
  let current = '';
  let bytes = 0;
  for (const ch of line) {
    const len = enc.encode(ch).length;
    const limit = out.length === 0 ? 75 : 74; // continuation lines start with a space
    if (bytes + len > limit) {
      out.push(current);
      current = ch;
      bytes = len;
    } else {
      current += ch;
      bytes += len;
    }
  }
  out.push(current);
  return out.join(CRLF + ' ');
}

const pad = (n) => String(n).padStart(2, '0');

function icsDate(date) {
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`;
}

function icsUtcDateTime(date) {
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`
  );
}

function buildEvent({ uid, date, summary, description }) {
  const nineAm = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 9, 0, 0);
  return [
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${icsUtcDateTime(new Date())}`,
    `DTSTART;VALUE=DATE:${icsDate(date)}`,
    `DTEND;VALUE=DATE:${icsDate(addDays(date, 1))}`,
    `SUMMARY:${escapeText(summary)}`,
    `DESCRIPTION:${escapeText(description)}`,
    'TRANSP:TRANSPARENT',
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${escapeText(summary)}`,
    `TRIGGER;VALUE=DATE-TIME:${icsUtcDateTime(nineAm)}`,
    'END:VALARM',
    'END:VEVENT',
  ];
}

/**
 * Yearly items (birthdays): one all-day event that repeats every year, with an
 * alarm at 09:00 local time N days before. A relative day trigger is fine here
 * (the "no -P1M" rule above is about month lengths). 29 Feb repeats on the last
 * day of February, so it still shows in non-leap years.
 */
function buildAnnualEvent(item) {
  const date = parseDate(item.expiry);
  const born = parsePartialDate(item.values?.[item.category.annual]);
  if (!date || !born) return [];
  const daysBefore = item.category.reminder.type === 'days' ? item.category.reminder.value : 0;
  const trigger = daysBefore > 0 ? `-P${daysBefore - 1}DT15H` : 'PT9H';
  const rrule = born.month === 2 && born.day === 29 ? 'RRULE:FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=-1' : 'RRULE:FREQ=YEARLY';
  const summary = `🎂 ${item.title}'s birthday`;
  const details = [`Birthday: ${formatPartialDate(item.values[item.category.annual])}`, item.values.relation, item.values.remarks].filter(Boolean).join('\n');
  return [
    'BEGIN:VEVENT',
    `UID:${item.id}-birthday@renewalvault`,
    `DTSTAMP:${icsUtcDateTime(new Date())}`,
    `DTSTART;VALUE=DATE:${icsDate(date)}`,
    `DTEND;VALUE=DATE:${icsDate(addDays(date, 1))}`,
    rrule,
    `SUMMARY:${escapeText(summary)}`,
    `DESCRIPTION:${escapeText(details)}`,
    'TRANSP:TRANSPARENT',
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${escapeText(summary)}`,
    `TRIGGER;RELATED=START:${trigger}`,
    'END:VALARM',
    'END:VEVENT',
  ];
}

/** @param item an enriched item (see enrichItem) */
export function buildICS(item) {
  const label = item.category?.label || 'Document';
  const name = item.title;
  const expiry = parseDate(item.expiry);
  const reminder = parseDate(item.reminderDate);
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//RenewalVault//Reminders//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  if (item.category?.annual) {
    lines.push(...buildAnnualEvent(item), 'END:VCALENDAR');
    return lines.map(fold).join(CRLF) + CRLF;
  }

  const details = (item.category?.fields || [])
    .filter((f) => !f.sensitive && item.values?.[f.key] && f.type !== 'date')
    .map((f) => `${f.label}: ${item.values[f.key]}`)
    .join('\n');

  if (reminder && expiry && reminder.getTime() !== expiry.getTime()) {
    lines.push(
      ...buildEvent({
        uid: `${item.id}-reminder@renewalvault`,
        date: reminder,
        summary: `Renew soon: ${label} – ${name}, expires ${formatDisplay(item.expiry)}`,
        description: `${label} expires on ${formatDisplay(item.expiry)}.\n${details}`,
      }),
    );
  }
  if (expiry) {
    lines.push(
      ...buildEvent({
        uid: `${item.id}-expiry@renewalvault`,
        date: expiry,
        summary: `${label} expires today – ${name}`,
        description: `${label} expires today.\n${details}`,
      }),
    );
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join(CRLF) + CRLF;
}

export function downloadICS(item) {
  const filename = `${safeFilename(item.category?.label)}-${safeFilename(item.title)}.ics`;
  downloadFile(filename, buildICS(item), 'text/calendar;charset=utf-8');
}
