import { useMemo, useState } from 'react';
import { AlertTriangle, BellRing, Save } from 'lucide-react';
import Modal, { CloseButton } from './Modal';
import { CategoryIcon } from './Icon';
import { Button, inputCls } from './ui';
import { getCategory, getColor, CATEGORIES, reminderRuleText } from '../config/categories';
import { computeReminderDate } from '../utils/reminders';
import {
  formatDisplay, isValidISODate, todayStr, daysBetween, MONTH_NAMES, isValidPartialDate, nextAnnualDate, formatPartialDate,
} from '../utils/dates';
import { normalizeKey, normalizeUpper } from '../utils/mask';

const OTHER = '__other__';

/** Error text for a 'partialDate' value ('YYYY-MM-DD' or '--MM-DD'), or null if it's fine. */
function partialDateError(v) {
  const [, y, mm, dd] = /^(\d*|-)-(\d{2})-(\d{2})$/.exec(v) || [];
  if (!mm) return 'Please choose a day and a month.';
  const year = y === '-' ? '' : y;
  if (year && !/^\d{4}$/.test(year)) return 'Year must have 4 digits, e.g. 1990. Leave it empty if you don’t know it.';
  if (year && (Number(year) < 1900 || Number(year) > new Date().getFullYear())) return `Year must be between 1900 and ${new Date().getFullYear()}.`;
  if (!isValidPartialDate(v)) return `${MONTH_NAMES[Number(mm) - 1]}${year ? ` ${year}` : ''} doesn’t have a day ${Number(dd)}.`;
  return null;
}

export function validateValues(category, values) {
  const errors = {};
  for (const f of category.fields) {
    const v = String(values[f.key] ?? '').trim();
    if (f.required && !v) errors[f.key] = f.type === 'partialDate' ? 'Please choose a day and a month.' : `${f.label} is required.`;
    else if (v && f.type === 'date' && !isValidISODate(v)) errors[f.key] = 'Please enter a valid date.';
    else if (v && f.type === 'partialDate') {
      const err = partialDateError(v);
      if (err) errors[f.key] = err;
    }
  }
  if (category.reminder.type === 'custom') {
    const rKey = category.reminder.field;
    const eKey = category.fields.find((f) => f.isExpiry).key;
    if (!errors[rKey] && !errors[eKey] && values[rKey] && values[eKey] && values[rKey] > values[eKey]) {
      errors[rKey] = `Reminder Date must be on or before the ${category.fields.find((f) => f.isExpiry).label}.`;
    }
  }
  return errors;
}

/** Other items in the same category with the same identifying number. */
export function findDuplicates(category, values, items, excludeId) {
  const keys = category.fields.filter((f) => f.duplicateKey).map((f) => f.key);
  const hits = [];
  for (const other of items) {
    if (other.categoryId !== category.id || other.id === excludeId) continue;
    for (const k of keys) {
      const a = normalizeKey(values[k]);
      if (a && a === normalizeKey(other.values?.[k])) {
        hits.push({ item: other, field: category.fields.find((f) => f.key === k) });
        break;
      }
    }
  }
  return hits;
}

/** Vehicle numbers saved in any category with a `vehicle` field -> latest make/model. */
function vehicleSuggestions(items, excludeId) {
  const vehicleCats = new Set(CATEGORIES.filter((c) => c.fields.some((f) => f.vehicle)).map((c) => c.id));
  const map = new Map();
  [...items]
    .filter((i) => vehicleCats.has(i.categoryId) && i.id !== excludeId && i.values?.vehicleNumber)
    .sort((a, b) => (a.updatedAt || '').localeCompare(b.updatedAt || ''))
    .forEach((i) => map.set(normalizeKey(i.values.vehicleNumber), { number: i.values.vehicleNumber, makeModel: i.values.makeModel || '' }));
  return [...map.values()];
}

export default function ItemFormModal({ categoryId, item, allItems, onSave, onClose }) {
  const category = getCategory(categoryId);
  const c = getColor(category);
  const isEdit = !!item;
  const [values, setValues] = useState(() => ({ ...(item?.values || {}) }));
  const [touched, setTouched] = useState({});
  const [submitted, setSubmitted] = useState(false);
  const [autoFilled, setAutoFilled] = useState(null);
  // Select fields where "Others" is chosen and the user types their own name.
  const [otherMode, setOtherMode] = useState(() =>
    Object.fromEntries(category.fields.filter((f) => f.type === 'select' && f.allowOther).map((f) => [f.key, !!values[f.key] && !f.options.includes(values[f.key])])),
  );

  const errors = useMemo(() => validateValues(category, values), [category, values]);
  const suggestions = useMemo(() => vehicleSuggestions(allItems, item?.id), [allItems, item?.id]);
  const duplicates = useMemo(() => findDuplicates(category, values, allItems, item?.id), [category, values, allItems, item?.id]);

  const expiryField = category.fields.find((f) => f.isExpiry);
  // Yearly items (birthdays) have no expiry field: their "expiry" is the next occurrence.
  const expiry = category.annual ? nextAnnualDate(values[category.annual]) : values[expiryField.key];
  const reminderDate = computeReminderDate(category, values);
  const today = todayStr();
  const expiryPast = isValidISODate(expiry) && expiry < today;

  const setValue = (key, v) => {
    const next = { ...values, [key]: v };
    const field = category.fields.find((f) => f.key === key);
    // Vehicle autocomplete: picking/typing a known number fills Make – Model
    // (unless the user already typed their own Make – Model).
    if (field?.vehicle && category.fields.some((f) => f.key === 'makeModel')) {
      const hit = suggestions.find((s) => normalizeKey(s.number) === normalizeKey(v));
      if (hit && hit.makeModel && (!values.makeModel || values.makeModel === autoFilled)) {
        next.makeModel = hit.makeModel;
        setAutoFilled(hit.makeModel);
      }
    }
    setValues(next);
  };

  const submit = (e) => {
    e.preventDefault();
    setSubmitted(true);
    if (Object.keys(errors).length) {
      const firstKey = category.fields.find((f) => errors[f.key])?.key;
      document.getElementById(`field-${firstKey}${otherMode[firstKey] ? '-other' : ''}`)?.focus();
      return;
    }
    onSave(values);
  };

  const reminderPreview = () => {
    if (!reminderDate || !isValidISODate(expiry)) return null;
    const rule =
      category.reminder.type === 'custom'
        ? (() => {
            const n = daysBetween(reminderDate, expiry);
            return n === 0 ? 'on the expiry date' : `${n} day${n === 1 ? '' : 's'} before expiry`;
          })()
        : reminderRuleText(category);
    const past = reminderDate <= today && !expiryPast;
    if (category.annual) {
      return (
        <p className="mt-2 flex items-start gap-1.5 text-sm text-slate-600 dark:text-slate-300" aria-live="polite">
          <BellRing className={`mt-0.5 h-4 w-4 flex-none ${c.text}`} aria-hidden="true" />
          <span>
            Next birthday <strong className="text-slate-900 dark:text-white">{formatDisplay(expiry)}</strong>. We&apos;ll remind you on the dashboard from{' '}
            <strong className="text-slate-900 dark:text-white">{formatDisplay(reminderDate)}</strong> ({rule}), every year.
            {past && ' That’s already here, so it will show in Needs attention.'}
          </span>
        </p>
      );
    }
    return (
      <p className="mt-2 flex items-start gap-1.5 text-sm text-slate-600 dark:text-slate-300" aria-live="polite">
        <BellRing className={`mt-0.5 h-4 w-4 flex-none ${c.text}`} aria-hidden="true" />
        <span>
          We&apos;ll remind you on <strong className="text-slate-900 dark:text-white">{formatDisplay(reminderDate)}</strong> ({rule})
          {past && '. That’s already here, so it will show as Expiring soon.'}
        </span>
      </p>
    );
  };

  const titleText = `${isEdit ? 'Edit' : 'Add'} ${category.label}`;

  return (
    <Modal onClose={onClose} size="md" labelledBy="item-form-title">
      <div className={`relative bg-gradient-to-br ${c.gradient} px-5 py-4 text-white`}>
        <div className="flex items-center gap-3 pr-10">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/20 ring-1 ring-white/30">
            <CategoryIcon name={category.icon} className="h-6 w-6" />
          </span>
          <div>
            <h2 id="item-form-title" className="text-lg font-bold">
              {titleText}
            </h2>
            <p className="text-sm text-white/85">Reminder {reminderRuleText(category)}</p>
          </div>
        </div>
        <CloseButton onClick={onClose} className="!absolute right-3 top-3 !m-0 text-white hover:bg-white/20 hover:text-white dark:text-white dark:hover:bg-white/20" />
      </div>

      <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-5">
          {category.fields.map((f, idx) => {
            const id = `field-${f.key}`;
            const showErr = (submitted || touched[f.key]) && errors[f.key];
            const hasPreview = category.annual ? f.key === category.annual : category.reminder.type === 'custom' ? f.isReminder : f.isExpiry;
            const describedBy = [showErr ? `${id}-error` : null, f.isReminder ? `${id}-hint` : null, hasPreview ? `${id}-preview` : null].filter(Boolean).join(' ') || undefined;
            const common = {
              id,
              name: f.key,
              value: values[f.key] || '',
              required: f.required,
              'aria-invalid': showErr ? true : undefined,
              'aria-describedby': describedBy,
              onBlur: () => {
                setTouched((t) => ({ ...t, [f.key]: true }));
                if (f.uppercase && values[f.key]) setValue(f.key, normalizeUpper(values[f.key]));
              },
              className: `${inputCls} mt-1.5 ${showErr ? '!ring-red-500' : ''}`,
              'data-autofocus': idx === 0 ? true : undefined,
            };
            return (
              <div key={f.key}>
                <label htmlFor={id} className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                  {f.label}
                  {f.required ? (
                    <span className="text-red-600" aria-hidden="true">
                      {' '}
                      *
                    </span>
                  ) : (
                    <span className="font-normal text-slate-400"> (optional)</span>
                  )}
                </label>
                {f.type === 'textarea' ? (
                  <textarea {...common} rows={2} onChange={(e) => setValue(f.key, e.target.value)} placeholder={f.placeholder} />
                ) : f.type === 'select' ? (
                  <>
                    <select
                      {...common}
                      value={otherMode[f.key] ? OTHER : values[f.key] || ''}
                      onChange={(e) => {
                        const v = e.target.value;
                        const isOther = v === OTHER;
                        setOtherMode((m) => ({ ...m, [f.key]: isOther }));
                        setValue(f.key, isOther ? '' : v);
                        if (isOther) setTimeout(() => document.getElementById(`${id}-other`)?.focus(), 0);
                      }}
                    >
                      <option value="">Select {f.label.toLowerCase()}…</option>
                      {f.options.map((o) => (
                        <option key={o} value={o}>
                          {o}
                        </option>
                      ))}
                      {f.allowOther && <option value={OTHER}>Others</option>}
                    </select>
                    {otherMode[f.key] && (
                      <input
                        id={`${id}-other`}
                        type="text"
                        autoComplete="off"
                        aria-label={`${f.label} name`}
                        aria-invalid={showErr ? true : undefined}
                        value={values[f.key] || ''}
                        onChange={(e) => setValue(f.key, e.target.value)}
                        onBlur={() => setTouched((t) => ({ ...t, [f.key]: true }))}
                        placeholder={`Type the ${f.label.toLowerCase()} name`}
                        className={`${inputCls} mt-2 ${showErr ? '!ring-red-500' : ''}`}
                      />
                    )}
                  </>
                ) : f.type === 'partialDate' ? (
                  <PartialDateInput
                    id={id}
                    label={f.label}
                    value={values[f.key] || ''}
                    invalid={!!showErr}
                    describedBy={describedBy}
                    autoFocus={idx === 0}
                    onChange={(v) => setValue(f.key, v)}
                    onBlur={() => setTouched((t) => ({ ...t, [f.key]: true }))}
                  />
                ) : f.type === 'date' ? (
                  <input {...common} type="date" onChange={(e) => setValue(f.key, e.target.value)} />
                ) : (
                  <>
                    <input
                      {...common}
                      type="text"
                      autoComplete="off"
                      placeholder={f.placeholder}
                      list={f.vehicle && suggestions.length ? 'vehicle-suggestions' : undefined}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setValue(f.key, f.uppercase ? raw.toUpperCase().replace(/^\s+/, '').replace(/\s{2,}/g, ' ') : raw);
                      }}
                      className={`${common.className} ${f.uppercase ? 'uppercase placeholder:normal-case' : ''}`}
                    />
                    {f.vehicle && suggestions.length > 0 && (
                      <datalist id="vehicle-suggestions">
                        {suggestions.map((s) => (
                          <option key={s.number} value={s.number}>
                            {s.makeModel}
                          </option>
                        ))}
                      </datalist>
                    )}
                  </>
                )}
                {showErr && (
                  <p id={`${id}-error`} className="mt-1 text-sm font-medium text-red-600 dark:text-red-400">
                    {errors[f.key]}
                  </p>
                )}
                {f.isReminder && (
                  <p id={`${id}-hint`} className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Must be on or before the expiry date.
                  </p>
                )}
                {hasPreview && <div id={`${id}-preview`}>{reminderPreview()}</div>}
              </div>
            );
          })}

          {(expiryPast || duplicates.length > 0) && (
            <div className="space-y-2" aria-live="polite">
              {expiryPast && (
                <Warning>
                  This {expiryField.label.toLowerCase()} is already in the past ({formatDisplay(expiry)}). You can still save it; it will show as <strong>Expired</strong>.
                </Warning>
              )}
              {duplicates.map((d) =>
                category.annual ? (
                  <Warning key={d.item.id}>
                    You already have a birthday saved for {d.item.values[category.titleField]} ({formatPartialDate(d.item.values[category.annual])}). Saving will add another one.
                  </Warning>
                ) : (
                  <Warning key={d.item.id}>
                    You already have a {category.label} with this {d.field.label} ({d.item.values[category.titleField]}, expires {formatDisplay(d.item.values[expiryField.key])}). Saving will add another one.
                  </Warning>
                ),
              )}
            </div>
          )}
          <p className="text-xs text-slate-500 dark:text-slate-400">
            <span className="text-red-600" aria-hidden="true">
              *
            </span>{' '}
            Required field. Press Enter to save, Esc to cancel.
          </p>
        </div>

        <div className="flex flex-col-reverse gap-2 border-t border-slate-100 bg-slate-50/80 px-5 py-4 sm:flex-row sm:justify-end dark:border-slate-800 dark:bg-slate-900">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <button type="submit" className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl px-5 text-sm font-semibold text-white shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 ${c.solid}`}>
            <Save className="h-4 w-4" aria-hidden="true" />
            {isEdit ? 'Save changes' : `Save ${category.label}`}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** Split a stored partial date into its form parts ({ day, month, year } as strings). */
function splitPartialDate(v) {
  const [, y, mm, dd] = /^(\d*|-)-(\d{2})-(\d{2})$/.exec(v || '') || [];
  if (!mm) return { day: '', month: '', year: '' };
  return { day: String(Number(dd)), month: String(Number(mm)), year: y === '-' ? '' : y };
}

/**
 * Day + Month (required) and Year (optional). Reports 'YYYY-MM-DD', '--MM-DD'
 * without a year, or '' until both day and month are chosen.
 */
function PartialDateInput({ id, label, value, invalid, describedBy, autoFocus, onChange, onBlur }) {
  const [parts, setParts] = useState(() => splitPartialDate(value));
  const update = (patch) => {
    const next = { ...parts, ...patch };
    setParts(next);
    const p2 = (n) => String(n).padStart(2, '0');
    onChange(next.day && next.month ? `${next.year || '-'}-${p2(next.month)}-${p2(next.day)}` : '');
  };
  const cls = `${inputCls} ${invalid ? '!ring-red-500' : ''}`;
  const aria = { 'aria-invalid': invalid || undefined, 'aria-describedby': describedBy };
  return (
    // Counts as "touched" only once focus leaves all three inputs.
    <div className="mt-1.5 grid grid-cols-[5rem_1fr_6.5rem] gap-2" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && onBlur()}>
      <select id={id} {...aria} aria-label={`${label}: day`} value={parts.day} onChange={(e) => update({ day: e.target.value })} className={cls} data-autofocus={autoFocus || undefined}>
        <option value="">Day</option>
        {Array.from({ length: 31 }, (_, n) => (
          <option key={n + 1} value={String(n + 1)}>
            {n + 1}
          </option>
        ))}
      </select>
      <select id={`${id}-month`} {...aria} aria-label={`${label}: month`} value={parts.month} onChange={(e) => update({ month: e.target.value })} className={cls}>
        <option value="">Month</option>
        {MONTH_NAMES.map((m, n) => (
          <option key={m} value={String(n + 1)}>
            {m}
          </option>
        ))}
      </select>
      <input
        id={`${id}-year`}
        {...aria}
        aria-label={`${label}: year (optional)`}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        maxLength={4}
        placeholder="Year"
        value={parts.year}
        onChange={(e) => update({ year: e.target.value.replace(/\D/g, '').slice(0, 4) })}
        className={cls}
      />
      <p className="col-span-3 -mt-1 text-xs text-slate-500 dark:text-slate-400">Year is optional. Leave it empty if you don&apos;t know it.</p>
    </div>
  );
}

function Warning({ children }) {
  return (
    <div className="flex gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-200 dark:ring-amber-500/30">
      <AlertTriangle className="mt-0.5 h-4 w-4 flex-none" aria-hidden="true" />
      <p>{children}</p>
    </div>
  );
}
