import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { HttpError } from '../lib/errors.js';
import { DUMMY_HASH, verifyPassword } from '../lib/password.js';
import { loginSchema } from '../lib/schemas.js';
import { parse } from '../lib/validate.js';
import { requireRole, signStaffToken } from '../middleware/auth.js';
import { Staff } from '../models/Staff.js';

export const staffSummary = (s) => ({
  id: String(s._id),
  name: s.name,
  email: s.email,
  role: s.role,
  department: s.department ?? null,
});

// No sign-up route exists on purpose: staff accounts are created by seeding/ops only.
export function authRouter(config) {
  const r = Router();
  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: config.loginRateLimit,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many login attempts, try again later' },
  });

  r.post('/login', limiter, async (req, res) => {
    const { email, password } = parse(loginSchema, req.body);
    const staff = await Staff.findOne({ email }).select('+passwordHash');
    const ok = await verifyPassword(password, staff?.passwordHash ?? DUMMY_HASH);
    if (!staff || !ok || !staff.active) throw new HttpError(401, 'Invalid email or password');
    res.json({ token: signStaffToken(config, staff), expiresIn: config.tokenTtl, staff: staffSummary(staff) });
  });

  r.get('/me', ...requireRole(config, 'officer', 'admin'), (req, res) => {
    res.json(staffSummary(req.staff));
  });

  return r;
}
