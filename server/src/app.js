import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { HttpError } from './lib/errors.js';
import { createAnalyser, createAnalysisStore } from './lib/ai.js';
import { analyseRouter } from './routes/analyse.js';
import { authRouter } from './routes/auth.js';
import { reportsRouter } from './routes/reports.js';
import { staffRouter } from './routes/staff.js';

export function createApp(config, deps = {}) {
  const analyser = deps.analyser ?? createAnalyser(config);
  const analyses = deps.analyses ?? createAnalysisStore();
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(cors({ origin: config.corsOrigin.split(',') }));
  app.use(express.json({ limit: '20kb' }));

  app.use(
    '/uploads',
    express.static(config.uploadDir, {
      dotfiles: 'deny',
      index: false,
      setHeaders: (res) => res.setHeader('X-Content-Type-Options', 'nosniff'),
    }),
  );

  app.get('/api/health', (_req, res) => res.json({ ok: true }));
  app.use('/api/auth', authRouter(config));
  app.use('/api/staff', staffRouter(config));
  app.use('/api/analyse', analyseRouter(config, { analyser, analyses }));
  app.use('/api/reports', reportsRouter(config, { analyses }));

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
