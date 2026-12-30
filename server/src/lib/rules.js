export const CATEGORIES = ['pothole', 'garbage', 'streetlight', 'drainage', 'water', 'other'];
export const SEVERITIES = ['low', 'medium', 'high', 'critical'];
export const STATUSES = ['reported', 'acknowledged', 'in_progress', 'resolved', 'closed', 'rejected'];

// Statuses that count as "open" for duplicate detection.
export const OPEN_STATUSES = ['reported', 'acknowledged', 'in_progress'];

export const DUPLICATE_RADIUS_M = 60;

export const DEPARTMENTS = {
  pothole: 'Roads & Transport',
  garbage: 'Sanitation',
  streetlight: 'Electrical',
  drainage: 'Drainage & Sewerage',
  water: 'Water Supply',
  other: 'General Administration',
};

// Base hours to resolve by category, scaled by severity.
const BASE_HOURS = { pothole: 96, garbage: 48, streetlight: 72, drainage: 72, water: 48, other: 120 };
const SEVERITY_FACTOR = { low: 2, medium: 1, high: 0.5, critical: 0.25 };

export function departmentFor(category) {
  return DEPARTMENTS[category];
}

export function dueAtFor(category, severity, from = new Date()) {
  const hours = BASE_HOURS[category] * SEVERITY_FACTOR[severity];
  return new Date(from.getTime() + hours * 3600 * 1000);
}

// Official-driven transitions. resolved -> closed / in_progress are citizen-driven.
export const OFFICIAL_TRANSITIONS = {
  reported: ['acknowledged', 'rejected'],
  acknowledged: ['in_progress', 'rejected'],
  in_progress: ['resolved', 'rejected'],
};
