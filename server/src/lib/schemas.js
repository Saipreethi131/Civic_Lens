import { z } from 'zod';
import { CATEGORIES, DEPARTMENT_LIST, SEVERITIES, STATUSES } from './rules.js';

// Multipart fields arrive as strings, JSON as numbers; accept both, reject blanks.
const num = z
  .union([z.number(), z.string().trim().min(1, 'Required')])
  .pipe(z.coerce.number({ invalid_type_error: 'Must be a number' }).finite());

const text = (min, max) => z.string().trim().min(min).max(max);
const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');
const flag = z.enum(['true', 'false']).transform((v) => v === 'true');

export const createReportSchema = z
  .object({
    title: text(3, 120),
    description: text(10, 2000),
    category: z.enum(CATEGORIES),
    severity: z.enum(SEVERITIES),
    lat: num.pipe(z.number().min(-90).max(90)),
    lng: num.pipe(z.number().min(-180).max(180)),
    address: text(0, 300).optional().default(''),
    analysisId: z.string().uuid().optional(),
    // Citizen says their report is different from the nearby one the server pointed out.
    notDuplicate: z
      .preprocess((v) => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
      .optional()
      .default(false),
  })
  .strict();

export const analyseSchema = z
  .object({
    // multipart sends an empty string for a blank field
    note: z.preprocess((v) => (v === '' ? undefined : v), z.string().trim().min(1).max(500).optional()),
  })
  .strict();

export const loginSchema = z
  .object({
    email: z.string().trim().toLowerCase().email().max(254),
    password: z.string().min(1).max(72),
  })
  .strict();

export const assignSchema = z.object({ officerId: objectId }).strict();
export const rejectSchema = z.object({ reason: text(3, 500) }).strict();
export const noteSchema = z.object({ note: text(1, 500).optional() }).strict();

export const reportIdSchema = z.string().regex(/^CL-[A-HJ-NP-Z2-9]{6}$/, 'Invalid report id');

const paging = {
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
};

export const listQuerySchema = z
  .object({
    status: z.enum(STATUSES).optional(),
    category: z.enum(CATEGORIES).optional(),
    severity: z.enum(SEVERITIES).optional(),
    ...paging,
    lat: num.pipe(z.number().min(-90).max(90)).optional(),
    lng: num.pipe(z.number().min(-180).max(180)).optional(),
    radius: z.coerce.number().min(1).max(50000).default(1000),
  })
  .strict()
  .refine((q) => (q.lat === undefined) === (q.lng === undefined), { message: 'lat and lng must be given together' });

export const staffListQuerySchema = z
  .object({
    status: z.enum(STATUSES).optional(),
    category: z.enum(CATEGORIES).optional(),
    severity: z.enum(SEVERITIES).optional(),
    department: z.enum(DEPARTMENT_LIST).optional(),
    assignedTo: objectId.optional(),
    unassigned: flag.optional(),
    overdue: flag.optional(),
    ...paging,
  })
  .strict();

export const officersQuerySchema = z.object({ department: z.enum(DEPARTMENT_LIST).optional() }).strict();
