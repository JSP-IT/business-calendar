import type { FastifyRequest } from 'fastify';
import type { z } from 'zod';
import type { Config } from './config.ts';
import type { Db } from './db/database.ts';
import type { OidcClient, PendingLogins } from './auth/oidc.ts';
import { ROLES, SESSION_COOKIE, type Role, type SessionUser } from './auth/sessions.ts';
import type { RecordStore } from './services/records.ts';
import type { SuiteCalls } from './routes/suite-layer.ts';
import type { SessionTokens } from './auth/tokens.ts';
import type { SuiteBar } from './services/suite-bar.ts';
import type { SuiteTasks } from './services/suite-tasks.ts';

declare module 'fastify' {
  interface FastifyRequest {
    user: SessionUser | null;
    sessionToken: string | null;
  }
}

/** What the routes of server mode share. */
export interface ServerContext {
  config: Config;
  db: Db;
  now: () => Date;
  /** Today in the server's time zone (TZ), as YYYY-MM-DD. */
  today: () => string;
  records: RecordStore;
  oidc: OidcClient;
  pendingLogins: PendingLogins;
  /** Calls to other apps of the suite with the person's tokens; null without SUITE_AGENDA_URLS. */
  suite: SuiteCalls | null;
  /**
   * The person's provider tokens, kept with the session for calls to other apps and to the dashboard; null when the
   * calendar makes no such calls (none of SUITE_AGENDA_URLS, SUITE_TASK_URLS and SUITE_URL).
   */
  tokens: SessionTokens | null;
  /** The suite bar (the bell's count and the administrators' messages) from the dashboard; null without SUITE_URL. */
  suiteBar: SuiteBar | null;
  /** "Send as a task" to other apps of the suite; null without SUITE_TASK_URLS. */
  suiteTasks: SuiteTasks | null;
}

/** Header every state-changing API request must carry. Browsers cannot send it cross-site without CORS. */
export const CSRF_HEADER = 'x-requested-with';
export const CSRF_VALUE = 'business-calendar';

export class HttpError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly body: Record<string, unknown>;

  constructor(statusCode: number, message: string, code = 'error', body: Record<string, unknown> = {}) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.body = body;
  }
}

export function parse<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  return schema.parse(value);
}

export function requireUser(req: FastifyRequest): SessionUser {
  if (!req.user) throw new HttpError(401, 'Authentication required', 'unauthenticated');
  return req.user;
}

/** Whether a role is at least as privileged as another. */
export function atLeast(role: Role, required: Role): boolean {
  return ROLES.indexOf(role) >= ROLES.indexOf(required);
}

export function requireRole(req: FastifyRequest, role: Role): SessionUser {
  const user = requireUser(req);
  if (!atLeast(user.role, role)) throw new HttpError(403, 'You do not have permission to do this', 'forbidden');
  return user;
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (k && !(k in out)) {
      try {
        out[k] = decodeURIComponent(v);
      } catch {
        out[k] = v;
      }
    }
  }
  return out;
}

export function sessionCookie(token: string, config: Config, maxAgeSeconds: number): string {
  const attrs = [`${SESSION_COOKIE}=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Strict', `Max-Age=${maxAgeSeconds}`];
  if (config.cookieSecure) attrs.push('Secure');
  return attrs.join('; ');
}

/** A short-lived flag for the web client. SameSite=Lax, as the provider's redirects back to the app are cross-site. */
export function flagCookie(name: string, value: string, config: Config, maxAgeSeconds: number): string {
  const attrs = [`${name}=${value}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAgeSeconds}`];
  if (config.cookieSecure) attrs.push('Secure');
  return attrs.join('; ');
}
