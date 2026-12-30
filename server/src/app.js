import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { HttpError } from './lib/errors.js';
import { createAnalyser, createAnalysisStore } from './lib/ai.js';
import { analyseRouter } from './routes/analyse.js';
import { authRouter } from './routes/auth.js';
import { photosRouter } from './routes/photos.js';
import { reportsRouter } from './routes/reports.js';
import { staffRouter } from './routes/staff.js';

// Leaflet needs inline styles; maps need OpenStreetMap tiles; photos are previewed from blob:/data: URLs.
const CSP = {
  useDefaults: true,
  directives: {
    'default-src': ["'self'"],
    'script-src': ["'self'"],
    'style-src': ["'self'", "'unsafe-inline'"],
    'img-src': ["'self'", 'data:', 'blob:', 'https://tile.openstreetmap.org', 'https://*.tile.openstreetmap.org'],
    'connect-src': ["'self'", 'https://nominatim.openstreetmap.org'],
    'font-src': ["'self'", 'data:'],
    'object-src': ["'none'"],
    'frame-ancestors': ["'none'"],
    'upgrade-insecure-requests': null, // would break plain-http localhost; the host terminates TLS anyway
  },
};

export function createApp(config, deps = {}) {
  const analyser = deps.analyser ?? createAnalyser(config);
  const analyses = deps.analyses ?? createAnalysisStore();
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1); // one proxy hop (Render): real client IP for rate limits
  app.use(
    helmet({
      contentSecurityPolicy: CSP,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      // OpenStreetMap's tile servers refuse requests that carry no Referer.
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    }),
  );
  app.use(cors({ origin: config.corsOrigin.split(',') }));
  app.use(express.json({ limit: '20kb' }));

  app.get('/api/health', (_req, res) => res.json({ ok: true }));
  app.use('/api/auth', authRouter(config));
  app.use('/api/staff', staffRouter(config));
  app.use('/api/photos', photosRouter());
  app.use('/api/analyse', analyseRouter(config, { analyser, analyses }));
  app.use('/api/reports', reportsRouter(config, { analyses }));
  // Anything else under /api is a JSON 404, never the web page.
  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Route not found')));

  // The built client, when present: static files, then index.html for client-side routes.
  const index = path.join(config.clientDist, 'index.html');
  if (fs.existsSync(index)) {
    app.use(
      express.static(config.clientDist, {
        index: false,
        dotfiles: 'deny',
        setHeaders: (res, file) => {
          res.setHeader(
            'Cache-Control',
            file.endsWith('.html') ? 'no-cache' : 'public, max-age=31536000, immutable', // hashed asset names
          );
        },
      }),
    );
    app.use((req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return next();
      // A missing .js/.css/.png, or a probe for /.env, is a 404, not the page.
      if (path.extname(req.path) || path.basename(req.path).startsWith('.')) return next();
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(index);
    });
  }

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
