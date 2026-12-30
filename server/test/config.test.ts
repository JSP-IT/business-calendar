// Settings, the two modes, serving the web client and the security headers.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CONTENT_SECURITY_POLICY } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import { Client, makeApp } from './helpers.ts';
import { startProvider, type FakeProvider } from './oidc-provider.ts';

let provider: FakeProvider;
let clientDir: string;
beforeAll(async () => {
  provider = await startProvider();
  clientDir = mkdtempSync(join(tmpdir(), 'bcal-client-'));
  mkdirSync(join(clientDir, 'assets'));
  writeFileSync(join(clientDir, 'index.html'), '<!doctype html><div id="app"></div><script type="module" src="./assets/index-abc123.js"></script>');
  writeFileSync(join(clientDir, 'assets', 'index-abc123.js'), 'console.log(1)');
  writeFileSync(join(clientDir, 'sw.js'), 'self.skipWaiting()');
  writeFileSync(join(clientDir, 'favicon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  // The build's own answer for static hosts (public/api/config).
  mkdirSync(join(clientDir, 'api'));
  writeFileSync(join(clientDir, 'api', 'config'), '{"mode":"local"}\n');
});
afterAll(async () => {
  await provider.close();
  rmSync(clientDir, { recursive: true, force: true });
});

describe('configuration', () => {
  it('is local mode by default, with nothing to configure', () => {
    const c = loadConfig({});
    expect(c).toMatchObject({ mode: 'local', oidc: null, publicUrl: null, suiteUrl: null, port: 8080, host: '127.0.0.1', cookieSecure: false });
    expect(loadConfig({ NODE_ENV: 'production' })).toMatchObject({ host: '0.0.0.0', databasePath: '/data/business-calendar.db' });
  });

  it('turns on server mode with OIDC_ISSUER and builds the redirect URIs from PUBLIC_URL', () => {
    const dir = mkdtempSync(join(tmpdir(), 'bcal-secret-'));
    try {
      writeFileSync(join(dir, 'secret'), 'from-file\n');
      const c = loadConfig({
        OIDC_ISSUER: 'https://auth.example.test/realms/jsp-suite/',
        OIDC_CLIENT_SECRET_FILE: join(dir, 'secret'),
        PUBLIC_URL: 'https://calendar.example.test/',
        SUITE_URL: 'https://suite.example.test',
        DATABASE_PATH: join(dir, 'calendar.db'),
      });
      expect(c.mode).toBe('server');
      expect(c.oidc).toEqual({
        issuer: 'https://auth.example.test/realms/jsp-suite',
        clientId: 'business-calendar',
        clientSecret: 'from-file',
        providerName: null,
        redirectUri: 'https://calendar.example.test/auth/oidc/callback',
        postLogoutRedirectUri: 'https://calendar.example.test/',
      });
      expect(c).toMatchObject({ publicUrl: 'https://calendar.example.test', suiteUrl: 'https://suite.example.test', cookieSecure: true, databasePath: join(dir, 'calendar.db') });
      expect(loadConfig({ OIDC_ISSUER: 'https://a.example.test', OIDC_CLIENT_ID: 'calendar', OIDC_CLIENT_SECRET: 's', PUBLIC_URL: 'http://localhost:3311', COOKIE_SECURE: 'false' })).toMatchObject({
        oidc: { clientId: 'calendar' },
        cookieSecure: false,
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('refuses to start server mode without a working single sign-on configuration', () => {
    expect(() => loadConfig({ OIDC_ISSUER: 'https://auth.example.test', OIDC_CLIENT_SECRET: 's' })).toThrow(/PUBLIC_URL is required/);
    expect(() => loadConfig({ OIDC_ISSUER: 'https://auth.example.test', PUBLIC_URL: 'https://a.example.test' })).toThrow(/OIDC_CLIENT_SECRET/);
    expect(() => loadConfig({ OIDC_ISSUER: 'https://auth.example.test', PUBLIC_URL: 'https://a.example.test', OIDC_CLIENT_SECRET_FILE: '/nonexistent/secret' })).toThrow(/cannot read/);
    expect(() => loadConfig({ OIDC_ISSUER: 'auth.example.test', OIDC_CLIENT_SECRET: 's', PUBLIC_URL: 'https://a.example.test' })).toThrow(/OIDC_ISSUER/);
    expect(() => loadConfig({ OIDC_ISSUER: 'https://auth.example.test', OIDC_CLIENT_SECRET: 's', PUBLIC_URL: 'https://a.example.test/?x=1' })).toThrow(/PUBLIC_URL/);
    expect(() => loadConfig({ SUITE_URL: 'ftp://suite.example.test' })).toThrow(/SUITE_URL/);
    expect(() => loadConfig({ PORT: '0' })).toThrow(/PORT|between/);
  });

  it('has no password sign-in to turn on: AUTH_LOCAL_LOGIN does not apply', () => {
    expect(loadConfig({ AUTH_LOCAL_LOGIN: 'true' }).mode).toBe('local');
    expect(loadConfig({ AUTH_LOCAL_LOGIN: 'false' }).mode).toBe('local');
  });
});

describe('local mode', () => {
  it('serves the web client and tells it to keep the plan in the browser', async () => {
    const t = await makeApp(null, undefined, { clientDir });
    expect(t.db).toBeNull();
    const config = await t.app.inject({ method: 'GET', url: '/api/config' });
    expect(config.statusCode).toBe(200);
    expect(config.json()).toEqual({ mode: 'local' });
    expect(config.headers['cache-control']).toBe('no-store');
    const page = await t.app.inject({ method: 'GET', url: '/' });
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('<div id="app">');
    expect(page.headers['cache-control']).toBe('no-cache');
    expect(page.headers['content-type']).toMatch(/text\/html/);
    expect((await t.app.inject({ method: 'GET', url: '/healthz' })).json()).toEqual({ status: 'ok' });
    await t.app.close();
  });

  it('has no sign-in, data, backup or suite endpoints', async () => {
    const t = await makeApp(null, undefined, { clientDir });
    for (const url of ['/api/auth/status', '/api/data', '/api/backup', '/api/suite/summary', '/api/suite/feed', '/auth/oidc/login', '/auth/oidc/callback?state=x&code=y']) {
      expect((await t.app.inject({ method: 'GET', url })).statusCode, url).toBe(404);
    }
    const put = await new Client(t.app).put('/api/activities/a1', { data: {}, version: 0 });
    expect(put.statusCode).toBe(404);
    expect((await t.app.inject({ method: 'GET', url: '/api/suite/summary', headers: { authorization: 'Bearer x' } })).statusCode).toBe(404);
    await t.app.close();
  });
});

describe('serving the web client', () => {
  it("answers GET /api/config itself, not with the build's file for static hosts", async () => {
    const local = await makeApp(null, undefined, { clientDir });
    expect((await local.app.inject({ method: 'GET', url: '/api/config' })).json()).toEqual({ mode: 'local' });
    await local.app.close();
    const server = await makeApp(provider, undefined, { clientDir });
    expect((await server.app.inject({ method: 'GET', url: '/api/config' })).json()).toMatchObject({ mode: 'server' });
    await server.app.close();
  });

  it('caches hashed assets for a year and answers 404 for missing files', async () => {
    for (const p of [null, provider]) {
      const t = await makeApp(p, undefined, { clientDir });
      const asset = await t.app.inject({ method: 'GET', url: '/assets/index-abc123.js' });
      expect(asset.statusCode).toBe(200);
      expect(asset.headers['cache-control']).toBe('public, max-age=31536000, immutable');
      // The service worker (offline use): the browser asks for a new version on every visit.
      const worker = await t.app.inject({ method: 'GET', url: '/sw.js' });
      expect(worker.statusCode).toBe(200);
      expect(worker.headers['cache-control']).toBe('no-cache');
      expect(worker.headers['content-type']).toMatch(/javascript/);
      expect((await t.app.inject({ method: 'GET', url: '/favicon.svg' })).statusCode).toBe(200);
      expect((await t.app.inject({ method: 'GET', url: '/missing' })).statusCode).toBe(404);
      expect((await t.app.inject({ method: 'GET', url: '/assets/missing.js' })).statusCode).toBe(404);
      expect((await t.app.inject({ method: 'GET', url: '/../package.json' })).statusCode).toBe(404);
      expect((await t.app.inject({ method: 'HEAD', url: '/' })).statusCode).toBe(200);
      await t.app.close();
    }
  });

  it('sends the security headers of the static site on every response', async () => {
    for (const p of [null, provider]) {
      const t = await makeApp(p, undefined, { clientDir });
      for (const url of ['/', '/sw.js', '/assets/index-abc123.js', '/api/config', '/missing', '/healthz']) {
        const res = await t.app.inject({ method: 'GET', url });
        expect(res.headers['content-security-policy'], url).toBe(CONTENT_SECURITY_POLICY);
        expect(res.headers['x-content-type-options'], url).toBe('nosniff');
        expect(res.headers['x-frame-options'], url).toBe('DENY');
        expect(res.headers['referrer-policy'], url).toBe('no-referrer');
        expect(res.headers['permissions-policy'], url).toBe('camera=(), microphone=(), geolocation=(), payment=()');
        expect(res.headers['cross-origin-opener-policy'], url).toBe('same-origin');
      }
      await t.app.close();
    }
    // The policy of the nginx image: no inline scripts or styles, nothing from elsewhere, no framing or forms.
    expect(CONTENT_SECURITY_POLICY).toContain("default-src 'self'");
    expect(CONTENT_SECURITY_POLICY).toContain("script-src 'self';");
    expect(CONTENT_SECURITY_POLICY).toContain("connect-src 'self'");
    expect(CONTENT_SECURITY_POLICY).toContain("frame-ancestors 'none'");
    expect(CONTENT_SECURITY_POLICY).not.toContain('unsafe');
  });
});

describe('server mode', () => {
  it('tells the web client to sign in and use the server', async () => {
    const t = await makeApp(provider, undefined, { clientDir });
    expect((await t.app.inject({ method: 'GET', url: '/api/config' })).json()).toEqual({
      mode: 'server',
      providerName: 'Business Suite',
      suiteUrl: 'https://suite.example.test',
      suiteLayer: false,
      suiteTasks: false,
    });
    // Serving the client does not swallow the sign-in routes.
    expect((await t.app.inject({ method: 'GET', url: '/auth/oidc/login?next=/' })).statusCode).toBe(303);
    expect((await t.app.inject({ method: 'GET', url: '/auth/oidc/callback?state=x' })).statusCode).toBe(400);
    expect((await t.app.inject({ method: 'GET', url: '/' })).body).toContain('id="app"');
    await t.app.close();
  });

  it('marks HTTPS deployments with Strict-Transport-Security', async () => {
    const t = await makeApp(provider, undefined, { cookieSecure: true });
    expect((await t.app.inject({ method: 'GET', url: '/api/config' })).headers['strict-transport-security']).toBe('max-age=31536000');
    const local = await makeApp(null);
    expect((await local.app.inject({ method: 'GET', url: '/api/config' })).headers['strict-transport-security']).toBeUndefined();
  });
});
