// Single sign-on and the JSP Business Suite summary and feed endpoints (integration contract version 1).
import { timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { APP_ID } from '../config.ts';
import { parse, parseCookies, sessionCookie, type ServerContext } from '../http.ts';
import { linkIdentity } from '../auth/link.ts';
import { OidcUnavailableError, roleFromToken, safeNext, type Identity } from '../auth/oidc.ts';
import { createSession, ROLES, SESSION_COOKIE } from '../auth/sessions.ts';
import { pickLang, SSO_ERROR_CSS, ssoErrorPage, type Lang, type SsoError } from '../auth/sso-messages.ts';
import { serverTimeZone } from '../services/dates.ts';
import { suiteFeedItems, suiteSummaryItems } from '../services/suite.ts';
import { suiteFeedQuery } from '../validation.ts';

/**
 * Holds the state of a pending sign-in in the browser. The provider's callback is a cross-site navigation, so this
 * cookie is SameSite=Lax (the session cookie is SameSite=Strict and would not be sent).
 */
export const OIDC_COOKIE = `${SESSION_COOKIE.split('_')[0]}_oidc`;

export const APP_NAMES: Record<Lang, string> = { en: 'Business Calendar', fi: 'Vuosikello' };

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

export async function registerSsoRoutes(app: FastifyInstance, ctx: ServerContext): Promise<void> {
  const policy = { idleMinutes: ctx.config.sessionIdleMinutes, maxHours: ctx.config.sessionMaxHours };
  const maxAge = ctx.config.sessionMaxHours * 3600;
  const secure = ctx.config.cookieSecure;
  const publicUrl = ctx.config.publicUrl ?? '';
  const { oidc } = ctx;

  const errorPage = (req: FastifyRequest, reply: FastifyReply, status: number, error: SsoError, cookies: string[] = []) => {
    if (cookies.length) reply.header('Set-Cookie', cookies);
    const lang = pickLang(req.headers['accept-language']);
    return reply.status(status).header('Cache-Control', 'no-store').type('text/html; charset=utf-8').send(ssoErrorPage(error, lang, APP_NAMES[lang]));
  };

  app.get('/auth/oidc/error.css', async (_req, reply) => reply.type('text/css; charset=utf-8').send(SSO_ERROR_CSS));

  /** Starts single sign-on: the authorization code flow with PKCE, state and nonce. */
  app.get('/auth/oidc/login', async (req, reply) => {
    const pending = ctx.pendingLogins.begin(safeNext((req.query as { next?: unknown }).next));
    if (!pending) return errorPage(req, reply, 503, 'unavailable');
    let target: string;
    try {
      target = await oidc.authorizationUrl(pending);
    } catch (err) {
      req.log.warn({ err }, 'single sign-on provider not reachable');
      return errorPage(req, reply, 503, 'unavailable');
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
    if (!pending) return errorPage(req, reply, 400, 'failed', cookies);
    if (params.has('error')) {
      req.log.info({ error: params.get('error') }, 'single sign-on refused by the provider');
      return errorPage(req, reply, 400, 'failed', cookies);
    }
    let result: { identity: Identity; idToken: string };
    try {
      result = await oidc.finish(query, pending);
    } catch (err) {
      if (err instanceof OidcUnavailableError) return errorPage(req, reply, 503, 'unavailable', cookies);
      req.log.warn({ err }, 'single sign-on failed');
      return errorPage(req, reply, 400, 'failed', cookies);
    }
    const role = roleFromToken(result.identity.roles, ROLES);
    const link = linkIdentity(ctx.db, result.identity, role, ctx.now());
    if (!link.ok) {
      req.log.info({ reason: link.reason }, 'single sign-on refused');
      return errorPage(req, reply, 403, link.reason, cookies);
    }
    const token = createSession(ctx.db, link.userId, policy, ctx.now(), result.idToken);
    cookies.push(sessionCookie(token, ctx.config, maxAge));
    return reply.header('Set-Cookie', cookies).header('Cache-Control', 'no-store').redirect(pending.next, 303);
  });

  /**
   * The person behind a JSP Business Suite request, from the provider's bearer access token: linked like at sign-in,
   * with the role from the token. Answers 401, 403 or 503 itself and then returns null.
   */
  const suitePerson = async (req: FastifyRequest, reply: FastifyReply): Promise<{ lang: Lang } | null> => {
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
    const link = linkIdentity(ctx.db, identity, roleFromToken(identity.roles, ROLES), ctx.now());
    if (!link.ok) {
      reply.status(403).send({ error: 'forbidden', message: 'No access to this app' });
      return null;
    }
    return { lang: pickLang(req.headers['accept-language']) };
  };

  /** Numbers for the JSP Business Suite dashboard, for a bearer access token of the provider. */
  app.get('/api/suite/summary', async (req, reply) => {
    const person = await suitePerson(req, reply);
    if (!person) return reply;
    return { contract: 1, app: APP_ID, items: suiteSummaryItems(ctx.records.plan(), ctx.today(), person.lang, publicUrl) };
  });

  /** The day for the JSP Business Suite dashboard's feed: `?date=YYYY-MM-DD&tz=<IANA zone>`, both optional. */
  app.get('/api/suite/feed', async (req, reply) => {
    const person = await suitePerson(req, reply);
    if (!person) return reply;
    const q = parse(suiteFeedQuery, req.query);
    // Without them: today in the app's own time zone.
    const day = { date: q.date ?? ctx.today(), tz: q.tz ?? serverTimeZone() };
    return { contract: 1, app: APP_ID, date: day.date, items: suiteFeedItems(ctx.records.plan(), person.lang, publicUrl, day, ctx.now()) };
  });
}
