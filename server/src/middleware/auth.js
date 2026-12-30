import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { HttpError } from '../lib/errors.js';
import { Staff } from '../models/Staff.js';

const DEVICE_ID_RE = /^[A-Za-z0-9_-]{8,128}$/;

export function deviceKeyFor(config, deviceId) {
  return crypto.createHmac('sha256', config.jwtSecret).update(deviceId).digest('hex');
}

/** Parses x-device-id into req.deviceKey. Required unless optional=true. */
export function device(config, { optional = false } = {}) {
  return (req, _res, next) => {
    const raw = req.get('x-device-id');
    if (raw === undefined) {
      if (optional) return next();
      return next(new HttpError(400, 'x-device-id header is required'));
    }
    if (!DEVICE_ID_RE.test(raw)) {
      return next(new HttpError(400, 'x-device-id must be 8-128 chars of A-Z a-z 0-9 _ -'));
    }
    req.deviceKey = deviceKeyFor(config, raw);
    next();
  };
}

export function signStaffToken(config, staff) {
  return jwt.sign({ role: staff.role }, config.jwtSecret, {
    subject: String(staff._id),
    expiresIn: config.tokenTtl,
    algorithm: 'HS256',
  });
}

// Verifies the bearer token and loads the staff member fresh, so deactivation or a role
// change takes effect immediately. Returns null when there is no valid token.
async function staffFromRequest(config, req) {
  const m = /^Bearer (.+)$/.exec(req.get('authorization') || '');
  if (!m) return null;
  let payload;
  try {
    payload = jwt.verify(m[1], config.jwtSecret, { algorithms: ['HS256'] });
  } catch {
    return null;
  }
  if (!/^[a-f\d]{24}$/i.test(payload.sub || '')) return null;
  const staff = await Staff.findById(payload.sub);
  return staff?.active ? staff : null;
}

/** Sets req.staff if a valid token is present; otherwise carries on anonymously. */
export function optionalStaff(config) {
  return async (req, _res, next) => {
    req.staff = await staffFromRequest(config, req);
    next();
  };
}

/** 401 without a valid token, 403 if the staff member's role is not allowed. */
export function requireRole(config, ...roles) {
  return [
    async (req, _res, next) => {
      req.staff = await staffFromRequest(config, req);
      if (!req.staff) throw new HttpError(401, 'Staff login required');
      next();
    },
    (req, _res, next) => {
      if (!roles.includes(req.staff.role)) throw new HttpError(403, 'Your role cannot do this');
      next();
    },
  ];
}
