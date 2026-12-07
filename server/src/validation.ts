import { z } from 'zod';
import { isIsoDate } from '../../src/domain/dates.js';
import { isTimeZone } from './services/dates.ts';

/** A calendar date as YYYY-MM-DD, as the app accepts it (years 1900–2200). */
export const isoDate = z.string().refine((s) => isIsoDate(s), 'Expected a date as YYYY-MM-DD');

/** An IANA time zone the runtime knows, e.g. Europe/Helsinki. */
export const timeZone = z.string().max(64).refine(isTimeZone, 'Unknown time zone');

/** Query of the JSP Business Suite feed: the day and the time zone that defines it, both optional. */
export const suiteFeedQuery = z.object({ date: isoDate.optional(), tz: timeZone.optional() });

/** A change of one record: its data and the version it was made from (0 for a new record). */
export const putBody = z.object({
  data: z.unknown(),
  version: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
});
