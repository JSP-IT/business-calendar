// Fake JSP-IT Business Suite apps for tests of the calls the calendar makes: each is a local HTTP server that answers
// the agenda or the task endpoints as a test tells it to and records what it was asked. No network access is needed.
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface AgendaRequest {
  method: string;
  path: string;
  query: URLSearchParams;
  authorization: string;
  language: string;
  /** The Idempotency-Key header, or ''. */
  idempotencyKey: string;
  /** The JSON body of a POST, or undefined. */
  body: unknown;
}

export interface Answer {
  status?: number;
  /** JSON body; `raw` sends text as it is. */
  body?: unknown;
  raw?: string;
  headers?: Record<string, string>;
  /** Wait this long before answering. */
  delayMs?: number;
}

export interface FakeApp {
  url: string;
  requests: AgendaRequest[];
  /** How the app answers; the default is an empty agenda of contract 1. */
  answer: (req: AgendaRequest) => Answer;
  close(): Promise<void>;
}

/** An agenda item as the contract describes it, all day at midnight in Helsinki in summer unless given. */
export function agendaItem(id: string, date: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id,
    kind: 'agenda',
    time: `${date}T00:00:00+03:00`,
    allDay: true,
    title: `Item ${id}`,
    tone: 'neutral',
    url: `https://apps.example.test/items/${encodeURIComponent(id)}`,
    ...extra,
  };
}

/** An agenda answer of an app for the asked range. */
export const agenda = (app: string, req: AgendaRequest, items: unknown[]): Answer => ({
  body: { contract: 1, app, from: req.query.get('from'), to: req.query.get('to'), items },
});

export async function startFakeApp(app: string, answer?: (req: AgendaRequest) => Answer): Promise<FakeApp> {
  const fake: FakeApp = {
    url: '',
    requests: [],
    answer: answer ?? ((req) => agenda(app, req, [])),
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const url = new URL(req.url ?? '/', 'http://fake');
      const text = Buffer.concat(chunks).toString('utf8');
      let body: unknown;
      try {
        body = text ? JSON.parse(text) : undefined;
      } catch {
        body = text;
      }
      const request: AgendaRequest = {
        method: req.method ?? 'GET',
        path: url.pathname,
        query: url.searchParams,
        authorization: String(req.headers.authorization ?? ''),
        language: String(req.headers['accept-language'] ?? ''),
        idempotencyKey: String(req.headers['idempotency-key'] ?? ''),
        body,
      };
      fake.requests.push(request);
      const a = fake.answer(request);
      const send = () => {
        if (res.destroyed) return;
        res.writeHead(a.status ?? 200, { 'Content-Type': 'application/json', ...a.headers });
        res.end(a.raw ?? (a.body === undefined ? '' : JSON.stringify(a.body)));
      };
      if (a.delayMs) setTimeout(send, a.delayMs);
      else send();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  fake.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  // Keep-alive connections would hold close() up.
  server.keepAliveTimeout = 1;
  return fake;
}
