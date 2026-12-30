import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import 'dotenv/config';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import request from 'supertest';

process.env.BCRYPT_ROUNDS = '4'; // fast hashing in tests; read lazily by lib/password.js

const { createApp } = await import('../src/app.js');
const { loadConfig } = await import('../src/config.js');
const { Report } = await import('../src/models/Report.js');
const { Photo } = await import('../src/models/Photo.js');
const { Staff } = await import('../src/models/Staff.js');
const { hashPassword } = await import('../src/lib/password.js');
const { dueAtFor, DEPARTMENTS } = await import('../src/lib/rules.js');
const { seedData } = await import('../src/seed.js');
const { createAnalysisStore } = await import('../src/lib/ai.js');

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
const PW = 'correct-horse-9';
const SECRET = 'test-secret-test-secret';
const A = 'device-aaaaaaaa'; // reporter
const B = 'device-bbbbbbbb'; // supporter
const C = 'device-cccccccc'; // bystander

let app, config;
let admin, roadsOfficer, roadsOfficer2, waterOfficer; // staff docs
let adminTok, roadsTok, roads2Tok, waterTok; // bearer tokens

const base = { title: 'Big pothole', description: 'Deep pothole near the bus stop', category: 'pothole', severity: 'high', lat: 17.385, lng: 78.4867, address: 'MG Road' };

// Returns the test URI, or throws unless it points at a database whose name ends in _test.
function requireTestDbUri() {
  const uri = process.env.MONGODB_URI_TEST;
  if (!uri) throw new Error('MONGODB_URI_TEST is not set in server/.env');
  const match = /^mongodb(?:\+srv)?:\/\/[^/]+\/([^?]*)/.exec(uri);
  const dbName = match ? decodeURIComponent(match[1]) : '';
  if (!dbName.endsWith('_test')) {
    throw new Error('Refusing to run: the MONGODB_URI_TEST database name must end in _test');
  }
  return uri;
}

const create = (device, over = {}, photo = true) => {
  const r = request(app).post('/api/reports').set('x-device-id', device);
  for (const [k, v] of Object.entries({ ...base, ...over })) r.field(k, String(v));
  if (photo) r.attach('photo', PNG, { filename: 'a.png', contentType: 'image/png' });
  return r;
};
const login = (email, password = PW) => request(app).post('/api/auth/login').send({ email, password });
const bearer = (t) => ({ Authorization: `Bearer ${t}` });
const post = (url, tok, body) => request(app).post(url).set(bearer(tok)).send(body ?? {});
const assign = (id, tok, officer) => post(`/api/reports/${id}/assign`, tok, { officerId: String(officer._id) });
const start = (id, tok) => post(`/api/reports/${id}/start`, tok);
const resolve = (id, tok, withPhoto = true) => {
  const r = request(app).post(`/api/reports/${id}/resolve`).set(bearer(tok));
  if (withPhoto) r.attach('resolutionPhoto', PNG, { filename: 'after.png', contentType: 'image/png' });
  return r;
};
const confirm = (id, device) => request(app).post(`/api/reports/${id}/confirm`).set('x-device-id', device);
const reopen = (id, device) => request(app).post(`/api/reports/${id}/reopen`).set('x-device-id', device);

// reported -> assigned -> in_progress -> resolved (by roadsOfficer); A reports, B supports.
async function resolvedReport(over = {}) {
  const { body } = await create(A, over);
  assert.equal(body.status, 'reported', JSON.stringify(body));
  await request(app).post(`/api/reports/${body.id}/support`).set('x-device-id', B);
  await assign(body.id, adminTok, roadsOfficer);
  await start(body.id, roadsTok);
  const res = await resolve(body.id, roadsTok);
  assert.equal(res.status, 200);
  return body.id;
}

before(async () => {
  const uri = requireTestDbUri();
  // CLIENT_DIST points nowhere: these tests exercise the API, not the built web page.
  config = loadConfig({ JWT_SECRET: SECRET, LOGIN_RATE_LIMIT: '1000', CLIENT_DIST: path.join(os.tmpdir(), 'civiclens-no-dist') });
  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 30000 });
  } catch (err) {
    throw new Error(`Could not connect to MONGODB_URI_TEST within 30 seconds: ${err.message}`);
  }
  await Promise.all([Report.init(), Staff.init(), Photo.init()]);
  await Promise.all([Report.deleteMany({}), Staff.deleteMany({}), Photo.deleteMany({})]);

  const passwordHash = await hashPassword(PW);
  const mk = (name, email, role, department) => Staff.create({ name, email, passwordHash, role, department });
  admin = await mk('Alice Admin', 'alice@city.test', 'admin');
  roadsOfficer = await mk('Rohan Roads', 'rohan@city.test', 'officer', DEPARTMENTS.pothole);
  roadsOfficer2 = await mk('Rita Roads', 'rita@city.test', 'officer', DEPARTMENTS.pothole);
  waterOfficer = await mk('Wanda Water', 'wanda@city.test', 'officer', DEPARTMENTS.water);

  app = createApp(config);
  const tok = async (email) => (await login(email)).body.token;
  adminTok = await tok('alice@city.test');
  roadsTok = await tok('rohan@city.test');
  roads2Tok = await tok('rita@city.test');
  waterTok = await tok('wanda@city.test');
});
after(async () => {
  await mongoose.disconnect();
});
beforeEach(async () => {
  await Promise.all([Report.deleteMany({}), Photo.deleteMany({})]);
});

describe('config', () => {
  it('requires JWT_SECRET and has no ADMIN_PIN', () => {
    assert.throws(() => loadConfig({}), /JWT_SECRET/);
    assert.throws(() => loadConfig({ JWT_SECRET: 'short' }), /16/);
    assert.throws(() => loadConfig({ NODE_ENV: 'production', JWT_SECRET: 'x'.repeat(20) }), /32/);
    assert.ok(loadConfig({ NODE_ENV: 'production', JWT_SECRET: 'x'.repeat(32) }));
    assert.equal(loadConfig({ JWT_SECRET: 'x'.repeat(20), ADMIN_PIN: '123456' }).adminPin, undefined);
  });
});

describe('staff login', () => {
  it('returns a 12 hour JWT and the staff summary (no hash)', async () => {
    const res = await login('rohan@city.test');
    assert.equal(res.status, 200);
    const p = jwt.verify(res.body.token, SECRET);
    assert.equal(p.exp - p.iat, 12 * 3600);
    assert.equal(p.sub, String(roadsOfficer._id));
    assert.equal(res.body.staff.role, 'officer');
    assert.equal(res.body.staff.department, DEPARTMENTS.pothole);
    assert.ok(!/passwordHash|\$2[aby]\$/.test(JSON.stringify(res.body)));
    assert.equal((await request(app).get('/api/auth/me').set(bearer(res.body.token))).body.email, 'rohan@city.test');
  });

  it('treats email case-insensitively', async () => {
    assert.equal((await login('  ROHAN@City.Test ')).status, 200);
  });

  it('rejects bad credentials identically for unknown email and wrong password', async () => {
    const wrong = await login('rohan@city.test', 'nope-nope-nope');
    const unknown = await login('ghost@city.test');
    assert.equal(wrong.status, 401);
    assert.equal(unknown.status, 401);
    assert.deepEqual(wrong.body, unknown.body);
  });

  it('validates the body and rejects the old PIN login', async () => {
    assert.equal((await request(app).post('/api/auth/login').send({})).status, 400);
    assert.equal((await request(app).post('/api/auth/login').send({ email: 'not-an-email', password: 'x' })).status, 400);
    assert.equal((await request(app).post('/api/auth/login').send({ email: 'a@b.co', password: 'x', extra: 1 })).status, 400);
    assert.equal((await request(app).post('/api/admin/login').send({ pin: '123456' })).status, 404);
  });

  it('refuses inactive staff, deleted staff, forged and wrong-algorithm tokens', async () => {
    const tmp = await Staff.create({ name: 'Temp', email: 'tmp@city.test', passwordHash: await hashPassword(PW), role: 'admin' });
    const t = (await login('tmp@city.test')).body.token;
    assert.equal((await request(app).get('/api/staff/stats').set(bearer(t))).status, 200);
    await Staff.updateOne({ _id: tmp._id }, { active: false });
    assert.equal((await request(app).get('/api/staff/stats').set(bearer(t))).status, 401);
    assert.equal((await login('tmp@city.test')).status, 401);
    await Staff.deleteOne({ _id: tmp._id });

    const forged = jwt.sign({ role: 'admin' }, 'some-other-secret-value', { subject: String(admin._id) });
    assert.equal((await request(app).get('/api/staff/stats').set(bearer(forged))).status, 401);
    const none = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${Buffer.from(`{"sub":"${admin._id}","role":"admin"}`).toString('base64url')}.`;
    assert.equal((await request(app).get('/api/staff/stats').set(bearer(none))).status, 401);
    const expired = jwt.sign({ role: 'admin' }, SECRET, { subject: String(admin._id), expiresIn: -10 });
    assert.equal((await request(app).get('/api/staff/stats').set(bearer(expired))).status, 401);
  });

  it('trusts the database role, not the role claim in the token', async () => {
    const lying = jwt.sign({ role: 'admin' }, SECRET, { subject: String(roadsOfficer._id), expiresIn: '1h' });
    assert.equal((await request(app).get('/api/staff/stats').set(bearer(lying))).status, 403);
  });

  it('has no public sign-up route', async () => {
    for (const url of ['/api/auth/register', '/api/auth/signup', '/api/staff', '/api/staff/register']) {
      const res = await request(app).post(url).send({ name: 'Eve', email: 'eve@x.co', password: PW, role: 'admin' });
      assert.equal(res.status, 404, url);
    }
    assert.equal(await Staff.countDocuments({ email: 'eve@x.co' }), 0);
  });

  it('rate limits login', async () => {
    const limited = createApp({ ...config, loginRateLimit: 3 });
    const codes = [];
    for (let i = 0; i < 5; i++) codes.push((await request(limited).post('/api/auth/login').send({ email: 'ghost@city.test', password: 'x' })).status);
    assert.deepEqual(codes, [401, 401, 401, 429, 429]);
  });
});

describe('creating reports (citizens, no login)', () => {
  it('creates a report with derived department, dueAt and timeline', async () => {
    const res = await create(A);
    assert.equal(res.status, 201);
    assert.match(res.body.id, /^CL-[A-HJ-NP-Z2-9]{6}$/);
    assert.equal(res.body.department, 'Roads & Transport');
    assert.equal(res.body.status, 'reported');
    assert.equal(res.body.assignedTo, null);
    assert.equal(res.body.lat, base.lat);
    assert.equal(res.body.supporters, 0);
    assert.deepEqual(res.body.timeline.map((t) => [t.status, t.by]), [['reported', 'citizen']]);
    assert.match(res.body.photo, /^\/api\/photos\/[a-f\d]{24}$/);
    const hours = (new Date(res.body.dueAt) - new Date(res.body.createdAt)) / 3.6e6;
    assert.ok(Math.abs(hours - 48) < 0.1, `high pothole due in 48h, got ${hours}`);
  });

  it('category decides department; category+severity decide dueAt', () => {
    const t = new Date('2026-01-01T00:00:00Z');
    assert.ok(dueAtFor('pothole', 'critical', t) < dueAtFor('pothole', 'low', t));
    assert.ok(dueAtFor('garbage', 'medium', t) < dueAtFor('other', 'medium', t));
  });

  it('works without a photo and maps other categories to departments', async () => {
    const res = await create(A, { category: 'water', severity: 'low' }, false);
    assert.equal(res.status, 201);
    assert.equal(res.body.department, 'Water Supply');
    assert.equal(res.body.photo, null);
  });

  it('never exposes device ids or their hashes', async () => {
    const res = await create(A);
    await request(app).post(`/api/reports/${res.body.id}/support`).set('x-device-id', B);
    const get = await request(app).get(`/api/reports/${res.body.id}`).set('x-device-id', A);
    const list = await request(app).get('/api/reports').set('x-device-id', B);
    for (const body of [res.body, get.body, list.body]) {
      const s = JSON.stringify(body);
      assert.ok(!s.includes(A) && !s.includes(B));
      assert.ok(!/reporterKey|supporterKeys|deviceId/.test(s));
    }
    assert.deepEqual(get.body.viewer, { isReporter: true, hasSupported: false });
  });

  it('requires a valid x-device-id', async () => {
    assert.equal((await request(app).post('/api/reports').field('title', 'x')).status, 400);
    assert.equal((await request(app).post('/api/reports').set('x-device-id', 'bad id!').field('title', 'x')).status, 400);
  });

  it('validates input', async () => {
    for (const bad of [
      { title: 'ab' }, { description: 'short' }, { category: 'noise' }, { severity: 'urgent' },
      { lat: 91 }, { lng: 'abc' }, { lat: '' },
    ]) {
      const res = await create(A, bad);
      assert.equal(res.status, 400, JSON.stringify(bad));
      assert.ok(Array.isArray(res.body.details));
    }
    assert.equal((await create(A, { status: 'closed' })).status, 400, 'unknown fields rejected');
    assert.equal((await create(A, { assignedTo: String(roadsOfficer._id) })).status, 400);
    assert.equal(await Report.countDocuments(), 0);
  });

  it('rejects non-image uploads even with an image mimetype', async () => {
    const res = await request(app).post('/api/reports').set('x-device-id', A)
      .field('title', base.title).field('description', base.description).field('category', 'pothole')
      .field('severity', 'low').field('lat', '1').field('lng', '1')
      .attach('photo', Buffer.from('<script>alert(1)</script>'), { filename: 'x.png', contentType: 'image/png' });
    assert.equal(res.status, 400);
  });
});

describe('duplicate detection', () => {
  it('returns 409 with the existing report for same category within 60 m', async () => {
    const first = await create(A);
    const near = await create(B, { lat: base.lat + 0.0003 }); // ~33 m
    assert.equal(near.status, 409);
    assert.equal(near.body.report.id, first.body.id);
    assert.ok(!JSON.stringify(near.body).includes(A));
    assert.equal(await Report.countDocuments(), 1);
  });

  it('allows other categories, or the same category beyond 60 m', async () => {
    await create(A);
    assert.equal((await create(B, { category: 'garbage' })).status, 201);
    assert.equal((await create(B, { lat: base.lat + 0.001 })).status, 201); // ~111 m
  });

  it('ignores reports that are no longer open', async () => {
    const first = await create(A);
    await Report.updateOne({ _id: first.body.id }, { status: 'closed' });
    assert.equal((await create(B)).status, 201);
  });
});

describe('duplicate check can be skipped with notDuplicate', () => {
  it('creates a second report nearby only when notDuplicate=true', async () => {
    const first = await create(A);
    assert.equal(first.status, 201);
    const near = { lat: base.lat + 0.0003 }; // ~33 m away, same category
    assert.equal((await create(B, near)).status, 409);
    assert.equal((await create(B, { ...near, notDuplicate: 'false' })).status, 409, 'false still checks');
    const skipped = await create(B, { ...near, notDuplicate: 'true' });
    assert.equal(skipped.status, 201);
    assert.notEqual(skipped.body.id, first.body.id);
    assert.equal(await Report.countDocuments(), 2);
  });

  it('rejects junk values for notDuplicate', async () => {
    for (const v of ['maybe', '1', 'yes']) {
      assert.equal((await create(A, { notDuplicate: v })).status, 400, v);
    }
    assert.equal(await Report.countDocuments(), 0);
  });

  it('does not weaken other validation when skipping', async () => {
    assert.equal((await create(A, { notDuplicate: 'true', title: 'ab' })).status, 400);
    const noDevice = await request(app).post('/api/reports').field('notDuplicate', 'true');
    assert.equal(noDevice.status, 400);
  });
});

describe('photos live in MongoDB and are served from /api/photos', () => {
  it('stores a report photo in the database and serves it with safe headers', async () => {
    const res = await create(A);
    assert.match(res.body.photo, /^\/api\/photos\/[a-f\d]{24}$/);
    assert.equal(await Photo.countDocuments(), 1);

    const img = await request(app).get(res.body.photo).buffer(true).parse((r, cb) => {
      const chunks = [];
      r.on('data', (c) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    assert.equal(img.status, 200);
    assert.ok(img.body.equals(PNG), 'same bytes back');
    assert.equal(img.headers['content-type'], 'image/png');
    assert.equal(img.headers['x-content-type-options'], 'nosniff');
    assert.match(img.headers['cache-control'], /public/);
    assert.match(img.headers['cache-control'], /max-age=31536000/);
    assert.match(img.headers['cache-control'], /immutable/);
    assert.ok(img.headers.etag);

    const again = await request(app).get(res.body.photo).set('If-None-Match', img.headers.etag);
    assert.equal(again.status, 304, 'conditional request');
    assert.equal((await request(app).head(res.body.photo)).status, 200);
  });

  it('serves the real type, whatever the client claimed', async () => {
    const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40, 7)]);
    const r = await request(app).post('/api/reports').set('x-device-id', A)
      .field('title', base.title).field('description', base.description).field('category', 'pothole')
      .field('severity', 'low').field('lat', '10').field('lng', '10')
      .attach('photo', JPEG, { filename: 'evil.html', contentType: 'text/html' });
    assert.equal(r.status, 201);
    const img = await request(app).get(r.body.photo);
    assert.equal(img.headers['content-type'], 'image/jpeg');
    assert.equal(img.headers['x-content-type-options'], 'nosniff');
  });

  it('stores the after photo too, and no photo means null', async () => {
    const id = await resolvedReport();
    const r = (await request(app).get(`/api/reports/${id}`)).body;
    assert.match(r.photo, /^\/api\/photos\//);
    assert.match(r.resolutionPhoto, /^\/api\/photos\//);
    assert.notEqual(r.photo, r.resolutionPhoto);
    assert.equal(await Photo.countDocuments(), 2);
    assert.equal((await request(app).get(r.resolutionPhoto)).status, 200);
    const none = await create(B, { category: 'water', lat: 50, lng: 50 }, false);
    assert.equal(none.body.photo, null);
  });

  it('returns JSON 404 for unknown or malformed ids', async () => {
    const missing = await request(app).get('/api/photos/5f1d7f3b9d3e2a0017a1b2c3');
    assert.equal(missing.status, 404);
    assert.match(missing.headers['content-type'], /json/);
    assert.equal((await request(app).get('/api/photos/not-an-id')).status, 404);
    assert.equal((await request(app).get('/api/photos/')).status, 404);
  });

  it('limits photos to 2 MB and creates nothing when too big', async () => {
    const limit = 2 * 1024 * 1024;
    const big = Buffer.concat([PNG, Buffer.alloc(limit)]); // header + 2 MB: over the limit
    const res = await request(app).post('/api/reports').set('x-device-id', A)
      .field('title', base.title).field('description', base.description).field('category', 'pothole')
      .field('severity', 'low').field('lat', '1').field('lng', '1')
      .attach('photo', big, { filename: 'big.png', contentType: 'image/png' });
    assert.equal(res.status, 400);
    assert.match(res.body.error, /2 MB/);
    assert.equal(await Report.countDocuments(), 0);
    assert.equal(await Photo.countDocuments(), 0);

    const ok = Buffer.concat([PNG, Buffer.alloc(limit - PNG.length)]); // exactly 2 MB
    assert.equal((await create(A, { lat: 2, lng: 2 }, false).attach('photo', ok, { filename: 'ok.png', contentType: 'image/png' })).status, 201);
  });

  it('no longer serves /uploads', async () => {
    assert.equal((await request(app).get('/uploads/anything.png')).status, 404);
  });
});

describe('AI analysis attached to reports', () => {
  const canned = { source: 'gemini', isCivicIssue: true, category: 'drainage', severity: 'critical', confidence: 0.77, title: 'T', description: 'D', reason: 'R' };
  const img = (r) => r.attach('image', PNG, { filename: 'a.png', contentType: 'image/png' });
  let aiApp, store;
  beforeEach(() => {
    store = createAnalysisStore();
    aiApp = createApp(config, { analyser: async () => canned, analyses: store });
  });
  const createWith = (analysisId, over = {}) => {
    const r = request(aiApp).post('/api/reports').set('x-device-id', A);
    for (const [k, v] of Object.entries({ ...base, ...over, ...(analysisId ? { analysisId } : {}) })) r.field(k, String(v));
    return r;
  };

  it('stores the server-side AI category, severity, confidence and source, once', async () => {
    const { body: a } = await img(request(aiApp).post('/api/analyse'));
    assert.equal(a.source, 'gemini');
    // citizen picks different values and tries to smuggle fake AI fields
    const res = await createWith(a.analysisId, { category: 'pothole', severity: 'low' });
    assert.equal(res.status, 201);
    assert.equal(res.body.category, 'pothole', "citizen's own choice is kept");
    assert.deepEqual(res.body.ai, { category: 'drainage', severity: 'critical', confidence: 0.77, source: 'gemini' });
    const stored = await Report.findById(res.body.id);
    assert.equal(stored.ai.source, 'gemini');
    assert.equal(stored.ai.confidence, 0.77);

    // single use
    const again = await createWith(a.analysisId, { lat: 40, lng: 70 });
    assert.equal(again.status, 400);
  });

  it('rejects client-supplied ai fields and unknown, malformed or expired ids', async () => {
    for (const f of [{ ai: '{"source":"gemini"}' }, { confidence: '1' }, { source: 'gemini' }]) {
      assert.equal((await createWith(null, f)).status, 400, JSON.stringify(f));
    }
    assert.equal((await createWith('not-a-uuid')).status, 400);
    assert.equal((await createWith('3f2b8c1e-9d4a-4f6b-8a1c-2e7d5b9a0c11')).status, 400);
    const { body: a } = await img(request(aiApp).post('/api/analyse'));
    store.take(a.analysisId);
    assert.equal((await createWith(a.analysisId)).status, 400, 'used/expired id');
    assert.equal(await Report.countDocuments(), 0);
  });

  it('keeps keyword results labelled as keywords', async () => {
    const kw = createApp(config, { analyser: async () => ({ ...canned, source: 'keywords', confidence: 0.3 }), analyses: store });
    const { body: a } = await img(request(kw).post('/api/analyse'));
    const res = await createWith(a.analysisId);
    assert.equal(res.body.ai.source, 'keywords');
  });

  it('does not use up the analysis when the report is a duplicate', async () => {
    await create(B);
    const { body: a } = await img(request(aiApp).post('/api/analyse'));
    assert.equal((await createWith(a.analysisId)).status, 409);
    assert.ok(store.peek(a.analysisId));
  });

  it('leaves ai absent when no analysis was used', async () => {
    const res = await create(A);
    assert.equal(res.body.ai, undefined);
  });
});

describe('supporting', () => {
  it('lets a device support once, but not the reporter or twice', async () => {
    const { body } = await create(A);
    const s1 = await request(app).post(`/api/reports/${body.id}/support`).set('x-device-id', B);
    assert.equal(s1.status, 200);
    assert.equal(s1.body.supporters, 1);
    assert.equal(s1.body.viewer.hasSupported, true);
    assert.equal((await request(app).post(`/api/reports/${body.id}/support`).set('x-device-id', B)).status, 409);
    assert.equal((await request(app).post(`/api/reports/${body.id}/support`).set('x-device-id', A)).status, 409);
    assert.equal((await request(app).post(`/api/reports/${body.id}/support`)).status, 400);
    assert.equal((await request(app).post('/api/reports/CL-AAAAAA/support').set('x-device-id', B)).status, 404);
  });

  it('counts concurrent duplicate supports once', async () => {
    const { body } = await create(A);
    const rs = await Promise.all(Array.from({ length: 5 }, () => request(app).post(`/api/reports/${body.id}/support`).set('x-device-id', B)));
    assert.equal(rs.filter((r) => r.status === 200).length, 1);
    assert.equal((await request(app).get(`/api/reports/${body.id}`)).body.supporters, 1);
  });
});

describe('full lifecycle', () => {
  it('reported > assigned > in_progress > resolved > closed', async () => {
    const { body } = await create(A);
    const id = body.id;
    await request(app).post(`/api/reports/${id}/support`).set('x-device-id', B);

    const assigned = await assign(id, adminTok, roadsOfficer);
    assert.equal(assigned.status, 200);
    assert.equal(assigned.body.status, 'assigned');
    assert.equal(assigned.body.assignedTo.name, 'Rohan Roads');

    const started = await start(id, roadsTok);
    assert.equal(started.body.status, 'in_progress');

    assert.equal((await resolve(id, roadsTok, false)).status, 400, 'after photo required');
    const resolved = await resolve(id, roadsTok);
    assert.equal(resolved.status, 200);
    assert.match(resolved.body.resolutionPhoto, /^\/api\/photos\/[a-f\d]{24}$/);

    const closed = await confirm(id, B); // supporter confirms
    assert.equal(closed.status, 200);
    assert.equal(closed.body.status, 'closed');
    assert.deepEqual(closed.body.timeline.map((t) => t.status), ['reported', 'assigned', 'in_progress', 'resolved', 'closed']);
    assert.deepEqual(closed.body.timeline.map((t) => t.by), ['citizen', 'admin', 'officer', 'officer', 'citizen']);

    // terminal
    assert.equal((await reopen(id, A)).status, 409);
    assert.equal((await assign(id, adminTok, roadsOfficer2)).status, 409);
    assert.equal((await post(`/api/reports/${id}/reject`, adminTok, { reason: 'too late' })).status, 409);
  });

  it('cannot skip steps', async () => {
    const { body } = await create(A);
    assert.equal((await start(body.id, roadsTok)).status, 403, 'unassigned report is not theirs');
    await assign(body.id, adminTok, roadsOfficer);
    assert.equal((await resolve(body.id, roadsTok)).status, 409, 'must start first');
    await start(body.id, roadsTok);
    assert.equal((await start(body.id, roadsTok)).status, 409, 'cannot start twice');
    assert.equal((await confirm(body.id, A)).status, 409, 'cannot confirm before resolved');
  });

  it('reopen returns to in_progress with the same officer and a fresh dueAt', async () => {
    const id = await resolvedReport();
    const before = await Report.findById(id);
    assert.equal((await reopen(id, C)).status, 403);
    const re = await reopen(id, A);
    assert.equal(re.status, 200);
    assert.equal(re.body.status, 'in_progress');
    assert.equal(re.body.timeline.at(-1).by, 'citizen');
    assert.ok(new Date(re.body.dueAt) >= before.dueAt);
    const after = await Report.findById(id);
    assert.ok(after.assignedTo.equals(roadsOfficer._id), 'same officer');
    // and it is back on that officer's list, and they can resolve it again
    const mine = await request(app).get('/api/staff/reports?status=in_progress').set(bearer(roadsTok));
    assert.deepEqual(mine.body.items.map((r) => r.id), [id]);
    assert.equal((await resolve(id, roadsTok)).status, 200);
  });

  it('a supporter can reopen too', async () => {
    const id = await resolvedReport();
    assert.equal((await reopen(id, B)).status, 200);
  });
});

describe('role enforcement: citizens', () => {
  it('are refused every staff endpoint (401), even with a device id', async () => {
    const { body } = await create(A);
    const id = body.id;
    const calls = [
      ['post', `/api/reports/${id}/assign`, { officerId: String(roadsOfficer._id) }],
      ['post', `/api/reports/${id}/reject`, { reason: 'nope nope' }],
      ['post', `/api/reports/${id}/start`, {}],
      ['post', `/api/reports/${id}/resolve`, {}],
      ['get', '/api/staff/reports'],
      ['get', '/api/staff/officers'],
      ['get', '/api/staff/stats'],
      ['get', '/api/auth/me'],
    ];
    for (const [m, url, b] of calls) {
      const res = await request(app)[m](url).set('x-device-id', A).send(b);
      assert.equal(res.status, 401, `${m} ${url}`);
    }
    assert.equal((await request(app).patch(`/api/reports/${id}/status`).send({ status: 'closed' })).status, 404, 'old status route is gone');
  });

  it('only the reporter or a supporter can confirm; bystanders cannot', async () => {
    const id = await resolvedReport();
    assert.equal((await confirm(id, C)).status, 403);
    assert.equal((await request(app).post(`/api/reports/${id}/confirm`)).status, 400);
    assert.equal((await confirm(id, A)).status, 200);
  });
});

describe('role enforcement: officers', () => {
  it('cannot use admin endpoints or reject', async () => {
    const { body } = await create(A);
    assert.equal((await assign(body.id, roadsTok, roadsOfficer)).status, 403);
    assert.equal((await post(`/api/reports/${body.id}/reject`, roadsTok, { reason: 'not my job' })).status, 403);
    for (const url of ['/api/staff/stats', '/api/staff/officers']) {
      assert.equal((await request(app).get(url).set(bearer(roadsTok))).status, 403, url);
    }
    assert.equal((await Report.findById(body.id)).status, 'reported');
  });

  it('cannot act on reports assigned to someone else or to nobody', async () => {
    const { body } = await create(A);
    const id = body.id;
    await assign(id, adminTok, roadsOfficer);
    assert.equal((await start(id, roads2Tok)).status, 403, 'same dept, other officer');
    assert.equal((await start(id, waterTok)).status, 403, 'other dept');
    await start(id, roadsTok);
    assert.equal((await resolve(id, roads2Tok)).status, 403);
    assert.equal((await resolve(id, waterTok)).status, 403);
    assert.equal((await Report.findById(id)).status, 'in_progress');
  });

  it('only see their own assigned reports in the staff list', async () => {
    const r1 = (await create(A)).body.id;
    await create(A, { category: 'garbage', lat: 18, lng: 79 });
    const w = (await create(A, { category: 'water', lat: 19, lng: 80 })).body.id;
    await assign(r1, adminTok, roadsOfficer);
    await assign(w, adminTok, waterOfficer);

    const mine = await request(app).get('/api/staff/reports').set(bearer(roadsTok));
    assert.deepEqual(mine.body.items.map((r) => r.id), [r1]);
    // filters cannot widen their view
    for (const qs of ['?unassigned=true', `?assignedTo=${waterOfficer._id}`, `?department=${encodeURIComponent(DEPARTMENTS.water)}`]) {
      const res = await request(app).get(`/api/staff/reports${qs}`).set(bearer(roadsTok));
      assert.ok(res.body.items.every((r) => r.id === r1), qs);
    }
    const all = await request(app).get('/api/staff/reports').set(bearer(adminTok));
    assert.equal(all.body.total, 3);
  });

  it('see staff names on their own report but not on others', async () => {
    const id = (await create(A)).body.id;
    await assign(id, adminTok, roadsOfficer);
    const own = await request(app).get(`/api/reports/${id}`).set(bearer(roadsTok));
    assert.equal(own.body.assignedTo.name, 'Rohan Roads');
    const other = await request(app).get(`/api/reports/${id}`).set(bearer(waterTok));
    assert.ok(!JSON.stringify(other.body).includes('Rohan'));
  });

  it('cannot close or reopen a report, even a resolved one', async () => {
    const id = await resolvedReport();
    for (const tok of [roadsTok, roads2Tok, waterTok]) {
      // token alone: citizen routes need a device id and ignore staff tokens
      assert.equal((await request(app).post(`/api/reports/${id}/confirm`).set(bearer(tok))).status, 400);
      assert.equal((await request(app).post(`/api/reports/${id}/reopen`).set(bearer(tok))).status, 400);
      // token plus a device id that is not the reporter/supporter
      assert.equal((await request(app).post(`/api/reports/${id}/confirm`).set(bearer(tok)).set('x-device-id', C)).status, 403);
      assert.equal((await request(app).post(`/api/reports/${id}/reopen`).set(bearer(tok)).set('x-device-id', C)).status, 403);
    }
    assert.equal((await Report.findById(id)).status, 'resolved');
  });
});

describe('role enforcement: admins', () => {
  it('cannot start, resolve, confirm or reopen', async () => {
    const id = await resolvedReport();
    assert.equal((await start(id, adminTok)).status, 403);
    assert.equal((await resolve(id, adminTok)).status, 403);
    assert.equal((await request(app).post(`/api/reports/${id}/confirm`).set(bearer(adminTok))).status, 400);
    assert.equal((await request(app).post(`/api/reports/${id}/reopen`).set(bearer(adminTok))).status, 400);
    assert.equal((await request(app).post(`/api/reports/${id}/confirm`).set(bearer(adminTok)).set('x-device-id', C)).status, 403);
    assert.equal((await Report.findById(id)).status, 'resolved');

    const fresh = (await create(A, { category: 'garbage', lat: 18, lng: 79 })).body.id;
    await assign(fresh, adminTok, (await Staff.create({ name: 'G', email: 'g@city.test', passwordHash: 'x', role: 'officer', department: DEPARTMENTS.garbage })));
    assert.equal((await start(fresh, adminTok)).status, 403, 'admin cannot start even assigned work');
    await Staff.deleteOne({ email: 'g@city.test' });
  });
});

describe('admin: assignment', () => {
  it('assigns and reassigns only within the report department', async () => {
    const id = (await create(A)).body.id;
    assert.equal((await assign(id, adminTok, waterOfficer)).status, 400, 'wrong department');
    assert.equal((await assign(id, adminTok, admin)).status, 404, 'admins are not assignable');
    assert.equal((await post(`/api/reports/${id}/assign`, adminTok, { officerId: 'nope' })).status, 400);
    assert.equal((await post(`/api/reports/${id}/assign`, adminTok, { officerId: '5f1d7f3b9d3e2a0017a1b2c3' })).status, 404);

    assert.equal((await assign(id, adminTok, roadsOfficer)).status, 200);
    assert.equal((await assign(id, adminTok, roadsOfficer)).status, 409, 'already theirs');
    const re = await assign(id, adminTok, roadsOfficer2);
    assert.equal(re.status, 200);
    assert.equal(re.body.status, 'assigned');
    assert.equal(re.body.assignedTo.name, 'Rita Roads');
    assert.equal((await start(id, roadsTok)).status, 403, 'previous officer lost access');
    assert.equal((await start(id, roads2Tok)).status, 200);

    // reassign mid-work keeps in_progress
    const mid = await assign(id, adminTok, roadsOfficer);
    assert.equal(mid.body.status, 'in_progress');
    assert.equal(mid.body.timeline.at(-1).note, 'Reassigned to another officer');
  });

  it('refuses inactive officers and resolved reports', async () => {
    const id = (await create(A)).body.id;
    await Staff.updateOne({ _id: roadsOfficer2._id }, { active: false });
    assert.equal((await assign(id, adminTok, roadsOfficer2)).status, 404);
    await Staff.updateOne({ _id: roadsOfficer2._id }, { active: true });
    const done = await resolvedReport({ lat: 30, lng: 90 }); // away from the open report above
    assert.equal((await assign(done, adminTok, roadsOfficer2)).status, 409);
  });

  it('lists officers, filterable by department', async () => {
    const all = await request(app).get('/api/staff/officers').set(bearer(adminTok));
    assert.equal(all.status, 200);
    assert.equal(all.body.items.length, 3);
    const roads = await request(app).get(`/api/staff/officers?department=${encodeURIComponent(DEPARTMENTS.pothole)}`).set(bearer(adminTok));
    assert.deepEqual(roads.body.items.map((o) => o.name).sort(), ['Rita Roads', 'Rohan Roads']);
    assert.ok(!JSON.stringify(all.body).match(/passwordHash|\$2[aby]\$/));
    assert.equal((await request(app).get('/api/staff/officers?department=Nope').set(bearer(adminTok))).status, 400);
  });
});

describe('admin: reject', () => {
  it('needs a reason and works only from reported or assigned', async () => {
    const a = (await create(A)).body.id;
    assert.equal((await post(`/api/reports/${a}/reject`, adminTok, {})).status, 400);
    assert.equal((await post(`/api/reports/${a}/reject`, adminTok, { reason: 'x' })).status, 400);
    const rej = await post(`/api/reports/${a}/reject`, adminTok, { reason: 'Not a municipal issue' });
    assert.equal(rej.status, 200);
    assert.equal(rej.body.status, 'rejected');
    assert.equal(rej.body.rejectionReason, 'Not a municipal issue');
    assert.equal(rej.body.timeline.at(-1).by, 'admin');
    assert.equal((await post(`/api/reports/${a}/reject`, adminTok, { reason: 'again again' })).status, 409);
    assert.equal((await assign(a, adminTok, roadsOfficer)).status, 409);
    assert.equal((await create(B)).status, 201, 'rejected reports no longer block new ones');

    const b = (await create(A, { category: 'garbage', lat: 18, lng: 79 })).body.id;
    const gOfficer = await Staff.create({ name: 'G', email: 'g2@city.test', passwordHash: 'x', role: 'officer', department: DEPARTMENTS.garbage });
    await assign(b, adminTok, gOfficer);
    assert.equal((await post(`/api/reports/${b}/reject`, adminTok, { reason: 'Duplicate of other' })).status, 200, 'assigned can be rejected');

    const c = (await create(A, { category: 'water', lat: 19, lng: 80 })).body.id;
    await assign(c, adminTok, waterOfficer);
    await start(c, waterTok);
    assert.equal((await post(`/api/reports/${c}/reject`, adminTok, { reason: 'too late now' })).status, 409, 'in_progress cannot be rejected');
    await Staff.deleteOne({ email: 'g2@city.test' });
  });
});

describe('admin: stats', () => {
  it('counts open, unassigned, overdue and awaiting citizen', async () => {
    const r1 = (await create(A)).body.id; // stays unassigned
    const r2 = (await create(A, { category: 'garbage', lat: 18, lng: 79 })).body.id; // unassigned + overdue
    const r3 = (await create(A, { category: 'water', lat: 19, lng: 80 })).body.id; // assigned
    await create(A, { category: 'drainage', lat: 20, lng: 81 }); // unassigned
    await assign(r3, adminTok, waterOfficer);
    await Report.updateOne({ _id: r2 }, { dueAt: new Date(Date.now() - 3600 * 1000) });
    // one resolved => awaiting citizen, not open
    await resolvedReport({ lat: 30, lng: 90 });

    const s = await request(app).get('/api/staff/stats').set(bearer(adminTok));
    assert.equal(s.status, 200);
    assert.deepEqual(s.body, { open: 4, unassigned: 3, overdue: 1, awaitingCitizen: 1 });

    const un = await request(app).get('/api/staff/reports?unassigned=true').set(bearer(adminTok));
    assert.equal(un.body.total, 3);
    assert.ok([r1, r2].every((id) => un.body.items.some((r) => r.id === id)));
    const od = await request(app).get('/api/staff/reports?overdue=true').set(bearer(adminTok));
    assert.deepEqual(od.body.items.map((r) => r.id), [r2]);
  });
});

describe('privacy of staff details', () => {
  it('public responses show only role and department, never names, emails or ids', async () => {
    const id = await resolvedReport();
    const pub = [
      await request(app).get(`/api/reports/${id}`),
      await request(app).get(`/api/reports/${id}`).set('x-device-id', A),
      await request(app).get(`/api/reports/${id}`).set(bearer(waterTok)), // staff, but not theirs
      await request(app).get('/api/reports'),
      await confirm(id, A),
    ];
    for (const res of pub) {
      const s = JSON.stringify(res.body);
      assert.ok(!/Rohan|Alice|actorName|city\.test/.test(s), s);
      assert.ok(!s.includes(String(roadsOfficer._id)) && !s.includes(String(admin._id)));
    }
    const detail = pub[0].body;
    assert.deepEqual(detail.assignedTo, { role: 'officer', department: DEPARTMENTS.pothole });
    assert.deepEqual(detail.timeline.find((t) => t.status === 'assigned'), {
      status: 'assigned', at: detail.timeline[1].at, by: 'admin', note: 'Assigned to an officer',
    });
    assert.equal(detail.timeline.find((t) => t.status === 'in_progress').department, DEPARTMENTS.pothole);
  });

  it('staff views include names', async () => {
    const id = (await create(A)).body.id;
    await assign(id, adminTok, roadsOfficer);
    const v = await request(app).get(`/api/reports/${id}`).set(bearer(adminTok));
    assert.equal(v.body.timeline.at(-1).actorName, 'Alice Admin');
    assert.equal(v.body.assignedTo.name, 'Rohan Roads');
  });
});

describe('listing', () => {
  it('filters, paginates and validates query', async () => {
    await create(A);
    await create(A, { category: 'garbage', lat: 18, lng: 79 });
    await create(A, { category: 'water', severity: 'critical', lat: 19, lng: 80 });
    assert.equal((await request(app).get('/api/reports')).body.total, 3);
    assert.equal((await request(app).get('/api/reports?category=garbage')).body.items.length, 1);
    assert.equal((await request(app).get('/api/reports?limit=2&page=2')).body.items.length, 1);
    assert.equal((await request(app).get('/api/reports?lat=18&lng=79&radius=500')).body.total, 1);
    assert.equal((await request(app).get('/api/reports?status=acknowledged')).status, 400, 'old status is gone');
    assert.equal((await request(app).get('/api/reports?category=nope')).status, 400);
    assert.equal((await request(app).get('/api/reports?limit=1000')).status, 400);
    assert.equal((await request(app).get('/api/reports?lat=18')).status, 400);
    assert.equal((await request(app).get('/api/reports?$where=1')).status, 400);
    const q = await request(app).get('/api/staff/reports?status=bogus').set(bearer(adminTok));
    assert.equal(q.status, 400);
  });
});

describe('seed', () => {
  it('creates 1 admin, 1 officer per department and 12 sample reports; re-running replaces only sample data', async () => {
    await Staff.deleteMany({ isSample: true });
    const real = (await create(A, { category: 'garbage', lat: 25, lng: 85 })).body;
    const realReport = real.id;
    const args = { adminPassword: 'seed-admin-pw', officerPassword: 'seed-officer-pw' };

    const first = await seedData(args);
    assert.deepEqual(first, { admins: 1, officers: 6, reports: 12 });
    const ids1 = (await Report.find({ isSample: true }).select('_id')).map((r) => r._id).sort();
    assert.equal(ids1.length, 12);
    const depts = (await Staff.find({ isSample: true, role: 'officer' })).map((s) => s.department).sort();
    assert.deepEqual(depts, Object.values(DEPARTMENTS).sort());
    assert.equal(await Photo.countDocuments({ isSample: true }), 1, 'sample after-photo lives in the database');

    // sample accounts can log in with the seeded passwords; different per role
    assert.equal((await login('admin@civiclens.local', 'seed-admin-pw')).body.staff.role, 'admin');
    assert.equal((await login('officer.pothole@civiclens.local', 'seed-officer-pw')).status, 200);
    assert.equal((await login('officer.pothole@civiclens.local', 'seed-admin-pw')).status, 401);

    // sample data is consistent: resolved ones have after photos, assigned ones have an officer in the right department
    for (const r of await Report.find({ isSample: true }).populate('assignedTo')) {
      if (['resolved', 'closed'].includes(r.status)) {
        assert.match(r.resolutionPhoto, /^\/api\/photos\/[a-f\d]{24}$/);
        assert.equal((await request(app).get(r.resolutionPhoto)).status, 200, 'sample photo is servable');
      }
      if (r.assignedTo) assert.equal(r.assignedTo.department, r.department);
      if (r.status === 'reported') assert.equal(r.assignedTo, null);
    }
    const stats = (await request(app).get('/api/staff/stats').set(bearer(adminTok))).body;
    assert.ok(stats.overdue >= 1 && stats.awaitingCitizen >= 1);

    const second = await seedData(args);
    assert.deepEqual(second, first);
    assert.equal(await Report.countDocuments({ isSample: true }), 12);
    assert.equal(await Staff.countDocuments({ isSample: true }), 7);
    const ids2 = (await Report.find({ isSample: true }).select('_id')).map((r) => r._id).sort();
    assert.notDeepEqual(ids1, ids2, 'sample reports were replaced, not duplicated');

    assert.equal(await Photo.countDocuments({ isSample: true }), 1, 'sample photos replaced, not piled up');

    // real data untouched
    assert.ok(await Report.exists({ _id: realReport, isSample: false }));
    assert.equal((await request(app).get(real.photo)).status, 200, "the real report's photo survived");
    assert.ok(await Staff.exists({ email: 'alice@city.test' }));
    assert.equal((await login('alice@city.test')).status, 200);

    await Staff.deleteMany({ isSample: true });
  });

  it('refuses to overwrite a real account with a sample email, and short passwords', async () => {
    await Staff.deleteMany({ isSample: true });
    await Staff.create({ name: 'Real', email: 'admin@civiclens.local', passwordHash: 'x', role: 'admin' });
    await assert.rejects(seedData({ adminPassword: 'seed-admin-pw', officerPassword: 'seed-officer-pw' }), /real account/);
    assert.equal(await Staff.countDocuments({ isSample: true }), 0);
    await Staff.deleteOne({ email: 'admin@civiclens.local' });
    await assert.rejects(seedData({ adminPassword: 'short', officerPassword: 'seed-officer-pw' }), /SEED_ADMIN_PASSWORD/);
    await assert.rejects(seedData({ adminPassword: 'seed-admin-pw', officerPassword: '' }), /SEED_OFFICER_PASSWORD/);
  });
});
