// The layer of other apps' deadlines for the web client (server mode with SUITE_AGENDA_URLS only):
// GET /api/suite-layer?from=YYYY-MM-DD&to=YYYY-MM-DD, with the session cookie, for every role.
import type { FastifyInstance } from 'fastify';
import { parse, requireRole, type ServerContext } from '../http.ts';
import { pickLang } from '../auth/sso-messages.ts';
import { sessionKey } from '../auth/sessions.ts';
import type { SessionTokens } from '../auth/tokens.ts';
import type { LayerAnswer, LayerLog, SuiteLayer } from '../services/suite-layer.ts';
import { suiteLayerQuery } from '../validation.ts';

/** How long an answer is reused for the same session, range and language. */
export const LAYER_CACHE_MS = 60_000;
const MAX_CACHE_ENTRIES = 500;

/**
 * Answers of the layer per session, range and language, for at most a minute. A request that is still running is
 * shared too, so quick clicks through the views do not ask the other apps twice. Answers that say "sign in again" or
 * name an app that was not reachable are not kept, so the next look tries again.
 */
export class LayerCache {
  private readonly entries = new Map<string, { at: number; answer: Promise<LayerAnswer> }>();
  private readonly now: () => number;

  constructor(now: () => number) {
    this.now = now;
  }

  get(session: string, key: string, load: () => Promise<LayerAnswer>): Promise<LayerAnswer> {
    const id = `${session} ${key}`;
    const now = this.now();
    const hit = this.entries.get(id);
    if (hit && now - hit.at < LAYER_CACHE_MS && now >= hit.at) return hit.answer;
    if (hit) this.entries.delete(id);
    if (this.entries.size >= MAX_CACHE_ENTRIES) this.prune(now);
    const answer = load();
    const entry = { at: now, answer };
    this.entries.set(id, entry);
    answer.then(
      (a) => {
        if ((a.signIn || a.sources.some((s) => s.state === 'unavailable')) && this.entries.get(id) === entry) this.entries.delete(id);
      },
      () => {
        if (this.entries.get(id) === entry) this.entries.delete(id);
      },
    );
    return answer;
  }

  /** Forgets everything of a session, e.g. when it signs out. */
  forget(session: string): void {
    for (const id of this.entries.keys()) if (id.startsWith(`${session} `)) this.entries.delete(id);
  }

  private prune(now: number): void {
    for (const [id, e] of this.entries) if (now - e.at >= LAYER_CACHE_MS) this.entries.delete(id);
    // Still full: drop the oldest.
    for (const id of this.entries.keys()) {
      if (this.entries.size < MAX_CACHE_ENTRIES) break;
      this.entries.delete(id);
    }
  }
}

/** What the layer needs in server mode with SUITE_AGENDA_URLS. */
export interface SuiteCalls {
  layer: SuiteLayer;
  tokens: SessionTokens;
  cache: LayerCache;
}

export async function registerSuiteLayerRoutes(app: FastifyInstance, ctx: ServerContext): Promise<void> {
  const suite = ctx.suite;
  if (!suite) return;
  const { layer, tokens, cache } = suite;
  app.get('/api/suite-layer', async (req) => {
    requireRole(req, 'viewer');
    const q = parse(suiteLayerQuery, req.query);
    const lang = pickLang(req.headers['accept-language']);
    const sessionToken = req.sessionToken!;
    const log: LayerLog = req.log;
    return cache.get(sessionKey(sessionToken), `${q.from} ${q.to} ${lang}`, async () => {
      const token = await tokens.accessToken(sessionToken, req.log);
      if (!token) return { items: [], sources: [], signIn: true };
      return layer.load(token, lang, q.from, q.to, log);
    });
  });
}
