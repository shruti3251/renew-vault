import { CheckCircle2, AlertTriangle, XCircle, HelpCircle, Cake } from 'lucide-react';
import { STATUS_META } from '../utils/reminders';

const ICON = { active: CheckCircle2, soon: AlertTriangle, expired: XCircle, unknown: HelpCircle };
// Yearly items (birthdays) never expire, so they get friendlier labels.
const ANNUAL_LABEL = { active: 'Reminder set', soon: 'Birthday soon' };
// Solid chips for tinted cards (e.g. the dashboard's Needs attention), where the soft ones blend in.
const SOLID = { soon: 'bg-amber-500 text-white', expired: 'bg-red-600 text-white' };

/** Status is always shown as colour + icon + text, never colour alone. */
export default function StatusChip({ status, category, solid = false, className = '' }) {
  const meta = STATUS_META[status] || STATUS_META.unknown;
  // An upcoming birthday is pink with a cake, so it stands apart from amber "Expiring soon".
  const bday = category?.annual && status === 'soon';
  const Icon = bday ? Cake : ICON[status] || HelpCircle;
  const chip = bday ? 'bg-pink-500 text-white dark:bg-pink-500 dark:text-white' : (solid && SOLID[status]) || meta.chip;
  return (
    <span className={`inline-flex flex-none items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${chip} ${className}`}>
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      {(category?.annual && ANNUAL_LABEL[status]) || meta.label}
    </span>
  );
}
