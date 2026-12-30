import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { badRequest } from '../lib/errors.js';
import { analyseSchema } from '../lib/schemas.js';
import { parse } from '../lib/validate.js';
import { imageUpload, sniff } from '../middleware/upload.js';

const MIME = { jpg: 'image/jpeg', png: 'image/png' };

/** POST /api/analyse: multipart `image` (JPEG/PNG) + optional `note`. Needs no database. */
export function analyseRouter(config, { analyser, analyses }) {
  const r = Router();
  const limiter = rateLimit({
    windowMs: 60 * 1000,
    limit: config.analyseRateLimit,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many analysis requests, try again in a minute' },
  });

  // Rate limit first, so rejected callers cost us no parsing and no upstream call.
  r.post('/', limiter, imageUpload('image'), async (req, res) => {
    const { note } = parse(analyseSchema, req.body);
    if (!req.file) throw badRequest('An image file is required (field "image")');
    const type = sniff(req.file.buffer);
    if (!MIME[type]) throw badRequest('Image must be a JPEG or PNG');

    const result = await analyser({ buffer: req.file.buffer, mimeType: MIME[type], note });
    const { id, expiresAt } = analyses.save(result);
    res.json({ analysisId: id, expiresAt, ...result });
  });

  return r;
}
