import { buildApp } from './app.ts';
import { loadConfig, type Config } from './config.ts';
import { openDatabase, type Db } from './db/database.ts';

let config: Config;
try {
  config = loadConfig();
} catch (err) {
  // Server mode without a complete single sign-on configuration must not start: it would have no way to sign in.
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
}

// Local mode stores nothing on the server: the plan stays in each browser.
let db: Db | null = null;
if (config.mode === 'server') {
  try {
    db = openDatabase(config.databasePath);
  } catch (err) {
    console.error(`Cannot open the database ${config.databasePath}: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}

const app = await buildApp({ config, db, logger: { level: config.logLevel } });
if (config.oidc) {
  app.log.info(
    { issuer: config.oidc.issuer, clientId: config.oidc.clientId, database: config.databasePath, suiteAgendaApps: config.suiteAgendaUrls.length },
    'server mode: single sign-on and a shared plan',
  );
} else {
  app.log.info('local mode: the plan is stored in each browser');
  if (config.isolated) app.log.info({ ignored: config.ignoredSettings }, 'isolated mode: no outbound connections');
}

const shutdown = async (signal: string) => {
  app.log.info({ signal }, 'shutting down');
  await app.close();
  db?.close();
  process.exit(0);
};
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

await app.listen({ host: config.host, port: config.port });
