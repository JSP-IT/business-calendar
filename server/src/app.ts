import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import { join, sep } from 'node:path';
import { ZodError } from 'zod';
import type { Config } from './config.ts';
import type { Db } from './db/database.ts';
import { fillSessionSids, resolveSession, SESSION_COOKIE } from './auth/sessions.ts';
import { OidcClient, PendingLogins } from './auth/oidc.ts';
import { CSRF_HEADER, CSRF_VALUE, HttpError, parseCookies, type ServerContext } from './http.ts';
import { localDate } from './services/dates.ts';
import { InvalidRecordError, RecordRuleError, RecordStore, VersionConflictError } from './services/records.ts';
import { registerAuthRoutes } from './routes/auth.ts';
import { registerDataRoutes } from './routes/data.ts';
import { registerSsoRoutes } from './routes/sso.ts';
import { LayerCache, registerSuiteLayerRoutes } from './routes/suite-layer.ts';
import { SessionTokens } from './auth/tokens.ts';
import { serverTimeZone } from './services/dates.ts';
import { SuiteLayer } from './services/suite-layer.ts';
import { SuiteBar } from './services/suite-bar.ts';
import { registerSuiteBarRoutes } from './routes/suite-bar.ts';
import { registerRouteLimits } from './route-limits.ts';
import { SuiteTasks } from './services/suite-tasks.ts';
import { registerSuiteTaskRoutes } from './routes/suite-tasks.ts';

export interface AppDeps {
  config: Config;
  /** The database of server mode; local mode has none. */
  db: Db | null;
  /** Injected clock, so tests can control "today". */
  now?: () => Date;
  logger?: boolean | object;
  /** Time allowed for each call to another app of the suite (default 5 seconds); tests make it short. */
  suiteCallTimeoutMs?: number;
}

/**
 * The security headers of every response. The Content-Security-Policy is the one the static site has always had:
 * scripts, styles, images and fonts from the site itself only, requests to the site itself only, and no framing.
 * No form is ever submitted (sign-in and sign-out are links and fetch requests).
 */
export const CONTENT_SECURITY_POLICY =
  "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

export const SECURITY_HEADERS: Record<string, string> = {
  'Content-Security-Policy': CONTENT_SECURITY_POLICY,
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
};

/** File names under assets/ contain a content hash, so they can be cached for a long time. */
const IMMUTABLE = 'public, max-age=31536000, immutable';

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const { config, db } = deps;
  const now = deps.now ?? (() => new Date());
  const server = config.mode === 'server';
  if (server && (!db || !config.oidc)) throw new Error('Server mode needs a database and single sign-on settings');

  const app = Fastify({
    logger: deps.logger ?? false,
    trustProxy: config.trustProxy,
    // A template can hold 1000 items of 4000 characters; backups have their own, larger limit.
    bodyLimit: 8 * 1024 * 1024,
  });

  app.decorateRequest('user', null);
  app.decorateRequest('sessionToken', null);

  app.addHook('onSend', async (req, reply, payload) => {
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) reply.header(k, v);
    if (server && config.cookieSecure) reply.header('Strict-Transport-Security', 'max-age=31536000');
    if (req.url.startsWith('/api/') || req.url.startsWith('/auth/')) reply.header('Cache-Control', 'no-store');
    return payload;
  });

  app.setErrorHandler((err: unknown, req: FastifyRequest, reply: FastifyReply) => {
    if (err instanceof ZodError) {
      return reply.status(400).send({
        error: 'validation',
        message: 'Some fields are invalid',
        issues: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
    }
    if (err instanceof HttpError) return reply.status(err.statusCode).send({ error: err.code, message: err.message, ...err.body });
    if (err instanceof InvalidRecordError) return reply.status(400).send({ error: 'validation', message: err.message, path: err.path });
    if (err instanceof VersionConflictError) return reply.status(409).send({ error: 'conflict', message: err.message, current: err.current });
    if (err instanceof RecordRuleError) {
      const status = err.code === 'not_found' ? 404 : err.code === 'limit' ? 400 : 409;
      return reply.status(status).send({ error: err.code, message: err.message });
    }
    const e = err as { statusCode?: number; message?: string };
    if (e.statusCode && e.statusCode >= 400 && e.statusCode < 500) {
      return reply.status(e.statusCode).send({ error: 'bad_request', message: e.message ?? 'Bad request' });
    }
    req.log.error(err);
    return reply.status(500).send({ error: 'internal', message: 'Internal server error' });
  });

  app.get('/healthz', async () => ({ status: 'ok' }));

  /** Tells the web client how to run. A static host has no such address, which also means local mode. */
  app.get('/api/config', async () =>
    server
      ? {
          mode: 'server',
          providerName: config.oidc?.providerName ?? null,
          suiteUrl: config.suiteUrl,
          suiteLayer: config.suiteAgendaUrls.length > 0,
          suiteTasks: config.suiteTaskUrls.length > 0,
        }
      : { mode: 'local' },
  );

  if (server) {
    const oidc = new OidcClient(config.oidc!);
    fillSessionSids(db!);
    // The person's tokens are kept only when the calendar calls other apps (SUITE_AGENDA_URLS, SUITE_TASK_URLS) or the
    // dashboard (the suite bar, SUITE_URL) with them.
    const tokens =
      config.suiteAgendaUrls.length || config.suiteTaskUrls.length || config.suiteInternalUrl
        ? new SessionTokens(db!, oidc, config.oidc!.clientSecret, now)
        : null;
    const records = new RecordStore(db!, now);
    const ctx: ServerContext = {
      config,
      db: db!,
      now,
      today: () => localDate(now()),
      records,
      oidc,
      pendingLogins: new PendingLogins(),
      suite:
        tokens && config.suiteAgendaUrls.length
          ? {
              layer: new SuiteLayer({ urls: config.suiteAgendaUrls, timeZone: serverTimeZone, timeoutMs: deps.suiteCallTimeoutMs }),
              tokens,
              cache: new LayerCache(() => now().getTime()),
            }
          : null,
      tokens,
      suiteBar:
        tokens && config.suiteInternalUrl && config.suiteUrl
          ? new SuiteBar({ tokens, url: config.suiteInternalUrl, suiteUrl: config.suiteUrl, now })
          : null,
      suiteTasks:
        tokens && config.suiteTaskUrls.length
          ? new SuiteTasks({ db: db!, records, urls: config.suiteTaskUrls, publicUrl: config.publicUrl!, now, timeoutMs: deps.suiteCallTimeoutMs })
          : null,
    };
    const policy = { idleMinutes: config.sessionIdleMinutes, maxHours: config.sessionMaxHours };

    app.addHook('onRequest', async (req: FastifyRequest) => {
      if (!req.url.startsWith('/api/')) return;
      const method = req.method.toUpperCase();
      // The Business Suite endpoints take only a bearer token, never the session cookie, so other sites cannot
      // make a browser call them with someone's rights: they need no CSRF header.
      const bearerOnly = req.url.startsWith('/api/suite/');
      if (!bearerOnly && !['GET', 'HEAD', 'OPTIONS'].includes(method) && req.headers[CSRF_HEADER] !== CSRF_VALUE) {
        throw new HttpError(403, 'Missing or invalid request header', 'csrf');
      }
      const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
      if (token) {
        const user = resolveSession(ctx.db, token, policy, now());
        if (user) {
          req.user = user;
          req.sessionToken = token;
        }
      }
    });

    await registerRouteLimits(app);
    await registerAuthRoutes(app, ctx);
    await registerDataRoutes(app, ctx);
    await registerSsoRoutes(app, ctx);
    await registerSuiteLayerRoutes(app, ctx);
    await registerSuiteBarRoutes(app, ctx);
    await registerSuiteTaskRoutes(app, ctx);
  }

  app.all('/api/*', async () => {
    throw new HttpError(404, 'Not found', 'not_found');
  });

  if (config.clientDir && existsSync(join(config.clientDir, 'index.html'))) {
    await app.register(fastifyStatic, {
      root: config.clientDir,
      wildcard: false,
      // The build's api/config answers local mode on a plain static host; here the route above answers instead.
      globIgnore: ['api/**'],
      index: false,
      cacheControl: false,
      setHeaders: (res, path) => {
        // The page and its service worker are checked for a new version every time; hashed assets are kept for a year.
        if (path.includes(`${sep}assets${sep}`)) res.header('Cache-Control', IMMUTABLE);
        else if (/(index\.html|sw\.js)$/.test(path)) res.header('Cache-Control', 'no-cache');
      },
    });
    // The client uses hash-based addresses (#/templates), so the start page is the only page.
    app.get('/', (_req, reply) => reply.sendFile('index.html'));
  }

  app.setNotFoundHandler((_req, reply) => reply.status(404).send({ error: 'not_found', message: 'Not found' }));

  return app;
}
