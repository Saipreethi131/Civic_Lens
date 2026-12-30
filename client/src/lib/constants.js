import { Construction, Droplets, Lightbulb, Trash2, Waves, CircleHelp } from 'lucide-react';

export const CATEGORIES = ['pothole', 'garbage', 'streetlight', 'drainage', 'water', 'other'];
export const SEVERITIES = ['low', 'medium', 'high', 'critical'];

export const CATEGORY_LABEL = {
  pothole: 'Pothole',
  garbage: 'Garbage',
  streetlight: 'Street light',
  drainage: 'Drainage',
  water: 'Water supply',
  other: 'Other',
};
export const CATEGORY_ICON = {
  pothole: Construction,
  garbage: Trash2,
  streetlight: Lightbulb,
  drainage: Waves,
  water: Droplets,
  other: CircleHelp,
};

export const DEPARTMENT_LIST = [
  'Roads & Transport',
  'Sanitation',
  'Electrical',
  'Drainage & Sewerage',
  'Water Supply',
  'General Administration',
];

export const SEVERITY_RANK = { critical: 0, high: 1, medium: 2, low: 3 };

/** Most urgent first: open before closed, overdue first, then severity, supporters, earliest due date. */
export function byUrgency(a, b) {
  const now = Date.now();
  const open = (r) => (OPEN.includes(r.status) ? 0 : 1);
  const late = (r) => (OPEN.includes(r.status) && new Date(r.dueAt).getTime() < now ? 0 : 1);
  return (
    open(a) - open(b) ||
    late(a) - late(b) ||
    SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
    b.supporters - a.supporters ||
    new Date(a.dueAt) - new Date(b.dueAt)
  );
}

export const SEVERITY_LABEL = { low: 'Low', medium: 'Medium', high: 'High', critical: 'Critical' };

export const STATUS_LABEL = {
  reported: 'Reported',
  assigned: 'Assigned',
  in_progress: 'In progress',
  resolved: 'Fixed, awaiting your check',
  closed: 'Closed',
  rejected: 'Rejected',
};
// Road-sign palette: yellow = waiting, blue = in progress, green = fixed, red = rejected.
export const STATUS_COLOR = {
  reported: '#F7B801',
  assigned: '#F7B801',
  in_progress: '#1F6FB2',
  resolved: '#1D7A4C',
  closed: '#1D7A4C',
  rejected: '#B3261E',
};
export const statusTone = (status) =>
  ({ reported: 'waiting', assigned: 'waiting', in_progress: 'progress', resolved: 'fixed', closed: 'fixed', rejected: 'rejected' })[
    status
  ] ?? 'waiting';

export function timeAgo(d, now = Date.now()) {
  const mins = Math.max(0, Math.round((now - new Date(d).getTime()) / 60000));
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days} ${days === 1 ? 'day' : 'days'} ago`;
  return new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

export const OPEN = ['reported', 'assigned', 'in_progress'];
export const FIXED = ['resolved', 'closed'];

export const fmtDate = (d) =>
  new Date(d).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
export const fmtDay = (d) => new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
