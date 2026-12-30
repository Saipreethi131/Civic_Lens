import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { HttpError, badRequest } from './lib/errors.js';
import { loginSchema } from './lib/schemas.js';
import { safeEqual, signAdminToken } from './middleware/auth.js';
import { reportsRouter } from './routes/reports.js';

export function createApp(config) {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(cors({ origin: config.corsOrigin.split(',') }));
  app.use(express.json({ limit: '20kb' }));

  app.use('/uploads', express.static(config.uploadDir, { dotfiles: 'deny', index: false, setHeaders: (r) => r.setHeader('X-Content-Type-Options', 'nosniff') }));

  app.get('/api/health', (_req, res) => res.json({ ok: true }));

  const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: config.loginRateLimit, standardHeaders: true, legacyHeaders: false });
  app.post('/api/admin/login', loginLimiter, (req, res) => {
    const p = loginSchema.safeParse(req.body ?? {});
    if (!p.success) throw badRequest('pin is required');
    if (!safeEqual(p.data.pin, config.adminPin)) throw new HttpError(401, 'Invalid PIN');
    res.json({ token: signAdminToken(config), expiresIn: '8h' });
  });

  app.use('/api/reports', reportsRouter(config));

  app.use((_req, _res, next) => next(new HttpError(404, 'Route not found')));

  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, ...err.extra });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Malformed JSON' });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Payload too large' });
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}
