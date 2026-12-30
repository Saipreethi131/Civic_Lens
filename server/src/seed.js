import 'dotenv/config';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import mongoose from 'mongoose';
import { loadConfig } from './config.js';
import { hashPassword } from './lib/password.js';
import { CATEGORIES, DEPARTMENTS, dueAtFor } from './lib/rules.js';
import { Photo, photoUrl } from './models/Photo.js';
import { Report } from './models/Report.js';
import { Staff } from './models/Staff.js';

const HOUR = 3600 * 1000;
const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

// 12 Hyderabad reports across statuses; some deliberately overdue.
const SAMPLES = [
  { category: 'pothole', severity: 'high', title: 'Deep pothole near Charminar', address: 'Charminar Rd', lat: 17.3616, lng: 78.4747, status: 'reported', ageH: 30 },
  { category: 'garbage', severity: 'medium', title: 'Overflowing bins at Ameerpet junction', address: 'Ameerpet Metro', lat: 17.4375, lng: 78.4483, status: 'reported', ageH: 100 },
  { category: 'streetlight', severity: 'high', title: 'Dark stretch, 5 lights out', address: 'Road No. 36, Jubilee Hills', lat: 17.4325, lng: 78.4073, status: 'assigned', ageH: 40 },
  { category: 'drainage', severity: 'critical', title: 'Sewage overflowing onto road', address: 'Kukatpally Housing Board', lat: 17.4948, lng: 78.3996, status: 'assigned', ageH: 50 },
  { category: 'water', severity: 'medium', title: 'Pipeline leak flooding lane', address: 'LB Nagar Ring Rd', lat: 17.3457, lng: 78.5522, status: 'in_progress', ageH: 20 },
  { category: 'pothole', severity: 'critical', title: 'Crater on flyover approach', address: 'Madhapur, Hitech City Rd', lat: 17.4486, lng: 78.3908, status: 'in_progress', ageH: 60 },
  { category: 'garbage', severity: 'low', title: 'Construction debris dumped', address: 'Gachibowli Circle', lat: 17.4401, lng: 78.3489, status: 'resolved', ageH: 90 },
  { category: 'streetlight', severity: 'medium', title: 'Flickering light outside park', address: 'Banjara Hills Rd 12', lat: 17.4126, lng: 78.4482, status: 'resolved', ageH: 80 },
  { category: 'water', severity: 'low', title: 'Low pressure in morning', address: 'Begumpet', lat: 17.444, lng: 78.4676, status: 'closed', ageH: 200 },
  { category: 'other', severity: 'low', title: 'Broken footpath tiles', address: 'Secunderabad Station Rd', lat: 17.4399, lng: 78.4983, status: 'closed', ageH: 300 },
  { category: 'other', severity: 'low', title: 'Request for new bench', address: 'Tank Bund', lat: 17.4239, lng: 78.4738, status: 'rejected', ageH: 70, reason: 'Not a maintenance issue; forwarded to Parks.' },
  { category: 'drainage', severity: 'medium', title: 'Blocked storm drain', address: 'Tarnaka Main Rd', lat: 17.4287, lng: 78.5368, status: 'reported', ageH: 10 },
];

const RANK = { reported: 0, assigned: 1, in_progress: 2, resolved: 3, closed: 4, rejected: 1 };

function buildReport(s, i, officers, admin, afterPhoto) {
  const createdAt = new Date(Date.now() - s.ageH * HOUR);
  const officer = officers[s.category];
  const step = (n) => new Date(createdAt.getTime() + n * HOUR);
  const timeline = [{ status: 'reported', at: createdAt, by: 'citizen', note: 'Report submitted' }];
  const rank = RANK[s.status];
  const staffStep = (who, status, n, note) => ({
    status, at: step(n), by: who.role, department: who.department, actorName: who.name, note,
  });

  let assigned = false;
  if (s.status === 'rejected') {
    timeline.push(staffStep(admin, 'rejected', 2, s.reason));
  } else {
    if (rank >= 1) { timeline.push(staffStep(admin, 'assigned', 2, 'Assigned to an officer')); assigned = true; }
    if (rank >= 2) timeline.push(staffStep(officer, 'in_progress', 5, 'Work started'));
    if (rank >= 3) timeline.push(staffStep(officer, 'resolved', 10, 'Marked resolved'));
    if (rank >= 4) timeline.push({ status: 'closed', at: step(14), by: 'citizen', note: 'Fix confirmed' });
  }

  return {
    title: s.title,
    description: `${s.title}. Sample report for demonstration purposes.`,
    category: s.category,
    severity: s.severity,
    department: DEPARTMENTS[s.category],
    status: s.status,
    assignedTo: assigned ? officer._id : null,
    rejectionReason: s.reason,
    location: { type: 'Point', coordinates: [s.lng, s.lat] },
    address: s.address,
    resolutionPhoto: rank >= 3 && s.status !== 'rejected' ? afterPhoto : undefined,
    reporterKey: crypto.randomBytes(32).toString('hex'), // unguessable: nobody can act as these reporters
    supporterCount: (i * 3) % 7,
    timeline,
    dueAt: dueAtFor(s.category, s.severity, createdAt),
    createdAt,
    isSample: true,
  };
}

/**
 * Replaces ONLY sample data (isSample: true): sample staff and sample reports.
 * Real staff and real reports are never touched. Aborts if a sample email already
 * belongs to a real (non-sample) account.
 */
export async function seedData({ adminPassword, officerPassword }) {
  for (const [label, pw] of [['SEED_ADMIN_PASSWORD', adminPassword], ['SEED_OFFICER_PASSWORD', officerPassword]]) {
    if (!pw || pw.length < 8) throw new Error(`${label} must be set in .env (min 8 chars)`);
  }

  const emails = ['admin@civiclens.local', ...CATEGORIES.map((c) => `officer.${c}@civiclens.local`)];
  const clash = await Staff.findOne({ email: { $in: emails }, isSample: { $ne: true } });
  if (clash) throw new Error(`Refusing to seed: ${clash.email} belongs to a real account`);

  await Report.deleteMany({ isSample: true });
  await Staff.deleteMany({ isSample: true });
  await Photo.deleteMany({ isSample: true });

  const [adminHash, officerHash] = await Promise.all([hashPassword(adminPassword), hashPassword(officerPassword)]);
  const admin = await Staff.create({
    name: 'Sample Admin', email: emails[0], passwordHash: adminHash, role: 'admin', isSample: true,
  });
  const officers = {};
  for (const category of CATEGORIES) {
    officers[category] = await Staff.create({
      name: `${DEPARTMENTS[category]} Officer`,
      email: `officer.${category}@civiclens.local`,
      passwordHash: officerHash,
      role: 'officer',
      department: DEPARTMENTS[category],
      isSample: true,
    });
  }

  // One shared "after" photo for sample reports that are fixed; stored in the DB like real photos.
  const after = await Photo.create({ data: PNG_1X1, contentType: 'image/png', size: PNG_1X1.length, isSample: true });
  const reports = await Report.insertMany(SAMPLES.map((s, i) => buildReport(s, i, officers, admin, photoUrl(after._id))));
  return { admins: 1, officers: CATEGORIES.length, reports: reports.length };
}

// CLI: `npm run seed`
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const config = loadConfig();
  if (config.nodeEnv === 'production' && !process.argv.includes('--allow-production')) {
    console.error('Refusing to seed with NODE_ENV=production (pass --allow-production to override).');
    process.exit(1);
  }
  try {
    await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 30000 });
    await Promise.all([Report.init(), Staff.init()]);
    const result = await seedData({
      adminPassword: process.env.SEED_ADMIN_PASSWORD,
      officerPassword: process.env.SEED_OFFICER_PASSWORD,
    });
    console.log('Seeded sample data:', result);
  } catch (err) {
    console.error(`Seed failed: ${err.message}`);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}
