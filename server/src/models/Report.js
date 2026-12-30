import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { CATEGORIES, SEVERITIES, STATUSES } from '../lib/rules.js';

const ID_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no look-alikes
export function generateReportId() {
  let s = '';
  for (const b of crypto.randomBytes(6)) s += ID_ALPHABET[b % ID_ALPHABET.length];
  return `CL-${s}`;
}

const timelineSchema = new mongoose.Schema(
  {
    status: { type: String, enum: STATUSES, required: true },
    at: { type: Date, default: Date.now },
    by: { type: String, enum: ['citizen', 'official', 'system'], required: true },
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
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

reportSchema.index({ location: '2dsphere' });
reportSchema.index({ category: 1, status: 1 });

export const Report = mongoose.model('Report', reportSchema);

export function toPublic(doc, viewerKey) {
  const o = doc.toObject ? doc.toObject() : doc;
  const [lng, lat] = o.location.coordinates;
  const out = {
    id: o._id,
    title: o.title,
    description: o.description,
    category: o.category,
    severity: o.severity,
    department: o.department,
    status: o.status,
    lat,
    lng,
    address: o.address,
    photo: o.photo ?? null,
    resolutionPhoto: o.resolutionPhoto ?? null,
    supporters: o.supporterCount,
    timeline: o.timeline,
    dueAt: o.dueAt,
    createdAt: o.createdAt,
  };
  if (o.rejectionReason) out.rejectionReason = o.rejectionReason;
  if (viewerKey && o.reporterKey) {
    out.viewer = {
      isReporter: o.reporterKey === viewerKey,
      hasSupported: (o.supporterKeys || []).includes(viewerKey),
    };
  }
  return out;
}
