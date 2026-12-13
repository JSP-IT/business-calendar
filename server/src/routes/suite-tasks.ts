// "Send as a task" (server mode with SUITE_TASK_URLS): occurrences of activities as tasks in other JSP-IT Business
// Suite apps. The web client talks only to these routes (session cookie and CSRF header like every other route); this
// server calls the other apps with the person's own access token, which never reaches the browser. Without the
// setting the routes do not exist (404).
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { parse, requireRole, type ServerContext } from '../http.ts';
import { pickLang } from '../auth/sso-messages.ts';
import { SUITE_TASK_LIMIT } from '../route-limits.ts';
import { occurrenceOf } from '../services/suite-tasks.ts';
import { activityParams, suiteTaskBody } from '../validation.ts';

export async function registerSuiteTaskRoutes(app: FastifyInstance, ctx: ServerContext): Promise<void> {
  const tasks = ctx.suiteTasks;
  const tokens = ctx.tokens;
  if (!tasks || !tokens) return;
  const limited = { config: { rateLimit: SUITE_TASK_LIMIT } };
  /** The person's access token, refreshed if needed; null when they must sign in again. */
  const accessToken = (req: FastifyRequest) => (req.sessionToken ? tokens.accessToken(req.sessionToken, req.log) : Promise.resolve(null));

  /**
   * Where the person can send a task: every configured app's targets, asked in parallel. `signIn` is true when the
   * person must sign in again (then no app was asked, or an app did not accept the token).
   */
  app.get('/api/suite-tasks/targets', limited, async (req) => {
    requireRole(req, 'editor');
    const token = await accessToken(req);
    if (!token) return { signIn: true, sources: [] };
    return tasks.targets(token, pickLang(req.headers['accept-language']), req.log);
  });

  /**
   * Sends the occurrence of the activity on `date` as a task to `app`'s target `target` and records it. Answers
   * `{ state: "ok", task, appName }`, or `{ state }` with `sign_in`, `forbidden`, `unsupported`, `unavailable`,
   * `not_found` (the target is gone) or `unknown_app`. A state answer is not an HTTP error, so that the web client
   * keeps the person's session. 404 when the activity has no occurrence on that date.
   */
  app.post('/api/activities/:id/suite-task', limited, async (req) => {
    const user = requireRole(req, 'editor');
    const { id } = parse(activityParams, req.params);
    const body = parse(suiteTaskBody, req.body);
    occurrenceOf(ctx.records, id, body.date);
    const token = await accessToken(req);
    if (!token) return { state: 'sign_in' };
    return tasks.send(id, body.date, body.app, body.target, user, token, pickLang(req.headers['accept-language']), req.log);
  });

  /**
   * Asks the other apps how the plan's tasks are doing and records it; a task that is done marks its occurrence done,
   * once. Each task is asked about at most once a minute. Answers `{ signIn, changed }`: `changed` is the number of
   * links that changed, so that the page loads the plan again. Never an HTTP error for the other apps.
   */
  app.post('/api/suite-tasks/status', limited, async (req) => {
    const user = requireRole(req, 'editor');
    if (!tasks.hasOpenTasks()) return { signIn: false, changed: 0 };
    const token = await accessToken(req);
    if (!token) return { signIn: true, changed: 0 };
    return tasks.refreshStatus(token, pickLang(req.headers['accept-language']), user.id, req.log);
  });
}
