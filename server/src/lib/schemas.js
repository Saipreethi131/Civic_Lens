import { z } from 'zod';
import { CATEGORIES, SEVERITIES, STATUSES } from './rules.js';

// Multipart fields arrive as strings, JSON as numbers; accept both, reject blanks.
const num = z
  .union([z.number(), z.string().trim().min(1, 'Required')])
  .pipe(z.coerce.number({ invalid_type_error: 'Must be a number' }).finite());

const text = (min, max) => z.string().trim().min(min).max(max);

export const createReportSchema = z
  .object({
    title: text(3, 120),
    description: text(10, 2000),
    category: z.enum(CATEGORIES),
    severity: z.enum(SEVERITIES),
    lat: num.pipe(z.number().min(-90).max(90)),
    lng: num.pipe(z.number().min(-180).max(180)),
    address: text(0, 300).optional().default(''),
  })
  .strict();

export const loginSchema = z.object({ pin: z.string().min(1).max(128) }).strict();

export const statusUpdateSchema = z
  .object({
    status: z.enum(STATUSES),
    note: text(1, 500).optional(),
    reason: text(3, 500).optional(),
  })
  .strict();

export const noteSchema = z.object({ note: text(1, 500).optional() }).strict();

export const reportIdSchema = z.string().regex(/^CL-[A-HJ-NP-Z2-9]{6}$/, 'Invalid report id');

export const listQuerySchema = z
  .object({
    status: z.enum(STATUSES).optional(),
    category: z.enum(CATEGORIES).optional(),
    severity: z.enum(SEVERITIES).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    lat: num.pipe(z.number().min(-90).max(90)).optional(),
    lng: num.pipe(z.number().min(-180).max(180)).optional(),
    radius: z.coerce.number().min(1).max(50000).default(1000),
  })
  .strict()
  .refine((q) => (q.lat === undefined) === (q.lng === undefined), { message: 'lat and lng must be given together' });
