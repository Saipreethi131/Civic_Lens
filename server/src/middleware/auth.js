import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { HttpError } from '../lib/errors.js';

const DEVICE_ID_RE = /^[A-Za-z0-9_-]{8,128}$/;

const sha = (v) => crypto.createHash('sha256').update(v).digest();

export function safeEqual(a, b) {
  return crypto.timingSafeEqual(sha(String(a)), sha(String(b)));
}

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

export function signAdminToken(config) {
  return jwt.sign({ role: 'official' }, config.jwtSecret, { expiresIn: '8h', algorithm: 'HS256' });
}

export function requireAdmin(config) {
  return (req, _res, next) => {
    const m = /^Bearer (.+)$/.exec(req.get('authorization') || '');
    if (!m) return next(new HttpError(401, 'Official login required'));
    try {
      const p = jwt.verify(m[1], config.jwtSecret, { algorithms: ['HS256'] });
      if (p.role !== 'official') throw new Error('role');
      next();
    } catch {
      next(new HttpError(401, 'Invalid or expired token'));
    }
  };
}
