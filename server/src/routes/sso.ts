// Single sign-on and the JSP-IT Business Suite endpoints: summary, feed, agenda, demo data, and the export and import
// that move the plan to another installation (integration contract version 1).
import { timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { appName } from '../../../src/domain/app-names.js';
import { APP_ID } from '../config.ts';
import { atLeast, flagCookie, parse, parseCookies, sessionCookie, type ServerContext } from '../http.ts';
import { linkIdentity } from '../auth/link.ts';
import { LogoutTokenError, OidcUnavailableError, roleFromToken, safeNext, type Identity } from '../auth/oidc.ts';
import { createSession, endProviderSessions, ROLES, SESSION_COOKIE, type Role } from '../auth/sessions.ts';
import { pickLang, readLang, SSO_ERROR_CSS, ssoErrorPage, type Lang, type SsoError } from '../auth/sso-messages.ts';
import { formatInZone, serverTimeZone } from '../services/dates.ts';
import { addDemo } from '../services/demo.ts';
import { LANGUAGE_COOKIE } from './auth.ts';
import { blockingCounts, EXPORT_FORMAT, EXPORT_FORMAT_VERSION, exportDocument, ImportError, importDocument, importedFrom, readImport } from '../services/suite-export.ts';
import { suiteAgendaItems, suiteFeedItems, suiteSummaryItems } from '../services/suite.ts';
import { suiteAgendaQuery, suiteDemoQuery, suiteFeedQuery } from '../validation.ts';

/**
 * Holds the state of a pending sign-in in the browser. The provider's callback is a cross-site navigation, so this
 * cookie is SameSite=Lax (the session cookie is SameSite=Strict and would not be sent).
 */
export const OIDC_COOKIE = `${SESSION_COOKIE.split('_')[0]}_oidc`;

/** The largest import request: the export document of a full plan with room to spare. */
export const IMPORT_BODY_LIMIT = 64 * 1024 * 1024;

function oidcCookie(value: string, secure: boolean, maxAgeSeconds: number): string {
  const attrs = [`${OIDC_COOKIE}=${value}`, 'Path=/auth/oidc', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAgeSeconds}`];
  if (secure) attrs.push('Secure');
  return attrs.join('; ');
}

function sameString(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Signing out of JSP-IT Business Suite, or of any app of it, ends this app's sessions too: the provider (Keycloak) posts
 * a signed logout token here, usually at the app's internal address (OpenID Connect Back-Channel Logout 1.0). The
 * signature is the authorization, so there are no cookies and no CSRF header. No rate limit either: the provider is one
 * address for everyone, and refusing it would leave people signed in.
 */
async function registerBackchannelLogout(app: FastifyInstance, ctx: ServerContext): Promise<void> {
  // Only a form of at most 64 KB; everything else is an invalid request.
  app.removeAllContentTypeParsers();
  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string', bodyLimit: 64 * 1024 }, (_req, body, done) =>
    done(null, new URLSearchParams(String(body))),
  );
  app.setErrorHandler((err: { statusCode?: number }, req, reply) => {
    const ours = !err.statusCode || err.statusCode >= 500;
    if (ours) req.log.error(err);
    return reply.status(ours ? 500 : 400).send({ error: ours ? 'internal' : 'invalid_request' });
  });

  app.post('/auth/oidc/backchannel-logout', { onRequest: async (_req, reply) => void reply.header('Cache-Control', 'no-store') }, async (req, reply) => {
    const token = req.body instanceof URLSearchParams ? req.body.get('logout_token') : null;
    if (!token) return reply.status(400).send({ error: 'invalid_request' });
    try {
      const ended = endProviderSessions(ctx.db, await ctx.oidc.verifyLogoutToken(token));
      req.log.info({ ended }, 'signed out by the provider');
      return reply.status(200).send();
    } catch (err) {
      if (err instanceof LogoutTokenError) {
        req.log.warn({ reason: err.message }, 'logout token refused');
        return reply.status(400).send({ error: 'invalid_request' });
      }
      if (!(err instanceof OidcUnavailableError)) throw err;
      req.log.warn({ reason: err.message }, 'logout token could not be checked');
      return reply.status(503).send({ error: 'unavailable' });
    }
  });
}

export async function registerSsoRoutes(app: FastifyInstance, ctx: ServerContext): Promise<void> {
  const policy = { idleMinutes: ctx.config.sessionIdleMinutes, maxHours: ctx.config.sessionMaxHours };
  const maxAge = ctx.config.sessionMaxHours * 3600;
  const secure = ctx.config.cookieSecure;
  const publicUrl = ctx.config.publicUrl ?? '';
  const { oidc } = ctx;

  const errorPage = (req: FastifyRequest, reply: FastifyReply, status: number, error: SsoError, chosen: Lang | null, cookies: string[] = []) => {
    if (cookies.length) reply.header('Set-Cookie', cookies);
    const lang = chosen ?? pickLang(req.headers['accept-language']);
    return reply.status(status).header('Cache-Control', 'no-store').type('text/html; charset=utf-8').send(ssoErrorPage(error, lang, appName(APP_ID, lang)));
  };

  // In a scope of its own: only this route takes a form.
  await app.register(async (scope) => registerBackchannelLogout(scope, ctx));

  app.get('/auth/oidc/error.css', async (_req, reply) => reply.type('text/css; charset=utf-8').send(SSO_ERROR_CSS));

  /**
   * Starts single sign-on: the authorization code flow with PKCE, state and nonce. `next` is the page to return to and
   * `lang` the language chosen in the suite, which the first page is then in.
   */
  app.get('/auth/oidc/login', async (req, reply) => {
    const { next, lang: asked } = req.query as { next?: unknown; lang?: unknown };
    const lang = readLang(asked);
    const pending = ctx.pendingLogins.begin(safeNext(next), lang);
    if (!pending) return errorPage(req, reply, 503, 'unavailable', lang);
    let target: string;
    try {
      target = await oidc.authorizationUrl(pending);
    } catch (err) {
      req.log.warn({ err }, 'single sign-on provider not reachable');
      return errorPage(req, reply, 503, 'unavailable', lang);
    }
    return reply.header('Set-Cookie', oidcCookie(pending.state, secure, 600)).header('Cache-Control', 'no-store').redirect(target, 303);
  });

  /** Finishes single sign-on and starts a session for the linked user. */
  app.get('/auth/oidc/callback', async (req, reply) => {
    const cookies = [oidcCookie('', secure, 0)];
    const query = req.url.includes('?') ? req.url.slice(req.url.indexOf('?') + 1) : '';
    const params = new URLSearchParams(query);
    const state = params.get('state') ?? '';
    const expected = parseCookies(req.headers.cookie)[OIDC_COOKIE] ?? '';
    // The state must be the one this browser started with, and each state works once.
    const pending = state && sameString(state, expected) ? ctx.pendingLogins.finish(state) : null;
    if (!pending) return errorPage(req, reply, 400, 'failed', null, cookies);
    if (params.has('error')) {
      req.log.info({ error: params.get('error') }, 'single sign-on refused by the provider');
      return errorPage(req, reply, 400, 'failed', pending.lang, cookies);
    }
    let result: Awaited<ReturnType<typeof oidc.finish>>;
    try {
      result = await oidc.finish(query, pending);
    } catch (err) {
      if (err instanceof OidcUnavailableError) return errorPage(req, reply, 503, 'unavailable', pending.lang, cookies);
      req.log.warn({ err }, 'single sign-on failed');
      return errorPage(req, reply, 400, 'failed', pending.lang, cookies);
    }
    const role = roleFromToken(result.identity.roles, ROLES);
    const link = linkIdentity(ctx.db, result.identity, role, ctx.now());
    if (!link.ok) {
      req.log.info({ reason: link.reason }, 'single sign-on refused');
      return errorPage(req, reply, 403, link.reason, pending.lang, cookies);
    }
    const token = createSession(ctx.db, link.userId, policy, ctx.now(), result.idToken);
    // Kept in the session (sealed) for calls to other apps and the dashboard of the suite; never sent to the browser.
    ctx.tokens?.keep(token, result.tokens);
    cookies.push(sessionCookie(token, ctx.config, maxAge));
    // The language is kept in the browser, so the page takes it from its first session answer (GET /api/auth/status).
    if (pending.lang) cookies.push(flagCookie(LANGUAGE_COOKIE, pending.lang, ctx.config, 600));
    return reply.header('Set-Cookie', cookies).header('Cache-Control', 'no-store').redirect(pending.next, 303);
  });

  /**
   * The person behind a JSP-IT Business Suite request, from the provider's bearer access token: linked like at sign-in,
   * with the role from the token. Answers 401, 403 or 503 itself and then returns null.
   */
  const suitePerson = async (req: FastifyRequest, reply: FastifyReply): Promise<{ lang: Lang; userId: number; email: string; role: Role } | null> => {
    reply.header('Cache-Control', 'no-store');
    const bearer = /^Bearer +([A-Za-z0-9._~+/-]+=*) *$/i.exec(req.headers.authorization ?? '')?.[1];
    if (!bearer) {
      reply.status(401).header('WWW-Authenticate', 'Bearer').send({ error: 'unauthenticated', message: 'Bearer token required' });
      return null;
    }
    let identity: Identity;
    try {
      identity = await oidc.verifyAccessToken(bearer);
    } catch (err) {
      if (err instanceof OidcUnavailableError) {
        req.log.warn({ err }, 'single sign-on provider not reachable');
        reply.status(503).send({ error: 'unavailable', message: 'The sign-in service is not reachable' });
        return null;
      }
      reply.status(401).header('WWW-Authenticate', 'Bearer error="invalid_token"').send({ error: 'invalid_token', message: 'Invalid access token' });
      return null;
    }
    const role = roleFromToken(identity.roles, ROLES);
    const link = linkIdentity(ctx.db, identity, role, ctx.now());
    if (!link.ok || !role) {
      reply.status(403).send({ error: 'forbidden', message: 'No access to this app' });
      return null;
    }
    const { email } = ctx.db.prepare('SELECT email FROM users WHERE id = ?').get(link.userId) as { email: string };
    return { lang: pickLang(req.headers['accept-language']), userId: link.userId, email, role };
  };

  /** As suitePerson, for the app's most privileged role only. */
  const suiteAdmin = async (req: FastifyRequest, reply: FastifyReply) => {
    const person = await suitePerson(req, reply);
    if (person && !atLeast(person.role, 'admin')) {
      reply.status(403).send({ error: 'forbidden', message: 'You do not have permission to do this' });
      return null;
    }
    return person;
  };

  /** Numbers for the JSP-IT Business Suite dashboard, for a bearer access token of the provider. */
  app.get('/api/suite/summary', async (req, reply) => {
    const person = await suitePerson(req, reply);
    if (!person) return reply;
    return { contract: 1, app: APP_ID, items: suiteSummaryItems(ctx.records.plan(), ctx.today(), person.lang, publicUrl) };
  });

  /** The day for the JSP-IT Business Suite dashboard's feed: `?date=YYYY-MM-DD&tz=<IANA zone>`, both optional. */
  app.get('/api/suite/feed', async (req, reply) => {
    const person = await suitePerson(req, reply);
    if (!person) return reply;
    const q = parse(suiteFeedQuery, req.query);
    // Without them: today in the app's own time zone.
    const day = { date: q.date ?? ctx.today(), tz: q.tz ?? serverTimeZone() };
    return { contract: 1, app: APP_ID, date: day.date, items: suiteFeedItems(ctx.records.plan(), person.lang, publicUrl, day, ctx.now(), person.email) };
  });

  /**
   * Every day from `from` to `to` (at most 92 days) for JSP-IT Business Suite: the same agenda items as the feed, with
   * the same ids for the same activity on the same day, so clients can merge them. The dashboard's `scope=all` changes
   * nothing: every role sees the whole plan.
   */
  app.get('/api/suite/agenda', async (req, reply) => {
    const person = await suitePerson(req, reply);
    if (!person) return reply;
    const q = parse(suiteAgendaQuery, req.query);
    const range = { from: q.from, to: q.to, tz: q.tz ?? serverTimeZone() };
    return { contract: 1, app: APP_ID, from: range.from, to: range.to, items: suiteAgendaItems(ctx.records.plan(), person.lang, publicUrl, range, ctx.now(), person.email) };
  });

  // Demo data for JSP-IT Business Suite. Everyone with a role may ask whether it is there; adding and removing it needs
  // the admin role. A body the suite may send with POST or DELETE is not used.
  await app.register(async (scope) => {
    scope.removeContentTypeParser('application/json');
    scope.addContentTypeParser('application/json', { parseAs: 'string', bodyLimit: 1024 }, (_req, _body, done) => done(null, null));
    const answer = () => {
      const items = ctx.records.demoCount();
      return { contract: 1, app: APP_ID, demo: { present: items > 0, items } };
    };

    scope.get('/api/suite/demo', async (req, reply) => {
      const person = await suitePerson(req, reply);
      if (!person) return reply;
      return answer();
    });

    /** Adds the demo data, replacing an earlier demo: `?tz=<IANA zone>` (optional) defines today. */
    scope.post('/api/suite/demo', async (req, reply) => {
      const person = await suiteAdmin(req, reply);
      if (!person) return reply;
      const q = parse(suiteDemoQuery, req.query);
      const tz = q.tz ?? serverTimeZone();
      const now = ctx.now();
      const user = ctx.db.prepare('SELECT id, name, email FROM users WHERE id = ?').get(person.userId) as { id: number; name: string; email: string };
      addDemo(ctx.db, ctx.records, person.lang, { today: formatInZone(now.getTime(), tz).slice(0, 10), tz, now }, user);
      return answer();
    });

    /** Removes every demo record and nothing else. */
    scope.delete('/api/suite/demo', async (req, reply) => {
      const person = await suiteAdmin(req, reply);
      if (!person) return reply;
      ctx.records.removeDemo(person.userId);
      return answer();
    });
  });

  // Moving to another JSP-IT Business Suite installation: the whole own plan out, and into an empty calendar. Admins
  // only. The person is checked before the (possibly large) body of an import is read.
  const admins = new WeakMap<FastifyRequest, { userId: number }>();
  const adminFirst = async (req: FastifyRequest, reply: FastifyReply) => {
    const person = await suiteAdmin(req, reply);
    if (!person) return reply;
    admins.set(req, person);
  };

  /** The export document: every own record (no demo data) and every user, as JSON. */
  app.get('/api/suite/export', { onRequest: adminFirst }, async () => exportDocument(ctx.db, ctx.now()));

  /** Whether the calendar is empty enough for an import, and the export it was imported from last. */
  app.get('/api/suite/import', { onRequest: adminFirst }, async () => {
    const blocking = blockingCounts(ctx.db);
    return {
      contract: 1,
      app: APP_ID,
      empty: Object.keys(blocking).length === 0,
      blocking,
      demo: ctx.records.demoCount() > 0,
      accepts: [{ format: EXPORT_FORMAT, formatVersions: [EXPORT_FORMAT_VERSION] }],
      importedFrom: importedFrom(ctx.db),
    };
  });

  /** Imports an export document into an empty calendar, all or nothing. */
  app.post('/api/suite/import', { onRequest: adminFirst, bodyLimit: IMPORT_BODY_LIMIT }, async (req, reply) => {
    const person = admins.get(req)!;
    try {
      // Refused early when not empty, then everything is checked before anything is written.
      const blocking = blockingCounts(ctx.db);
      if (Object.keys(blocking).length) throw new ImportError(409, { error: 'not_empty', blocking });
      return importDocument(ctx.db, ctx.records, readImport(req.body), person.userId, ctx.now());
    } catch (err) {
      if (err instanceof ImportError) return reply.status(err.status).send(err.body);
      throw err;
    }
  });
}
