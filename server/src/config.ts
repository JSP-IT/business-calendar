import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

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

/**
 * Single sign-on settings of the JSP-IT Business Suite integration contract (version 1). Server mode has no password
 * sign-in at all, so it cannot start without a complete single sign-on configuration.
 */
function loadSso(env: NodeJS.ProcessEnv): Pick<Config, 'mode' | 'publicUrl' | 'oidc' | 'suiteUrl'> {
  const errors: string[] = [];
  const publicUrl = baseUrl('PUBLIC_URL', env.PUBLIC_URL, errors);
  const suiteUrl = baseUrl('SUITE_URL', env.SUITE_URL, errors);
  const issuer = baseUrl('OIDC_ISSUER', env.OIDC_ISSUER, errors);
  const clientSecret = secret(env, 'OIDC_CLIENT_SECRET', errors);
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
  return { mode: oidc ? 'server' : 'local', publicUrl, oidc, suiteUrl };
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
