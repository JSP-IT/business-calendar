// Single sign-on: role mapping, linking, the code flow, token checks, sign-out and going straight to single sign-on.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { linkIdentity } from '../src/auth/link.ts';
import { roleFromToken, safeNext, type Identity } from '../src/auth/oidc.ts';
import { ROLES, SESSION_COOKIE } from '../src/auth/sessions.ts';
import { pickLang } from '../src/auth/sso-messages.ts';
import { openDatabase } from '../src/db/database.ts';
import { SIGNED_OUT_COOKIE, SSO_AUTO_COOKIE } from '../src/routes/auth.ts';
import { OIDC_COOKIE } from '../src/routes/sso.ts';
import { CLIENT_ID, Client, cookieOf, makeApp, PUBLIC_URL, signIn, type TestApp } from './helpers.ts';
import { person, startProvider, type FakeProvider } from './oidc-provider.ts';

let provider: FakeProvider;
beforeAll(async () => {
  provider = await startProvider();
});
afterAll(async () => {
  await provider.close();
});

const userRow = (t: TestApp, email: string) =>
  t.db!.prepare('SELECT id, name, email, role, oidc_subject, disabled FROM users WHERE email = ?').get(email) as
    | { id: number; name: string; email: string; role: string; oidc_subject: string | null; disabled: number }
    | undefined;

describe('role mapping', () => {
  it('takes the most privileged known role, case-insensitively', () => {
    expect(roleFromToken([], ROLES)).toBeNull();
    expect(roleFromToken(['unknown', 'manage-users', 'employee'], ROLES)).toBeNull();
    expect(roleFromToken(['viewer'], ROLES)).toBe('viewer');
    expect(roleFromToken(['viewer', 'editor'], ROLES)).toBe('editor');
    expect(roleFromToken(['Admin', 'viewer'], ROLES)).toBe('admin');
    expect(roleFromToken([' EDITOR ', 'other'], ROLES)).toBe('editor');
  });

  it('accepts only local paths to return to', () => {
    expect(safeNext('/#/settings')).toBe('/#/settings');
    expect(safeNext('/?x=1#/templates')).toBe('/?x=1#/templates');
    for (const bad of ['//evil.example', 'https://evil.example/', '/\\evil.example', 'settings', '', undefined, ['/a']]) {
      expect(safeNext(bad)).toBe('/');
    }
  });

  it('picks the language from Accept-Language', () => {
    expect(pickLang(undefined)).toBe('en');
    expect(pickLang('fi')).toBe('fi');
    expect(pickLang('sv-FI, fi;q=0.8, en;q=0.9')).toBe('en');
    expect(pickLang('fi-FI,fi;q=0.9,en-US;q=0.8')).toBe('fi');
    expect(pickLang('de')).toBe('en');
  });
});

describe('linking people to users', () => {
  const now = new Date('2027-06-15T09:00:00Z');
  const identity = (subject: string, email: string, emailVerified = true, name = 'Anna'): Identity => ({ subject, email, emailVerified, name, roles: [] });

  it('links by subject, by verified email or creates a user', () => {
    const db = openDatabase(':memory:');
    const insert = db.prepare("INSERT INTO users (email, name, role, created_at, updated_at) VALUES (?, ?, ?, ?, ?)");
    const anna = Number(insert.run('anna@example.com', 'Anna', 'admin', now.toISOString(), now.toISOString()).lastInsertRowid);
    insert.run('taken@example.com', 'Taken', 'viewer', now.toISOString(), now.toISOString());
    const row = (id: number) => db.prepare('SELECT * FROM users WHERE id = ?').get(id) as Record<string, unknown>;

    // Unverified email of an existing user: refused, nothing changes.
    expect(linkIdentity(db, identity('s1', 'Anna@Example.com', false), 'editor', now)).toEqual({ ok: false, reason: 'email_conflict' });
    expect(row(anna).oidc_subject).toBeNull();
    // Verified: linked case-insensitively, name and role from the token.
    expect(linkIdentity(db, identity('s1', 'Anna@Example.com', true, 'Anna A'), 'editor', now)).toEqual({ ok: true, userId: anna });
    expect(row(anna)).toMatchObject({ oidc_subject: 's1', role: 'editor', name: 'Anna A' });
    // Another subject with the same email: refused.
    expect(linkIdentity(db, identity('s2', 'anna@example.com'), 'admin', now)).toEqual({ ok: false, reason: 'email_conflict' });
    // By subject: a changed email is taken over unless another user has it.
    expect(linkIdentity(db, identity('s1', 'anna.new@example.com', false), 'admin', now)).toEqual({ ok: true, userId: anna });
    expect(row(anna)).toMatchObject({ email: 'anna.new@example.com', role: 'admin' });
    linkIdentity(db, identity('s1', 'taken@example.com'), 'admin', now);
    expect(row(anna).email).toBe('anna.new@example.com');
    // A new person, with the email as the name when there is none.
    const created = linkIdentity(db, identity('s3', 'new@example.com', false, ''), 'viewer', now);
    expect(created.ok).toBe(true);
    expect(row((created as { userId: number }).userId)).toMatchObject({ email: 'new@example.com', name: 'new@example.com', role: 'viewer', oidc_subject: 's3', disabled: 0 });
    // Refusals.
    expect(linkIdentity(db, identity('s4', 'x@example.com'), null, now)).toEqual({ ok: false, reason: 'no_access' });
    expect(linkIdentity(db, identity('s4', ''), 'viewer', now)).toEqual({ ok: false, reason: 'no_email' });
    expect(linkIdentity(db, identity('', 'x@example.com'), 'viewer', now)).toEqual({ ok: false, reason: 'no_email' });
    db.prepare('UPDATE users SET disabled = 1 WHERE id = ?').run(anna);
    expect(linkIdentity(db, identity('s1', 'anna.new@example.com'), 'admin', now)).toEqual({ ok: false, reason: 'inactive' });
  });
});

describe('single sign-on', () => {
  let t: TestApp;
  beforeEach(async () => {
    t = await makeApp(provider);
  });

  it('runs the code flow with PKCE, state and nonce and starts a session', async () => {
    const { start, auth, stateCookie, callback, session, client } = await signIn(t, provider, person('sub-new', 'New.Person@example.com', CLIENT_ID, 'editor', 'unknown'));
    expect(auth.origin + auth.pathname).toBe(`${provider.issuer}/auth`);
    expect(Object.fromEntries(auth.searchParams)).toMatchObject({
      client_id: CLIENT_ID,
      response_type: 'code',
      redirect_uri: `${PUBLIC_URL}/auth/oidc/callback`,
      scope: 'openid profile email',
      code_challenge_method: 'S256',
    });
    expect(auth.searchParams.get('state')).toBeTruthy();
    expect(auth.searchParams.get('nonce')).toBeTruthy();
    // The pending state is in a short-lived SameSite=Lax cookie: the callback is a cross-site navigation.
    expect(stateCookie).toMatch(/HttpOnly/);
    expect(stateCookie).toMatch(/SameSite=Lax/);
    expect(stateCookie).toMatch(/Max-Age=600/);
    expect(start.headers['cache-control']).toBe('no-store');
    const tokenRequest = provider.tokenRequests.at(-1)!;
    expect(tokenRequest.get('redirect_uri')).toBe(`${PUBLIC_URL}/auth/oidc/callback`);
    expect(tokenRequest.get('code_verifier')).toBeTruthy();
    // The callback sets the session cookie, clears the state cookie and returns to the page in `next`.
    expect(callback.statusCode, callback.body).toBe(303);
    expect(callback.headers.location).toBe('/#/settings');
    expect(session).toMatch(/SameSite=Strict/);
    expect(session).toMatch(/HttpOnly/);
    expect(cookieOf(callback.headers['set-cookie'], OIDC_COOKIE)).toMatch(/Max-Age=0/);
    const status = (await client.get('/api/auth/status')).json();
    expect(status).toMatchObject({
      user: { email: 'new.person@example.com', name: 'Test sub-new', role: 'editor' },
      sso: { providerName: 'Business Suite' },
      suiteUrl: 'https://suite.example.test',
      ssoAuto: false,
      signedOut: false,
    });
    expect(userRow(t, 'new.person@example.com')).toMatchObject({ oidc_subject: 'sub-new', role: 'editor' });
  });

  it('carries the language chosen in the suite to the first page, once', async () => {
    const { auth, client } = await signIn(t, provider, person('sub-l', 'lang@example.com', CLIENT_ID, 'viewer'), { chosen: 'fi' });
    expect(auth.searchParams.get('ui_locales')).toBe('fi');
    // Not for a page without a session.
    expect((await t.app.inject({ method: 'GET', url: '/api/auth/status', headers: { cookie: client.language } })).json()).not.toHaveProperty('language');
    expect((await client.get('/api/auth/status')).json()).toMatchObject({ user: { email: 'lang@example.com' }, language: 'fi' });
    // Only once: after that the page keeps the language, and the person may choose another one.
    expect((await client.get('/api/auth/status')).json()).not.toHaveProperty('language');
  });

  it('ignores a language it does not have', async () => {
    for (const chosen of [undefined, '', 'sv', 'FI', 'fi&lang=en', 'en%0d%0a']) {
      const { auth, callback, client } = await signIn(t, provider, person('sub-l', 'lang@example.com', CLIENT_ID, 'viewer'), { chosen });
      expect(auth.searchParams.has('ui_locales'), chosen).toBe(false);
      expect(callback.headers.location).toBe('/#/settings');
      expect(client.language).toBe('');
      expect((await client.get('/api/auth/status')).json()).not.toHaveProperty('language');
    }
  });

  it('updates name and role from the token at every sign-in', async () => {
    await signIn(t, provider, person('sub-e', 'editor@example.com', CLIENT_ID, 'EDITOR', 'viewer'));
    expect(userRow(t, 'editor@example.com')).toMatchObject({ role: 'editor' });
    const claims = person('sub-e', 'editor@example.com', CLIENT_ID, 'viewer');
    claims.name = 'Renamed Person';
    await signIn(t, provider, claims);
    expect(userRow(t, 'editor@example.com')).toMatchObject({ name: 'Renamed Person', role: 'viewer' });
  });

  it('refuses people without a role, unverified emails of existing users and deactivated users', async () => {
    const noRole = await signIn(t, provider, person('sub-1', 'someone@example.com', CLIENT_ID));
    expect(noRole.callback.statusCode).toBe(403);
    expect(noRole.callback.headers['content-type']).toMatch(/text\/html/);
    expect(noRole.callback.body).toContain('You do not have access to this app. Ask your administrator.');
    expect(noRole.callback.body).toContain('<link rel="stylesheet" href="/auth/oidc/error.css">');
    expect(noRole.callback.body).not.toMatch(/<script|<style|style=/);
    expect(noRole.session).toBeUndefined();
    expect(userRow(t, 'someone@example.com')).toBeUndefined();
    const css = await t.app.inject({ method: 'GET', url: '/auth/oidc/error.css' });
    expect(css.headers['content-type']).toMatch(/text\/css/);

    const fi = await signIn(t, provider, person('sub-1', 'someone@example.com', CLIENT_ID), { lang: 'fi-FI,fi;q=0.9' });
    expect(fi.callback.body).toContain('Sinulla ei ole pääsyä tähän sovellukseen. Kysy ylläpitäjältä.');
    expect(fi.callback.body).toContain('<html lang="fi">');

    const otherClient = person('sub-2', 'someone@example.com', CLIENT_ID);
    otherClient.resource_access = { 'meeting-minutes': { roles: ['admin'] } };
    expect((await signIn(t, provider, otherClient)).callback.statusCode).toBe(403);

    await signIn(t, provider, person('sub-v', 'viewer@example.com', CLIENT_ID, 'viewer'));
    const unverified = person('sub-3', 'viewer@example.com', CLIENT_ID, 'viewer');
    unverified.email_verified = false;
    const conflict = await signIn(t, provider, unverified);
    expect(conflict.callback.statusCode).toBe(403);
    expect(conflict.callback.body).toContain('could not be linked');

    t.db!.prepare("UPDATE users SET disabled = 1 WHERE email = 'viewer@example.com'").run();
    const disabled = await signIn(t, provider, person('sub-v', 'viewer@example.com', CLIENT_ID, 'viewer'));
    expect(disabled.callback.statusCode).toBe(403);
    expect(disabled.callback.body).toContain('inactive');
    expect(disabled.session).toBeUndefined();
  });

  it('ends the sessions of a deactivated user', async () => {
    const { client } = await signIn(t, provider, person('sub-d', 'd@example.com', CLIENT_ID, 'editor'));
    expect((await client.get('/api/data')).statusCode).toBe(200);
    t.db!.prepare("UPDATE users SET disabled = 1 WHERE email = 'd@example.com'").run();
    expect((await client.get('/api/data')).statusCode).toBe(401);
  });

  it('refuses a wrong, missing or reused state and invalid ID tokens', async () => {
    const claims = person('sub-x', 'x@example.com', CLIENT_ID, 'viewer');
    const start = await t.app.inject({ method: 'GET', url: '/auth/oidc/login' });
    const state = new URL(String(start.headers.location)).searchParams.get('state')!;
    const cookie = cookieOf(start.headers['set-cookie'], OIDC_COOKIE)!.split(';')[0]!;
    expect((await t.app.inject({ method: 'GET', url: '/auth/oidc/callback?code=c&state=wrong', headers: { cookie } })).statusCode).toBe(400);
    expect((await t.app.inject({ method: 'GET', url: `/auth/oidc/callback?code=c&state=${state}` })).statusCode).toBe(400);
    const ok = await signIn(t, provider, claims);
    expect(ok.callback.statusCode).toBe(303);
    const again = await t.app.inject({ method: 'GET', url: `/auth/oidc/callback?code=c&state=${ok.state}`, headers: { cookie: ok.stateCookie.split(';')[0]! } });
    expect(again.statusCode).toBe(400);
    const denied = await t.app.inject({ method: 'GET', url: '/auth/oidc/login' });
    const deniedState = new URL(String(denied.headers.location)).searchParams.get('state')!;
    const deniedCookie = cookieOf(denied.headers['set-cookie'], OIDC_COOKIE)!.split(';')[0]!;
    const res = await t.app.inject({ method: 'GET', url: `/auth/oidc/callback?error=access_denied&state=${deniedState}`, headers: { cookie: deniedCookie } });
    expect(res.statusCode).toBe(400);
    expect(res.body).toContain('Single sign-on did not succeed');

    const bad: Record<string, (nonce: string) => Promise<string>> = {
      'wrong nonce': () => provider.sign({ ...claims, nonce: 'not-the-nonce' }),
      'wrong issuer': (nonce) => provider.sign({ ...claims, nonce, iss: 'https://elsewhere.example.test' }),
      'wrong audience': (nonce) => provider.sign({ ...claims, nonce, aud: 'another-app', azp: 'another-app' }),
      expired: (nonce) => provider.sign({ ...claims, nonce, exp: Math.floor(Date.now() / 1000) - 600, iat: Math.floor(Date.now() / 1000) - 900 }),
      'unknown key': (nonce) => provider.signWithUnknownKey({ ...claims, nonce }),
    };
    for (const [name, make] of Object.entries(bad)) {
      const r = await signIn(t, provider, make);
      expect(r.callback.statusCode, name).toBe(400);
      expect(r.session, name).toBeUndefined();
    }
  });

  it('answers 503 with a page when the provider cannot be reached', async () => {
    const down = await startProvider();
    const issuer = down.issuer;
    await down.close();
    const t2 = await makeApp(provider, undefined, {
      oidc: { ...t.config.oidc!, issuer },
    });
    const res = await t2.app.inject({ method: 'GET', url: '/auth/oidc/login?next=/' });
    expect(res.statusCode).toBe(503);
    expect(res.body).toContain('not reachable');
  });

  it('signs out at the provider with the ID token as a hint', async () => {
    const { client } = await signIn(t, provider, person('sub-o', 'out@example.com', CLIENT_ID, 'viewer'));
    const res = await client.post('/api/auth/logout');
    const url = new URL(res.json().logoutUrl);
    expect(url.origin + url.pathname).toBe(`${provider.issuer}/logout`);
    expect(url.searchParams.get('id_token_hint')).toMatch(/^ey/);
    expect(url.searchParams.get('post_logout_redirect_uri')).toBe(`${PUBLIC_URL}/`);
    expect((await client.get('/api/data')).statusCode).toBe(401);
    // Signing out needs the request header, like every change.
    const plain = await t.app.inject({ method: 'POST', url: '/api/auth/logout' });
    expect(plain.statusCode).toBe(403);
  });
});

describe('going straight to single sign-on', () => {
  let t: TestApp;
  beforeEach(async () => {
    t = await makeApp(provider);
  });

  const status = (cookie = '') => t.app.inject({ method: 'GET', url: '/api/auth/status', headers: cookie ? { cookie } : {} });

  it('tells the client to go to single sign-on, at most once a minute', async () => {
    const first = await status();
    expect(first.json()).toMatchObject({ user: null, ssoAuto: true, signedOut: false, sso: { providerName: 'Business Suite' } });
    const guard = cookieOf(first.headers['set-cookie'], SSO_AUTO_COOKIE)!;
    expect(guard).toBe('bcal_sso_auto=1; Path=/; HttpOnly; SameSite=Lax; Max-Age=60; Secure');
    const again = await status(guard.split(';')[0]);
    expect(again.json()).toMatchObject({ user: null, ssoAuto: false, signedOut: false });
    expect(again.headers['set-cookie']).toBeUndefined();
    // Single sign-on returns to the page the person wanted, and only to a local one.
    expect((await signIn(t, provider, person('sub-n', 'next@example.com', CLIENT_ID, 'viewer'), { next: '/#/templates' })).callback.headers.location).toBe('/#/templates');
    for (const next of ['//evil.example', 'https://evil.example']) {
      expect((await signIn(t, provider, person('sub-n', 'next@example.com', CLIENT_ID, 'viewer'), { next })).callback.headers.location).toBe('/');
    }
  });

  it('shows the signed-out notice after signing out instead of signing in again', async () => {
    const { client } = await signIn(t, provider, person('sub-o', 'out@example.com', CLIENT_ID, 'viewer'));
    const signedIn = await client.get('/api/auth/status');
    expect(signedIn.json()).toMatchObject({ user: { email: 'out@example.com' }, ssoAuto: false, signedOut: false });
    expect(signedIn.headers['set-cookie']).toBeUndefined();
    const out = await client.post('/api/auth/logout');
    const flag = cookieOf(out.headers['set-cookie'], SIGNED_OUT_COOKIE)!;
    expect(flag).toBe('bcal_signed_out=1; Path=/; HttpOnly; SameSite=Lax; Max-Age=600; Secure');
    expect(cookieOf(out.headers['set-cookie'], SESSION_COOKIE)).toMatch(/Max-Age=0/);
    const back = await status(flag.split(';')[0]);
    expect(back.json()).toMatchObject({ user: null, ssoAuto: false, signedOut: true });
    expect(back.headers['set-cookie']).toBeUndefined();
    // Signing in again clears the flag.
    const again = await signIn(t, provider, person('sub-o', 'out@example.com', CLIENT_ID, 'viewer'));
    const cleared = await status(`${again.client.cookie}; ${flag.split(';')[0]}`);
    expect(cleared.json()).toMatchObject({ user: { email: 'out@example.com' }, signedOut: false });
    expect(cookieOf(cleared.headers['set-cookie'], SIGNED_OUT_COOKIE)).toMatch(/^bcal_signed_out=; .*Max-Age=0/);
  });

  it('marks the cookies Secure on HTTPS only', async () => {
    const { session } = await signIn(t, provider, person('sub-s', 's@example.com', CLIENT_ID, 'viewer'));
    expect(session).toMatch(/; Secure$/);
    // COOKIE_SECURE=false, e.g. for a test set-up on plain http.
    const plain = await makeApp(provider, undefined, { cookieSecure: false });
    expect(cookieOf((await plain.app.inject({ method: 'GET', url: '/api/auth/status' })).headers['set-cookie'], SSO_AUTO_COOKIE)).toBe('bcal_sso_auto=1; Path=/; HttpOnly; SameSite=Lax; Max-Age=60');
    expect((await signIn(plain, provider, person('sub-s', 's@example.com', CLIENT_ID, 'viewer'))).session).not.toMatch(/Secure/);
  });

  it('has no password sign-in or setup page', async () => {
    const anon = new Client(t.app);
    for (const url of ['/api/auth/login', '/api/auth/setup']) expect((await anon.post(url, { email: 'a@example.com', password: 'x' })).statusCode).toBe(404);
    expect((await anon.get('/api/auth/status')).json()).not.toHaveProperty('setupRequired');
  });
});
