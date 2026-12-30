import { Router } from 'express';
import { Report, toPublic } from '../models/Report.js';
import { device, requireAdmin } from '../middleware/auth.js';
import { imageUpload, savePhoto } from '../middleware/upload.js';
import { HttpError, badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import {
  createReportSchema,
  listQuerySchema,
  noteSchema,
  reportIdSchema,
  statusUpdateSchema,
} from '../lib/schemas.js';
import {
  DUPLICATE_RADIUS_M,
  OFFICIAL_TRANSITIONS,
  OPEN_STATUSES,
  departmentFor,
  dueAtFor,
} from '../lib/rules.js';

function parse(schema, data) {
  const r = schema.safeParse(data ?? {});
  if (!r.success) {
    throw badRequest(
      'Validation failed',
      r.error.issues.map((i) => ({ field: i.path.join('.') || '(body)', message: i.message })),
    );
  }
  return r.data;
}

const withKeys = '+reporterKey +supporterKeys';

export function reportsRouter(config) {
  const r = Router();
  const needDevice = device(config);
  const maybeDevice = device(config, { optional: true });
  const admin = requireAdmin(config);

  async function loadId(req) {
    return parse(reportIdSchema, req.params.id);
  }

  // Explain why a guarded atomic update matched nothing.
  async function missOrConflict(id, message) {
    const exists = await Report.exists({ _id: id });
    if (!exists) throw notFound('Report not found');
    throw conflict(message);
  }

  r.post('/', needDevice, imageUpload('photo'), async (req, res) => {
    const input = parse(createReportSchema, req.body);

    // Open report of the same category within 60 m => 409 with that report.
    const dup = await Report.findOne({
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
      throw conflict('A similar open report already exists nearby', { report: toPublic(dup, req.deviceKey) });
    }

    const photo = await savePhoto(config, req.file);
    const now = new Date();
    const doc = await Report.create({
      title: input.title,
      description: input.description,
      category: input.category,
      severity: input.severity,
      department: departmentFor(input.category),
      location: { type: 'Point', coordinates: [input.lng, input.lat] },
      address: input.address,
      photo,
      reporterKey: req.deviceKey,
      dueAt: dueAtFor(input.category, input.severity, now),
      timeline: [{ status: 'reported', at: now, by: 'citizen', note: 'Report submitted' }],
    });
    res.status(201).json(toPublic(doc, req.deviceKey));
  });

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
    res.json({ items: items.map((d) => toPublic(d, req.deviceKey)), page: q.page, limit: q.limit, total });
  });

  r.get('/:id', maybeDevice, async (req, res) => {
    const id = await loadId(req);
    const doc = await Report.findById(id).select(req.deviceKey ? withKeys : '');
    if (!doc) throw notFound('Report not found');
    res.json(toPublic(doc, req.deviceKey));
  });

  r.post('/:id/support', needDevice, async (req, res) => {
    const id = await loadId(req);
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
    res.json(toPublic(doc, req.deviceKey));
  });

  // Citizen follow-up on a resolved report: confirm (closed) or reopen (in_progress).
  const followUp = (action, status, by, note) =>
    async (req, res) => {
      const id = await loadId(req);
      const body = parse(noteSchema, req.body);
      const now = new Date();
      const set = { status };
      if (action === 'reopen') {
        const cur = await Report.findById(id).select('category severity');
        if (cur) set.dueAt = dueAtFor(cur.category, cur.severity, now);
      }
      const doc = await Report.findOneAndUpdate(
        {
          _id: id,
          status: 'resolved',
          $or: [{ reporterKey: req.deviceKey }, { supporterKeys: req.deviceKey }],
        },
        { $set: set, $push: { timeline: { status, at: now, by, note: body.note ?? note } } },
        { new: true },
      ).select(withKeys);
      if (!doc) {
        const cur = await Report.findById(id).select(withKeys);
        if (!cur) throw notFound('Report not found');
        if (cur.status !== 'resolved') throw conflict('Report is not awaiting confirmation');
        throw forbidden('Only the reporter or a supporter can do this');
      }
      res.json(toPublic(doc, req.deviceKey));
    };

  r.post('/:id/confirm', needDevice, followUp('confirm', 'closed', 'citizen', 'Fix confirmed'));
  r.post('/:id/reopen', needDevice, followUp('reopen', 'in_progress', 'citizen', 'Reopened: issue persists'));

  // Official status changes.
  r.patch('/:id/status', admin, imageUpload('resolutionPhoto'), async (req, res) => {
    const id = await loadId(req);
    const input = parse(statusUpdateSchema, req.body);
    const cur = await Report.findById(id).select('status');
    if (!cur) throw notFound('Report not found');

    const allowed = OFFICIAL_TRANSITIONS[cur.status] ?? [];
    if (!allowed.includes(input.status)) {
      throw conflict(`Cannot move from ${cur.status} to ${input.status}`, { allowed });
    }
    if (input.status === 'rejected' && !input.reason) throw badRequest('A reason is required to reject a report');
    if (input.status !== 'rejected' && input.reason) throw badRequest('reason is only valid when rejecting');
    if (input.status === 'resolved' && !req.file) throw badRequest('An after photo (resolutionPhoto) is required to resolve');
    if (input.status !== 'resolved' && req.file) throw badRequest('resolutionPhoto is only valid when resolving');

    const set = { status: input.status };
    if (input.status === 'resolved') set.resolutionPhoto = await savePhoto(config, req.file);
    if (input.status === 'rejected') set.rejectionReason = input.reason;

    const doc = await Report.findOneAndUpdate(
      { _id: id, status: cur.status },
      {
        $set: set,
        $push: {
          timeline: { status: input.status, at: new Date(), by: 'official', note: input.reason ?? input.note },
        },
      },
      { new: true },
    );
    if (!doc) throw new HttpError(409, 'Report changed concurrently; retry');
    res.json(toPublic(doc));
  });

  return r;
}
