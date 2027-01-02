import type { FastifyInstance } from 'fastify';
import { join } from 'node:path';
import { buildApp } from './app.ts';
import { loadConfig, OUTBOUND, type Config } from './config.ts';
import { openDatabase, type Db } from './db/database.ts';
import type { Hosting, RunningApp } from './organizations.ts';

/** Opens the database, when there is one, and builds the application of one organization. It does not listen yet. */
export async function startApp(config: Config, logger: object): Promise<RunningApp> {
  // Local mode stores nothing on the server: the plan stays in each browser.
  let db: Db | null = null;
  if (config.mode === 'server') {
    try {
      db = openDatabase(config.databasePath);
    } catch (err) {
      throw new Error(`Cannot open the database ${config.databasePath}: ${err instanceof Error ? err.message : String(err)}`, { cause: err });
    }
  }
  let app: FastifyInstance | undefined;
  try {
    app = await buildApp({ config, db, logger });
    await app.ready();
    if (config.oidc) {
      app.log.info(
        { issuer: config.oidc.issuer, clientId: config.oidc.clientId, database: config.databasePath, suiteAgendaApps: config.suiteAgendaUrls.length },
        'server mode: single sign-on and a shared plan',
      );
    } else {
      app.log.info('local mode: the plan is stored in each browser');
      if (config.isolated) app.log.info({ ignored: config.ignoredSettings }, 'isolated mode: no outbound connections');
    }
    const running = app;
    return {
      app: running,
      close: async () => {
        await running.close();
        db?.close();
      },
    };
  } catch (err) {
    await app?.close();
    db?.close();
    throw err;
  }
}

/** This application when one process serves several organizations (ORGANIZATIONS_PATH). */
export const hosting: Hosting = {
  name: 'Business Calendar',
  healthPath: '/healthz',
  shared: ['NODE_ENV', 'CLIENT_DIR', 'COOKIE_SECURE', 'SESSION_IDLE_MINUTES', 'SESSION_MAX_HOURS', 'LOG_LEVEL', 'ISOLATED_MODE', 'TRUST_PROXY'],
  own: ['PUBLIC_URL', 'ISOLATED_MODE', 'COOKIE_SECURE', 'SESSION_IDLE_MINUTES', 'SESSION_MAX_HOURS', 'OIDC_ISSUER', ...OUTBOUND],
  database(settings, dataFolder) {
    settings.DATABASE_PATH = join(dataFolder, 'business-calendar.db');
    return settings.DATABASE_PATH;
  },
  async start(settings, organization) {
    const config = loadConfig(settings);
    return startApp(config, { level: config.logLevel, base: { organization } });
  },
};
