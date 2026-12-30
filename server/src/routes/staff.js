import { Router } from 'express';
import { OPEN_STATUSES } from '../lib/rules.js';
import { officersQuerySchema, staffListQuerySchema } from '../lib/schemas.js';
import { parse } from '../lib/validate.js';
import { requireRole } from '../middleware/auth.js';
import { Report, toPublic } from '../models/Report.js';
import { Staff } from '../models/Staff.js';

export const ASSIGNEE_FIELDS = 'name role department';

/** Staff-only listings: reports for staff, officers, and stats. */
export function staffRouter(config) {
  const r = Router();
  const anyStaff = requireRole(config, 'admin', 'officer');
  const adminOnly = requireRole(config, 'admin');

  // Admin: every report. Officer: only reports assigned to them (filter is forced).
  r.get('/reports', ...anyStaff, async (req, res) => {
    const q = parse(staffListQuerySchema, req.query);
    const filter = {};
    for (const k of ['status', 'category', 'severity', 'department']) if (q[k]) filter[k] = q[k];

    if (req.staff.role === 'officer') {
      filter.assignedTo = req.staff._id; // forced; assignedTo/unassigned params are ignored
    } else {
      if (q.assignedTo) filter.assignedTo = q.assignedTo;
      if (q.unassigned) {
        filter.assignedTo = null;
        filter.status = filter.status ?? { $in: OPEN_STATUSES };
      }
    }
    if (q.overdue) {
      filter.dueAt = { $lt: new Date() };
      filter.status = filter.status ?? { $in: OPEN_STATUSES };
    }

    const [items, total] = await Promise.all([
      Report.find(filter)
        .populate('assignedTo', ASSIGNEE_FIELDS)
        .sort({ createdAt: -1 })
        .skip((q.page - 1) * q.limit)
        .limit(q.limit),
      Report.countDocuments(filter),
    ]);
    res.json({ items: items.map((d) => toPublic(d, { staffView: true })), page: q.page, limit: q.limit, total });
  });

  r.get('/officers', ...adminOnly, async (req, res) => {
    const q = parse(officersQuerySchema, req.query);
    const filter = { role: 'officer', active: true };
    if (q.department) filter.department = q.department;
    const officers = await Staff.find(filter).sort({ department: 1, name: 1 });
    res.json({
      items: officers.map((s) => ({ id: String(s._id), name: s.name, email: s.email, department: s.department })),
    });
  });

  r.get('/stats', ...adminOnly, async (_req, res) => {
    const [open, unassigned, overdue, awaitingCitizen] = await Promise.all([
      Report.countDocuments({ status: { $in: OPEN_STATUSES } }),
      Report.countDocuments({ status: { $in: OPEN_STATUSES }, assignedTo: null }),
      Report.countDocuments({ status: { $in: OPEN_STATUSES }, dueAt: { $lt: new Date() } }),
      Report.countDocuments({ status: 'resolved' }),
    ]);
    res.json({ open, unassigned, overdue, awaitingCitizen });
  });

  return r;
}
