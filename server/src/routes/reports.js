import { Router } from 'express';
import { Report, toPublic } from '../models/Report.js';
import { Staff } from '../models/Staff.js';
import { device, optionalStaff, requireRole } from '../middleware/auth.js';
import { imageUpload, savePhoto } from '../middleware/upload.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import {
  assignSchema,
  createReportSchema,
  listQuerySchema,
  noteSchema,
  rejectSchema,
  reportIdSchema,
} from '../lib/schemas.js';
import { parse } from '../lib/validate.js';
import { DUPLICATE_RADIUS_M, OPEN_STATUSES, departmentFor, dueAtFor } from '../lib/rules.js';
import { ASSIGNEE_FIELDS } from './staff.js';

const withKeys = '+reporterKey +supporterKeys';

const citizenEntry = (status, note) => ({ status, at: new Date(), by: 'citizen', note });
const staffEntry = (staff, status, note) => ({
  status,
  at: new Date(),
  by: staff.role,
  department: staff.department,
  actorName: staff.name,
  note,
});

export function reportsRouter(config, { analyses }) {
  const r = Router();
  const needDevice = device(config);
  const maybeDevice = device(config, { optional: true });
  const admin = requireRole(config, 'admin');
  const officer = requireRole(config, 'officer');

  const idOf = (req) => parse(reportIdSchema, req.params.id);

  // Staff responses include names and the assignee.
  async function staffJson(doc) {
    await doc.populate('assignedTo', ASSIGNEE_FIELDS);
    return toPublic(doc, { staffView: true });
  }

  // ---------------------------------------------------------------- citizens

  r.post('/', needDevice, imageUpload('photo'), async (req, res) => {
    const input = parse(createReportSchema, req.body);
    if (input.analysisId && !analyses.peek(input.analysisId)) {
      throw badRequest('analysisId is unknown, expired or already used; analyse the photo again');
    }

    // Open report of the same category within 60 m => 409 with that report,
    // unless the citizen has already seen it and says theirs is different (notDuplicate=true).
    const dup = input.notDuplicate
      ? null
      : await Report.findOne({
          category: input.category,
          status: { $in: OPEN_STATUSES },
          location: {
            $nearSphere: {
              $geometry: { type: 'Point', coordinates: [input.lng, input.lat] },
              $maxDistance: DUPLICATE_RADIUS_M,
            },
          },
        }).select(withKeys);
    if (dup) {
      throw conflict('A similar open report already exists nearby', {
        report: toPublic(dup, { viewerKey: req.deviceKey }),
      });
    }

    const photo = await savePhoto(req.file);
    // Single-use. What we store comes from the server's own record, never from the client.
    let ai;
    if (input.analysisId) {
      const a = analyses.take(input.analysisId);
      if (!a) throw badRequest('analysisId is unknown, expired or already used; analyse the photo again');
      ai = { category: a.category, severity: a.severity, confidence: a.confidence, source: a.source };
    }
    const doc = await Report.create({
      ai,
      title: input.title,
      description: input.description,
      category: input.category,
      severity: input.severity,
      department: departmentFor(input.category),
      location: { type: 'Point', coordinates: [input.lng, input.lat] },
      address: input.address,
      photo,
      reporterKey: req.deviceKey,
      dueAt: dueAtFor(input.category, input.severity),
      timeline: [citizenEntry('reported', 'Report submitted')],
    });
    res.status(201).json(toPublic(doc, { viewerKey: req.deviceKey }));
  });

  // Public list (no staff details, no auth).
  r.get('/', maybeDevice, async (req, res) => {
    const q = parse(listQuerySchema, req.query);
    const filter = {};
    for (const k of ['status', 'category', 'severity']) if (q[k]) filter[k] = q[k];
    if (q.lat !== undefined) {
      filter.location = { $geoWithin: { $centerSphere: [[q.lng, q.lat], q.radius / 6378100] } };
    }
    const [items, total] = await Promise.all([
      Report.find(filter)
        .select(req.deviceKey ? withKeys : '')
        .sort({ createdAt: -1 })
        .skip((q.page - 1) * q.limit)
        .limit(q.limit),
      Report.countDocuments(filter),
    ]);
    res.json({
      items: items.map((d) => toPublic(d, { viewerKey: req.deviceKey })),
      page: q.page,
      limit: q.limit,
      total,
    });
  });

  // Staff details (names) only for admins, or the officer the report is assigned to.
  r.get('/:id', optionalStaff(config), maybeDevice, async (req, res) => {
    const doc = await Report.findById(idOf(req)).select(req.deviceKey ? withKeys : '');
    if (!doc) throw notFound('Report not found');
    const s = req.staff;
    const staffView = s && (s.role === 'admin' || (doc.assignedTo && doc.assignedTo.equals(s._id)));
    if (staffView) {
      const out = await staffJson(doc);
      if (req.deviceKey) out.viewer = toPublic(doc, { viewerKey: req.deviceKey }).viewer;
      return res.json(out);
    }
    res.json(toPublic(doc, { viewerKey: req.deviceKey }));
  });

  r.post('/:id/support', needDevice, async (req, res) => {
    const id = idOf(req);
    const doc = await Report.findOneAndUpdate(
      {
        _id: id,
        status: { $in: OPEN_STATUSES },
        reporterKey: { $ne: req.deviceKey },
        supporterKeys: { $ne: req.deviceKey },
      },
      { $addToSet: { supporterKeys: req.deviceKey }, $inc: { supporterCount: 1 } },
      { new: true },
    ).select(withKeys);
    if (!doc) {
      const cur = await Report.findById(id).select(withKeys);
      if (!cur) throw notFound('Report not found');
      if (!OPEN_STATUSES.includes(cur.status)) throw conflict('Only open reports can be supported');
      if (cur.reporterKey === req.deviceKey) throw conflict('You filed this report');
      throw conflict('You already supported this report');
    }
    res.json(toPublic(doc, { viewerKey: req.deviceKey }));
  });

  // Only the reporter or a supporter may close (confirm) or reopen a resolved report.
  // These routes ignore staff tokens entirely: no staff role can close anything.
  // Reopen leaves assignedTo untouched, so the same officer gets it back.
  const followUp = (action, status, defaultNote) => async (req, res) => {
    const id = idOf(req);
    const body = parse(noteSchema, req.body);
    const set = { status };
    if (action === 'reopen') {
      const cur = await Report.findById(id).select('category severity');
      if (cur) set.dueAt = dueAtFor(cur.category, cur.severity);
    }
    const doc = await Report.findOneAndUpdate(
      {
        _id: id,
        status: 'resolved',
        $or: [{ reporterKey: req.deviceKey }, { supporterKeys: req.deviceKey }],
      },
      { $set: set, $push: { timeline: citizenEntry(status, body.note ?? defaultNote) } },
      { new: true },
    ).select(withKeys);
    if (!doc) {
      const cur = await Report.findById(id).select(withKeys);
      if (!cur) throw notFound('Report not found');
      if (cur.status !== 'resolved') throw conflict('Report is not awaiting confirmation');
      throw forbidden('Only the reporter or a supporter can do this');
    }
    res.json(toPublic(doc, { viewerKey: req.deviceKey }));
  };

  r.post('/:id/confirm', needDevice, followUp('confirm', 'closed', 'Fix confirmed'));
  r.post('/:id/reopen', needDevice, followUp('reopen', 'in_progress', 'Reopened: issue persists'));

  // ------------------------------------------------------------------- admin

  // Assign, or reassign, an active officer from the report's own department.
  r.post('/:id/assign', ...admin, async (req, res) => {
    const id = idOf(req);
    const { officerId } = parse(assignSchema, req.body);
    const cur = await Report.findById(id).select('status department assignedTo');
    if (!cur) throw notFound('Report not found');
    if (!OPEN_STATUSES.includes(cur.status)) throw conflict(`Cannot assign a ${cur.status} report`);

    const target = await Staff.findOne({ _id: officerId, role: 'officer', active: true });
    if (!target) throw notFound('Officer not found');
    if (target.department !== cur.department) {
      throw badRequest(`Officer must belong to the ${cur.department} department`);
    }
    if (cur.assignedTo && cur.assignedTo.equals(target._id)) throw conflict('Already assigned to this officer');

    const status = cur.status === 'reported' ? 'assigned' : cur.status;
    const note = cur.assignedTo ? 'Reassigned to another officer' : 'Assigned to an officer';
    const doc = await Report.findOneAndUpdate(
      { _id: id, status: cur.status, assignedTo: cur.assignedTo ?? null },
      { $set: { assignedTo: target._id, status }, $push: { timeline: staffEntry(req.staff, status, note) } },
      { new: true },
    );
    if (!doc) throw conflict('Report changed concurrently; retry');
    res.json(await staffJson(doc));
  });

  r.post('/:id/reject', ...admin, async (req, res) => {
    const id = idOf(req);
    const { reason } = parse(rejectSchema, req.body);
    const doc = await Report.findOneAndUpdate(
      { _id: id, status: { $in: ['reported', 'assigned'] } },
      {
        $set: { status: 'rejected', rejectionReason: reason },
        $push: { timeline: staffEntry(req.staff, 'rejected', reason) },
      },
      { new: true },
    );
    if (!doc) {
      const cur = await Report.findById(id).select('status');
      if (!cur) throw notFound('Report not found');
      throw conflict(`Only reported or assigned reports can be rejected (this one is ${cur.status})`);
    }
    res.json(await staffJson(doc));
  });

  // ----------------------------------------------------------------- officers

  // The report must be assigned to this officer and in the expected status.
  async function ownedReport(id, staff, status) {
    const cur = await Report.findById(id).select('status assignedTo');
    if (!cur) throw notFound('Report not found');
    if (!cur.assignedTo || !cur.assignedTo.equals(staff._id)) throw forbidden('This report is not assigned to you');
    if (cur.status !== status) throw conflict(`Report must be ${status} (it is ${cur.status})`);
  }

  r.post('/:id/start', ...officer, async (req, res) => {
    const id = idOf(req);
    const body = parse(noteSchema, req.body);
    await ownedReport(id, req.staff, 'assigned');
    const doc = await Report.findOneAndUpdate(
      { _id: id, status: 'assigned', assignedTo: req.staff._id },
      { $set: { status: 'in_progress' }, $push: { timeline: staffEntry(req.staff, 'in_progress', body.note ?? 'Work started') } },
      { new: true },
    );
    if (!doc) throw conflict('Report changed concurrently; retry');
    res.json(await staffJson(doc));
  });

  r.post('/:id/resolve', ...officer, imageUpload('resolutionPhoto'), async (req, res) => {
    const id = idOf(req);
    const body = parse(noteSchema, req.body);
    await ownedReport(id, req.staff, 'in_progress');
    if (!req.file) throw badRequest('An after photo (resolutionPhoto) is required to resolve');
    const resolutionPhoto = await savePhoto(req.file);
    const doc = await Report.findOneAndUpdate(
      { _id: id, status: 'in_progress', assignedTo: req.staff._id },
      {
        $set: { status: 'resolved', resolutionPhoto },
        $push: { timeline: staffEntry(req.staff, 'resolved', body.note ?? 'Marked resolved') },
      },
      { new: true },
    );
    if (!doc) throw conflict('Report changed concurrently; retry');
    res.json(await staffJson(doc));
  });

  return r;
}
