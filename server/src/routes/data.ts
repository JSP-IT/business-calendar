// The shared plan in server mode. Viewers read; editors change categories, people, activities and templates; admins
// also replace everything from a backup file.
import type { FastifyInstance } from 'fastify';
import { BackupError, LIMITS, parseBackup } from '../../../src/io/backup.js';
import { HttpError, parse, requireRole, type ServerContext } from '../http.ts';
import { pickLang } from '../auth/sso-messages.ts';
import { isKind, isRecordId, type Kind, type PlanWithTasks } from '../services/records.ts';
import { clientLinks, taskLinks } from '../services/task-links.ts';
import { putBody } from '../validation.ts';

function target(params: unknown): { kind: Kind; id: string } {
  const { kind = '', id = '' } = params as { kind?: string; id?: string };
  if (!isKind(kind)) throw new HttpError(404, 'Not found', 'not_found');
  if (!isRecordId(id)) throw new HttpError(400, 'Invalid id', 'validation', { path: 'id' });
  return { kind, id };
}

export async function registerDataRoutes(app: FastifyInstance, ctx: ServerContext): Promise<void> {
  /**
   * Everything the web client shows, with the version of every record and the occurrences sent as tasks to other apps
   * (`suiteTasks`). Settings are personal and not stored here.
   */
  app.get('/api/data', async (req) => {
    requireRole(req, 'viewer');
    return { ...ctx.records.load(), suiteTasks: clientLinks(taskLinks(ctx.db)) };
  });

  /** Creates (version 0) or changes a record. A stale version gives 409 with the current record. */
  app.put('/api/:kind/:id', async (req) => {
    const user = requireRole(req, 'editor');
    const { kind, id } = target(req.params);
    const body = parse(putBody, req.body);
    return ctx.records.put(kind, id, body.data, body.version, user.id);
  });

  app.delete('/api/:kind/:id', async (req, reply) => {
    const user = requireRole(req, 'editor');
    const { kind, id } = target(req.params);
    ctx.records.delete(kind, id, user.id);
    return reply.status(204).send();
  });

  /** The plan as a backup file, for everyone who can see it. */
  app.get('/api/backup', async (req, reply) => {
    requireRole(req, 'viewer');
    const backup = ctx.records.backup(pickLang(req.headers['accept-language']));
    return reply.header('Content-Disposition', `attachment; filename="business-calendar-backup-${backup.exportedAt.slice(0, 10)}.json"`).send(backup);
  });

  // Importing a backup reads the body as text, so the backup is checked exactly like an import in the browser.
  await app.register(async (scope) => {
    scope.removeContentTypeParser('application/json');
    scope.addContentTypeParser('application/json', { parseAs: 'string', bodyLimit: LIMITS.backupBytes + 1024 }, (_req, body, done) => done(null, body));

    /**
     * Replaces the whole plan with a backup file in one transaction, with its task links. Personal settings in the
     * file are not used.
     */
    scope.post('/api/backup', async (req) => {
      const user = requireRole(req, 'admin');
      let plan: PlanWithTasks;
      try {
        const { categories, persons, activities, templates, suiteTasks } = parseBackup(typeof req.body === 'string' ? req.body : '');
        plan = { categories, persons, activities, templates, suiteTasks } as PlanWithTasks;
      } catch (err) {
        if (err instanceof BackupError) {
          throw new HttpError(err.code === 'tooLarge' ? 413 : 400, err.message, 'backup', { reason: err.code, path: err.path });
        }
        throw err;
      }
      ctx.records.replaceAll(plan, user.id);
      return { ok: true, counts: { categories: plan.categories.length, persons: plan.persons.length, activities: plan.activities.length, templates: plan.templates.length } };
    });
  });
}
