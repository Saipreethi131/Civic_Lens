import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import mongoose from 'mongoose';
import request from 'supertest';
import 'dotenv/config';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { Report } from '../src/models/Report.js';
import { dueAtFor } from '../src/lib/rules.js';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
const PIN = '482913';
const A = 'device-aaaaaaaa';
const B = 'device-bbbbbbbb';
const C = 'device-cccccccc';

let app, uploadDir;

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

const base = { title: 'Big pothole', description: 'Deep pothole near the bus stop', category: 'pothole', severity: 'high', lat: 17.385, lng: 78.4867, address: 'MG Road' };

const create = (device, over = {}, photo = true) => {
  const r = request(app).post('/api/reports').set('x-device-id', device);
  for (const [k, v] of Object.entries({ ...base, ...over })) r.field(k, String(v));
  if (photo) r.attach('photo', PNG, { filename: 'a.png', contentType: 'image/png' });
  return r;
};
const login = async () => (await request(app).post('/api/admin/login').send({ pin: PIN })).body.token;
const setStatus = (token, id, status, extra = {}, file = false) => {
  const r = request(app).patch(`/api/reports/${id}/status`).set('Authorization', `Bearer ${token}`).field('status', status);
  for (const [k, v] of Object.entries(extra)) r.field(k, v);
  if (file) r.attach('resolutionPhoto', PNG, { filename: 'after.png', contentType: 'image/png' });
  return r;
};

before(async () => {
  const uri = requireTestDbUri();
  uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cl-up-'));
  const config = loadConfig({ ADMIN_PIN: PIN, JWT_SECRET: 'test-secret-test-secret', UPLOAD_DIR: uploadDir, LOGIN_RATE_LIMIT: '1000' });
  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
  } catch (err) {
    throw new Error(`Could not connect to MONGODB_URI_TEST within 10 seconds: ${err.message}`);
  }
  await Report.init();
  app = createApp(config);
});
after(async () => {
  await mongoose.disconnect();
  fs.rmSync(uploadDir, { recursive: true, force: true });
});
beforeEach(async () => {
  await Report.deleteMany({});
});

describe('creating reports', () => {
  it('creates a report with derived department, dueAt and timeline', async () => {
    const res = await create(A);
    assert.equal(res.status, 201);
    assert.match(res.body.id, /^CL-[A-HJ-NP-Z2-9]{6}$/);
    assert.equal(res.body.department, 'Roads & Transport');
    assert.equal(res.body.status, 'reported');
    assert.equal(res.body.lat, base.lat);
    assert.equal(res.body.supporters, 0);
    assert.equal(res.body.timeline.length, 1);
    assert.match(res.body.photo, /^\/uploads\/.+\.png$/);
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
    const r1 = await request(app).post('/api/reports').field('title', 'x');
    assert.equal(r1.status, 400);
    const r2 = await request(app).post('/api/reports').set('x-device-id', 'bad id!').field('title', 'x');
    assert.equal(r2.status, 400);
  });

  it('validates input', async () => {
    for (const bad of [
      { title: 'ab' },
      { description: 'short' },
      { category: 'noise' },
      { severity: 'urgent' },
      { lat: 91 },
      { lng: 'abc' },
      { lat: '' },
    ]) {
      const res = await create(A, bad);
      assert.equal(res.status, 400, JSON.stringify(bad));
      assert.ok(Array.isArray(res.body.details));
    }
    const extra = await create(A, { status: 'closed' });
    assert.equal(extra.status, 400, 'unknown fields rejected');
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

describe('official login', () => {
  it('rejects wrong PIN and missing/forged tokens', async () => {
    assert.equal((await request(app).post('/api/admin/login').send({ pin: '000000' })).status, 401);
    assert.equal((await request(app).post('/api/admin/login').send({})).status, 400);
    const { body } = await create(A);
    assert.equal((await request(app).patch(`/api/reports/${body.id}/status`).field('status', 'acknowledged')).status, 401);
    assert.equal((await setStatus('garbage.token.here', body.id, 'acknowledged')).status, 401);
  });
});

describe('full lifecycle', () => {
  it('reported > acknowledged > in_progress > resolved > closed', async () => {
    const token = await login();
    const { body } = await create(A);
    const id = body.id;
    await request(app).post(`/api/reports/${id}/support`).set('x-device-id', B);

    // cannot skip steps
    assert.equal((await setStatus(token, id, 'in_progress')).status, 409);
    assert.equal((await setStatus(token, id, 'acknowledged')).body.status, 'acknowledged');
    assert.equal((await setStatus(token, id, 'in_progress', { note: 'Crew dispatched' })).body.status, 'in_progress');

    // resolving needs an after photo
    const noPhoto = await setStatus(token, id, 'resolved');
    assert.equal(noPhoto.status, 400);
    const resolved = await setStatus(token, id, 'resolved', {}, true);
    assert.equal(resolved.status, 200);
    assert.match(resolved.body.resolutionPhoto, /^\/uploads\/.+\.png$/);

    // outsiders cannot confirm; officials cannot close
    assert.equal((await request(app).post(`/api/reports/${id}/confirm`).set('x-device-id', C)).status, 403);
    assert.equal((await setStatus(token, id, 'closed')).status, 409);

    // supporter confirms
    const closed = await request(app).post(`/api/reports/${id}/confirm`).set('x-device-id', B);
    assert.equal(closed.status, 200);
    assert.equal(closed.body.status, 'closed');
    assert.deepEqual(closed.body.timeline.map((t) => t.status), ['reported', 'acknowledged', 'in_progress', 'resolved', 'closed']);
    assert.deepEqual(closed.body.timeline.map((t) => t.by), ['citizen', 'official', 'official', 'official', 'citizen']);

    // closed is terminal
    assert.equal((await request(app).post(`/api/reports/${id}/reopen`).set('x-device-id', A)).status, 409);
    assert.equal((await setStatus(token, id, 'acknowledged')).status, 409);
  });

  it('lets the reporter reopen a resolved report, resetting dueAt', async () => {
    const token = await login();
    const { body } = await create(A);
    for (const s of ['acknowledged', 'in_progress']) await setStatus(token, body.id, s);
    await setStatus(token, body.id, 'resolved', {}, true);
    assert.equal((await request(app).post(`/api/reports/${body.id}/reopen`).set('x-device-id', C)).status, 403);
    const re = await request(app).post(`/api/reports/${body.id}/reopen`).set('x-device-id', A).send({ note: 'Still broken' });
    assert.equal(re.status, 200);
    assert.equal(re.body.status, 'in_progress');
    assert.equal(re.body.timeline.at(-1).note, 'Still broken');
    assert.ok(new Date(re.body.dueAt) > new Date(body.dueAt));
    // confirm is not possible while in progress
    assert.equal((await request(app).post(`/api/reports/${body.id}/confirm`).set('x-device-id', A)).status, 409);
  });

  it('rejects with a mandatory reason and then is terminal', async () => {
    const token = await login();
    const { body } = await create(A);
    assert.equal((await setStatus(token, body.id, 'rejected')).status, 400);
    const rej = await setStatus(token, body.id, 'rejected', { reason: 'Not a municipal issue' });
    assert.equal(rej.status, 200);
    assert.equal(rej.body.rejectionReason, 'Not a municipal issue');
    assert.equal(rej.body.timeline.at(-1).note, 'Not a municipal issue');
    assert.equal((await setStatus(token, body.id, 'acknowledged')).status, 409);
    // rejected reports no longer block new reports at the same spot
    assert.equal((await create(B)).status, 201);
  });

  it('rejects stray reason/photo on other transitions and bad statuses', async () => {
    const token = await login();
    const { body } = await create(A);
    assert.equal((await setStatus(token, body.id, 'acknowledged', { reason: 'nope' })).status, 400);
    assert.equal((await setStatus(token, body.id, 'acknowledged', {}, true)).status, 400);
    assert.equal((await setStatus(token, body.id, 'bogus')).status, 400);
    assert.equal((await setStatus(token, 'bad-id', 'acknowledged')).status, 400);
    assert.equal((await setStatus(token, 'CL-AAAAAA', 'acknowledged')).status, 404);
  });
});

describe('listing', () => {
  it('filters, paginates and validates query', async () => {
    await create(A);
    await create(A, { category: 'garbage', lat: 18, lng: 79 });
    await create(A, { category: 'water', severity: 'critical', lat: 19, lng: 80 });
    const all = await request(app).get('/api/reports');
    assert.equal(all.body.total, 3);
    assert.equal((await request(app).get('/api/reports?category=garbage')).body.items.length, 1);
    assert.equal((await request(app).get('/api/reports?limit=2&page=2')).body.items.length, 1);
    const near = await request(app).get('/api/reports?lat=18&lng=79&radius=500');
    assert.equal(near.body.total, 1);
    assert.equal((await request(app).get('/api/reports?category=nope')).status, 400);
    assert.equal((await request(app).get('/api/reports?limit=1000')).status, 400);
    assert.equal((await request(app).get('/api/reports?lat=18')).status, 400);
    assert.equal((await request(app).get('/api/reports?$where=1')).status, 400);
  });
});
