export const CATEGORIES = ['pothole', 'garbage', 'streetlight', 'drainage', 'water', 'other'];
export const SEVERITIES = ['low', 'medium', 'high', 'critical'];
export const STATUSES = ['reported', 'assigned', 'in_progress', 'resolved', 'closed', 'rejected'];
export const ROLES = ['officer', 'admin'];

// Statuses that count as "open" for duplicate detection, stats and assignment.
export const OPEN_STATUSES = ['reported', 'assigned', 'in_progress'];

export const DUPLICATE_RADIUS_M = 60;

export const DEPARTMENTS = {
  pothole: 'Roads & Transport',
  garbage: 'Sanitation',
  streetlight: 'Electrical',
  drainage: 'Drainage & Sewerage',
  water: 'Water Supply',
  other: 'General Administration',
};
export const DEPARTMENT_LIST = Object.values(DEPARTMENTS);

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

/*
 * Status flow (who may act):
 *   reported    -> assigned      admin (assign officer)
 *   reported    -> rejected      admin (reason required)
 *   assigned    -> assigned      admin (reassign)
 *   assigned    -> rejected      admin (reason required)
 *   assigned    -> in_progress   assigned officer (start work)
 *   in_progress -> resolved      assigned officer (after photo required)
 *   resolved    -> closed        reporter or supporter (confirm)
 *   resolved    -> in_progress   reporter or supporter (reopen, same officer)
 * No staff role can close or reopen.
 */
