// No database needed: serving the built client, CSP and proxy settings.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';

let dist, withClient, withoutClient;

before(() => {
  dist = fs.mkdtempSync(path.join(os.tmpdir(), 'cl-dist-'));
  fs.mkdirSync(path.join(dist, 'assets'));
  fs.writeFileSync(path.join(dist, 'index.html'), '<!doctype html><title>CivicLens</title><div id="root"></div>');
  fs.writeFileSync(path.join(dist, 'assets', 'app-abc123.js'), 'console.log("hi")');
  const env = { JWT_SECRET: 'test-secret-test-secret' };
  withClient = createApp(loadConfig({ ...env, CLIENT_DIST: dist }));
  withoutClient = createApp(loadConfig({ ...env, CLIENT_DIST: path.join(dist, 'missing') }));
});
after(() => fs.rmSync(dist, { recursive: true, force: true }));

describe('serving client/dist', () => {
  it('serves index.html at / and for client-side routes', async () => {
    for (const url of ['/', '/track', '/track/CL-ABC234', '/report', '/staff']) {
      const res = await request(withClient).get(url);
      assert.equal(res.status, 200, url);
      assert.match(res.headers['content-type'], /text\/html/);
      assert.match(res.text, /<div id="root">/);
      assert.equal(res.headers['cache-control'], 'no-cache');
    }
  });

  it('serves assets with long-lived caching and the right type', async () => {
    const res = await request(withClient).get('/assets/app-abc123.js');
    assert.equal(res.status, 200);
    assert.match(res.headers['content-type'], /javascript/);
    assert.match(res.headers['cache-control'], /max-age=31536000/);
    assert.match(res.headers['cache-control'], /immutable/);
  });

  it('answers a missing file with 404, not the web page', async () => {
    const res = await request(withClient).get('/assets/gone.js');
    assert.equal(res.status, 404);
    assert.ok(!res.text.includes('id="root"'));
  });

  it('returns a JSON 404 for unknown /api routes, never index.html', async () => {
    for (const url of ['/api/nope', '/api', '/api/reports/x/y/z', '/api/auth/register']) {
      const res = await request(withClient).get(url);
      assert.equal(res.status, 404, url);
      assert.match(res.headers['content-type'], /application\/json/, url);
      assert.deepEqual(res.body, { error: 'Route not found' });
    }
    assert.equal((await request(withClient).post('/api/anything').send({})).status, 404);
  });

  it('only serves the page for GET and HEAD', async () => {
    const res = await request(withClient).post('/track');
    assert.equal(res.status, 404);
    assert.match(res.headers['content-type'], /json/);
    assert.equal((await request(withClient).head('/')).status, 200);
  });

  it('keeps the API working alongside the client', async () => {
    const res = await request(withClient).get('/api/health');
    assert.deepEqual(res.body, { ok: true });
  });

  it('does not serve dotfiles', async () => {
    fs.writeFileSync(path.join(dist, '.secret'), 'x');
    assert.notEqual((await request(withClient).get('/.secret')).status, 200);
  });

  it('works without a built client: everything outside the API is a JSON 404', async () => {
    const res = await request(withoutClient).get('/');
    assert.equal(res.status, 404);
    assert.match(res.headers['content-type'], /json/);
    assert.deepEqual((await request(withoutClient).get('/api/health')).body, { ok: true });
  });
});

describe('security headers', () => {
  it('CSP allows OpenStreetMap tiles, Nominatim, blob: and data: images, and nothing wild', async () => {
    const csp = (await request(withClient).get('/')).headers['content-security-policy'];
    const dir = (name) => csp.split(';').map((s) => s.trim()).find((s) => s.startsWith(`${name} `));
    const img = dir('img-src');
    assert.match(img, /'self'/);
    assert.match(img, /data:/);
    assert.match(img, /blob:/);
    assert.match(img, /https:\/\/tile\.openstreetmap\.org/);
    assert.match(img, /https:\/\/\*\.tile\.openstreetmap\.org/);
    assert.match(dir('connect-src'), /https:\/\/nominatim\.openstreetmap\.org/);
    assert.match(dir('script-src'), /^script-src 'self'$/, 'no inline or remote scripts');
    assert.match(dir('object-src'), /'none'/);
    assert.ok(!csp.includes('upgrade-insecure-requests'));
    assert.ok(!csp.replace('https://*.tile.openstreetmap.org', '').includes('*'), 'no other wildcards');
  });

  it('sends a Referer to OpenStreetMap (tile servers refuse requests without one)', async () => {
    const res = await request(withClient).get('/');
    assert.equal(res.headers['referrer-policy'], 'strict-origin-when-cross-origin');
    assert.equal(res.headers['x-content-type-options'], 'nosniff');
    assert.equal(res.headers['x-powered-by'], undefined);
  });

  it('trusts exactly one proxy hop', () => {
    assert.equal(withClient.get('trust proxy'), 1);
  });
});
