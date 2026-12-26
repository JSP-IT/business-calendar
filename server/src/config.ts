import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * How the app runs:
 *
 * - `local` (OIDC_ISSUER empty, the default): the server only serves the web client, which keeps all data in each
 *   person's own browser (IndexedDB). No database is opened and nothing is stored on the server.
 * - `server` (OIDC_ISSUER set): people sign in with single sign-on and the plan is stored in SQLite on the server,
 *   shared by everyone in the organisation.
 */
export type Mode = 'local' | 'server';

export interface Config {
  mode: Mode;
  host: string;
  port: number;
  /** SQLite database of server mode. */
  databasePath: string;
  /** Directory with the built web client, or null to serve the API only. */
  clientDir: string | null;
  /** Mark cookies Secure. On by default when PUBLIC_URL is an https:// address. */
  cookieSecure: boolean;
  /** Session lifetime without activity, in minutes. */
  sessionIdleMinutes: number;
  /** Maximum session lifetime, in hours. */
  sessionMaxHours: number;
  trustProxy: boolean;
  logLevel: string;
  /** The app's public base URL without a trailing slash, e.g. https://calendar.example.com. Required in server mode. */
  publicUrl: string | null;
  /** Single sign-on (OpenID Connect); null in local mode. */
  oidc: OidcConfig | null;
  /** Address of the JSP-IT Business Suite dashboard, linked from the app; null hides the link. */
  suiteUrl: string | null;
  /**
   * Address of the dashboard for calls from this server (the suite bar: the bell's count of unread notifications and
   * the administrators' messages): SUITE_INTERNAL_URL, else SUITE_URL. Null without SUITE_URL or without single
   * sign-on: there is no bar then.
   */
  suiteInternalUrl: string | null;
  /**
   * Internal base URLs of the other apps whose agenda the calendar shows as a layer (SUITE_AGENDA_URLS), without
   * trailing slashes. Empty hides the layer; it is also off in local mode.
   */
  suiteAgendaUrls: string[];
  /**
   * Internal base URLs of the apps that take tasks (SUITE_TASK_URLS), such as Business Checklists and Employee
   * Onboarding, without trailing slashes: an occurrence of an activity can be sent to them as a task. Empty hides
   * "Send as a task"; it is also off in local mode.
   */
  suiteTaskUrls: string[];
  /** ISOLATED_MODE: no outbound connections at all, so local mode only. */
  isolated: boolean;
  /** Names of the settings that isolated mode ignores; the values are never logged. */
  ignoredSettings: string[];
}

export interface OidcConfig {
  issuer: string;
  clientId: string;
  clientSecret: string;
  /** Name on the sign-in button; null gives a generic translated text. */
  providerName: string | null;
  /** publicUrl + /auth/oidc/callback */
  redirectUri: string;
  /** publicUrl + / */
  postLogoutRedirectUri: string;
}

/** The app's name in the suite: its repository name. Also the client id at the provider when OIDC_CLIENT_ID is not set. */
export const APP_ID = 'business-calendar';
export const DEFAULT_CLIENT_ID = APP_ID;

/**
 * The app's version, from the server's package.json: the nearest one above this module, both when it runs from the
 * sources (server/src) and when compiled (server/dist/server/src).
 */
export const APP_VERSION: string = (() => {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i++) {
    try {
      const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { name?: string; version?: string };
      if (pkg.name === `@${APP_ID}/server` && pkg.version) return pkg.version;
    } catch {
      // No package.json here: look one level up.
    }
    dir = dirname(dir);
  }
  return '0.0.0';
})();

function bool(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(value.toLowerCase());
}

function int(value: string | undefined, fallback: number, min: number, max: number): number {
  if (value === undefined || value === '') return fallback;
  const n = Number.parseInt(value, 10);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new Error(`Invalid configuration value "${value}": expected an integer between ${min} and ${max}`);
  }
  return n;
}

/** An http(s) URL without a trailing slash, or null when empty. */
function baseUrl(name: string, value: string | undefined, errors: string[]): string | null {
  const v = value?.trim().replace(/\/+$/, '');
  if (!v) return null;
  let url: URL;
  try {
    url = new URL(v);
  } catch {
    errors.push(`${name} must be an absolute http:// or https:// URL`);
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') errors.push(`${name} must start with https:// or http://`);
  else if (url.search || url.hash || url.username || url.password) errors.push(`${name} must not have a query, fragment or user name`);
  return v;
}

/** At most this many apps in SUITE_AGENDA_URLS, and in SUITE_TASK_URLS. */
export const MAX_SUITE_AGENDA_URLS = 20;

/**
 * SUITE_AGENDA_URLS and SUITE_TASK_URLS: comma-separated http(s) base URLs, trailing slashes allowed. Duplicates are
 * dropped, and so is a URL that points to the calendar itself (the host and path of PUBLIC_URL, or a host named
 * business-calendar), since the suite may hand every app the same list.
 */
function appUrls(name: string, value: string | undefined, publicUrl: string | null, errors: string[]): string[] {
  const own = publicUrl ? new URL(publicUrl) : null;
  const out: string[] = [];
  for (const part of (value ?? '').split(',')) {
    if (!part.trim()) continue;
    const url = baseUrl(name, part, errors);
    if (!url) continue;
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      continue;
    }
    const path = parsed.pathname.replace(/\/+$/, '');
    const self =
      parsed.hostname.split('.')[0] === APP_ID ||
      (own !== null && parsed.hostname === own.hostname && path === own.pathname.replace(/\/+$/, ''));
    if (!self && !out.includes(url)) out.push(url);
  }
  if (out.length > MAX_SUITE_AGENDA_URLS) errors.push(`${name} may list at most ${MAX_SUITE_AGENDA_URLS} apps`);
  return out;
}

/** A secret from NAME, or from the file named by NAME_FILE. */
function secret(env: NodeJS.ProcessEnv, name: string, errors: string[]): string {
  const direct = env[name]?.trim();
  if (direct) return direct;
  const file = env[`${name}_FILE`]?.trim();
  if (!file) return '';
  try {
    return readFileSync(file, 'utf8').trim();
  } catch {
    errors.push(`${name}_FILE: cannot read ${file}`);
    return '';
  }
}

/** Settings that need a connection to another system. Local mode never uses them, and isolated mode tells so. */
const OUTBOUND = [
  'OIDC_CLIENT_ID',
  'OIDC_CLIENT_SECRET',
  'OIDC_CLIENT_SECRET_FILE',
  'OIDC_PROVIDER_NAME',
  'SUITE_URL',
  'SUITE_INTERNAL_URL',
  'SUITE_AGENDA_URLS',
  'SUITE_TASK_URLS',
] as const;

/**
 * ISOLATED_MODE is `true` or `false` (the default). Anything else stops the start, so that a typing error never leaves
 * an installation connecting out. Server mode signs people in only through the provider, so it cannot be isolated:
 * the start stops instead of quietly serving local mode, which would hide the organisation's shared data.
 */
function isolation(env: NodeJS.ProcessEnv, errors: string[]): Pick<Config, 'isolated' | 'ignoredSettings'> {
  const value = env.ISOLATED_MODE?.trim() ?? '';
  if (!['', 'true', 'false'].includes(value)) errors.push('ISOLATED_MODE must be true or false');
  if (value !== 'true') return { isolated: false, ignoredSettings: [] };
  if (env.OIDC_ISSUER?.trim()) {
    errors.push(
      'ISOLATED_MODE=true does not work with OIDC_ISSUER: server mode needs connections to the single sign-on provider. ' +
        'Remove OIDC_ISSUER to use local mode, which makes no connections and keeps the data in each browser, or remove ISOLATED_MODE',
    );
  }
  return { isolated: true, ignoredSettings: OUTBOUND.filter((name) => env[name]?.trim()) };
}

/**
 * Single sign-on settings of the JSP-IT Business Suite integration contract (version 1). Server mode has no password
 * sign-in at all, so it cannot start without a complete single sign-on configuration.
 */
function loadSso(env: NodeJS.ProcessEnv): Omit<Config, 'host' | 'port' | 'databasePath' | 'clientDir' | 'cookieSecure' | 'sessionIdleMinutes' | 'sessionMaxHours' | 'trustProxy' | 'logLevel'> {
  const errors: string[] = [];
  const isolated = isolation(env, errors);
  const publicUrl = baseUrl('PUBLIC_URL', env.PUBLIC_URL, errors);
  const suiteUrl = baseUrl('SUITE_URL', env.SUITE_URL, errors);
  const suiteInternalUrl = baseUrl('SUITE_INTERNAL_URL', env.SUITE_INTERNAL_URL, errors);
  const issuer = baseUrl('OIDC_ISSUER', env.OIDC_ISSUER, errors);
  const clientSecret = secret(env, 'OIDC_CLIENT_SECRET', errors);
  const agenda = appUrls('SUITE_AGENDA_URLS', env.SUITE_AGENDA_URLS, publicUrl, errors);
  const tasks = appUrls('SUITE_TASK_URLS', env.SUITE_TASK_URLS, publicUrl, errors);
  let oidc: OidcConfig | null = null;
  if (issuer) {
    if (!publicUrl) errors.push('PUBLIC_URL is required with OIDC_ISSUER: the sign-in redirect address is built from it');
    if (!clientSecret) errors.push('OIDC_CLIENT_SECRET (or OIDC_CLIENT_SECRET_FILE) is required with OIDC_ISSUER');
    oidc = {
      issuer,
      clientId: env.OIDC_CLIENT_ID?.trim() || DEFAULT_CLIENT_ID,
      clientSecret,
      providerName: env.OIDC_PROVIDER_NAME?.trim() || null,
      redirectUri: `${publicUrl ?? ''}/auth/oidc/callback`,
      postLogoutRedirectUri: `${publicUrl ?? ''}/`,
    };
  }
  if (errors.length) throw new Error(`Invalid configuration: ${errors.join('; ')}`);
  // Calls to other apps use the signed-in person's token: without single sign-on there is none.
  return {
    ...isolated,
    mode: oidc ? 'server' : 'local',
    publicUrl,
    oidc,
    suiteUrl,
    suiteInternalUrl: oidc && suiteUrl ? (suiteInternalUrl ?? suiteUrl) : null,
    suiteAgendaUrls: oidc ? agenda : [],
    suiteTaskUrls: oidc ? tasks : [],
  };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const production = env.NODE_ENV === 'production';
  const sso = loadSso(env);
  return {
    ...sso,
    host: env.HOST?.trim() || (production ? '0.0.0.0' : '127.0.0.1'),
    port: int(env.PORT, 8080, 1, 65535),
    databasePath: resolve(env.DATABASE_PATH?.trim() || (production ? `/data/${APP_ID}.db` : `./data/${APP_ID}.db`)),
    clientDir: env.CLIENT_DIR === '' ? null : resolve(env.CLIENT_DIR ?? '../dist'),
    cookieSecure: bool(env.COOKIE_SECURE, sso.publicUrl?.startsWith('https://') ?? false),
    sessionIdleMinutes: int(env.SESSION_IDLE_MINUTES, 480, 5, 60 * 24 * 30),
    sessionMaxHours: int(env.SESSION_MAX_HOURS, 24 * 7, 1, 24 * 90),
    trustProxy: bool(env.TRUST_PROXY, false),
    logLevel: env.LOG_LEVEL?.trim() || 'info',
  };
}
