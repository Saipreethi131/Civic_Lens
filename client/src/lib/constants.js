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
export const STATUS_COLOR = {
  reported: '#d97706',
  assigned: '#2563eb',
  in_progress: '#0891b2',
  resolved: '#16a34a',
  closed: '#475569',
  rejected: '#dc2626',
};

export const OPEN = ['reported', 'assigned', 'in_progress'];
export const FIXED = ['resolved', 'closed'];

export const fmtDate = (d) =>
  new Date(d).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
export const fmtDay = (d) => new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
