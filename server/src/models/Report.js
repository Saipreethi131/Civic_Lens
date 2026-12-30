import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { CATEGORIES, SEVERITIES, STATUSES } from '../lib/rules.js';

const ID_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no look-alikes
export function generateReportId() {
  let s = '';
  for (const b of crypto.randomBytes(6)) s += ID_ALPHABET[b % ID_ALPHABET.length];
  return `CL-${s}`;
}

// `by` is a role. Staff names are stored for staff views only; public output drops them.
const timelineSchema = new mongoose.Schema(
  {
    status: { type: String, enum: STATUSES, required: true },
    at: { type: Date, default: Date.now },
    by: { type: String, enum: ['citizen', 'officer', 'admin', 'system'], required: true },
    department: { type: String },
    actorName: { type: String },
    note: { type: String, maxlength: 500 },
  },
  { _id: false },
);

const reportSchema = new mongoose.Schema(
  {
    _id: { type: String, default: generateReportId },
    title: { type: String, required: true, maxlength: 120 },
    description: { type: String, required: true, maxlength: 2000 },
    category: { type: String, enum: CATEGORIES, required: true },
    severity: { type: String, enum: SEVERITIES, required: true },
    department: { type: String, required: true },
    status: { type: String, enum: STATUSES, default: 'reported', index: true },
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'Staff', default: null, index: true },
    rejectionReason: { type: String, maxlength: 500 },
    location: {
      type: { type: String, enum: ['Point'], required: true, default: 'Point' },
      coordinates: { type: [Number], required: true }, // [lng, lat]
    },
    address: { type: String, maxlength: 300, default: '' },
    photo: { type: String },
    resolutionPhoto: { type: String },
    // HMAC'd device ids: raw ids are never stored or returned.
    reporterKey: { type: String, required: true, select: false },
    supporterKeys: { type: [String], default: [], select: false },
    supporterCount: { type: Number, default: 0 },
    timeline: { type: [timelineSchema], default: [] },
    dueAt: { type: Date, required: true },
    isSample: { type: Boolean, default: false, index: true },
    // Server-recorded analysis of the photo (never client-supplied). source is "gemini" or "keywords".
    ai: {
      type: new mongoose.Schema(
        {
          category: { type: String, enum: CATEGORIES },
          severity: { type: String, enum: SEVERITIES },
          confidence: { type: Number, min: 0, max: 1 },
          source: { type: String, enum: ['gemini', 'keywords'] },
        },
        { _id: false },
      ),
      default: undefined,
    },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

reportSchema.index({ location: '2dsphere' });
reportSchema.index({ category: 1, status: 1 });

export const Report = mongoose.model('Report', reportSchema);

/**
 * Serialises a report.
 *  - public (default): staff appear only as role + department.
 *  - staffView: adds staff names and the assignee's id/name. Needs `assignedTo` populated
 *    (name/role/department) for the assignee to show up.
 */
export function toPublic(doc, { viewerKey, staffView = false } = {}) {
  const o = doc.toObject ? doc.toObject() : doc;
  const [lng, lat] = o.location.coordinates;

  const timeline = (o.timeline || []).map((t) => {
    const e = { status: t.status, at: t.at, by: t.by };
    if (t.department) e.department = t.department;
    if (t.note) e.note = t.note;
    if (staffView && t.actorName) e.actorName = t.actorName;
    return e;
  });

  let assignedTo = null;
  if (o.assignedTo) {
    assignedTo = staffView && o.assignedTo.name
      ? { id: String(o.assignedTo._id), name: o.assignedTo.name, role: 'officer', department: o.assignedTo.department }
      : { role: 'officer', department: o.department };
  }

  const out = {
    id: o._id,
    title: o.title,
    description: o.description,
    category: o.category,
    severity: o.severity,
    department: o.department,
    status: o.status,
    assignedTo,
    lat,
    lng,
    address: o.address,
    photo: o.photo ?? null,
    resolutionPhoto: o.resolutionPhoto ?? null,
    supporters: o.supporterCount,
    timeline,
    dueAt: o.dueAt,
    createdAt: o.createdAt,
  };
  if (o.rejectionReason) out.rejectionReason = o.rejectionReason;
  if (o.isSample) out.isSample = true;
  if (o.ai) out.ai = { category: o.ai.category, severity: o.ai.severity, confidence: o.ai.confidence, source: o.ai.source };
  if (viewerKey && o.reporterKey) {
    out.viewer = {
      isReporter: o.reporterKey === viewerKey,
      hasSupported: (o.supporterKeys || []).includes(viewerKey),
    };
  }
  return out;
}
