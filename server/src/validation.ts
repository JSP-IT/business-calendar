import { z } from 'zod';
import { daysBetween, isIsoDate } from '../../src/domain/dates.js';
import { MAX_AGENDA_DAYS } from './services/suite.ts';
import { MAX_LAYER_DAYS } from './services/suite-layer.ts';
import { isTimeZone } from './services/dates.ts';

/** A calendar date as YYYY-MM-DD, as the app accepts it (years 1900–2200). */
export const isoDate = z.string().refine((s) => isIsoDate(s), 'Expected a date as YYYY-MM-DD');

/** An IANA time zone the runtime knows, e.g. Europe/Helsinki. */
export const timeZone = z.string().max(64).refine(isTimeZone, 'Unknown time zone');

/** Query of the JSP-IT Business Suite feed: the day and the time zone that defines it, both optional. */
export const suiteFeedQuery = z.object({ date: isoDate.optional(), tz: timeZone.optional() });

/**
 * Query of the JSP-IT Business Suite agenda: the first and the last day (both required, at most MAX_AGENDA_DAYS days)
 * and the time zone that defines them (optional).
 */
export const suiteAgendaQuery = z
  .object({ from: isoDate, to: isoDate, tz: timeZone.optional() })
  .refine((q) => q.to >= q.from, { message: 'to must not be before from', path: ['to'] })
  .refine((q) => q.to < q.from || daysBetween(q.from, q.to) < MAX_AGENDA_DAYS, { message: `At most ${MAX_AGENDA_DAYS} days`, path: ['to'] });

/** Query of the layer of other apps' deadlines: the first and the last day shown, at most MAX_LAYER_DAYS days. */
export const suiteLayerQuery = z
  .object({ from: isoDate, to: isoDate })
  .refine((q) => q.to >= q.from, { message: 'to must not be before from', path: ['to'] })
  .refine((q) => q.to < q.from || daysBetween(q.from, q.to) < MAX_LAYER_DAYS, { message: `At most ${MAX_LAYER_DAYS} days`, path: ['to'] });

/** Query of adding the JSP-IT Business Suite demo data: the time zone that defines "today" (optional). */
export const suiteDemoQuery = z.object({ tz: timeZone.optional() });

/** The id of an administrators' message of the suite bar in a path: a positive whole number. */
export const suiteBarMessageParams = z.object({
  id: z
    .string()
    .regex(/^[1-9]\d{0,14}$/)
    .transform(Number),
});

/** The language a person chose with the app's own switch. */
export const suiteBarLanguage = z.object({ language: z.enum(['en', 'fi']) });

/** The activity of a path, e.g. POST /api/activities/:id/suite-task. */
export const activityParams = z.object({ id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/) });

/** Sending an occurrence (the activity's date) as a task to a target of another app, as the targets answer named them. */
export const suiteTaskBody = z.object({
  date: isoDate,
  app: z.string().regex(/^[a-z0-9-]{1,40}$/),
  target: z.string().regex(/^[A-Za-z0-9_.:-]{1,80}$/),
});

/** A change of one record: its data and the version it was made from (0 for a new record). */
export const putBody = z.object({
  data: z.unknown(),
  version: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
});
