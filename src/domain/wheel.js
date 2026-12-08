// Geometry of the annual planning wheel. The year runs clockwise from the top: 1 January at 12 o'clock. Months form
// the outer ring, quarters the next ring, and each category has its own ring inside them, where its activities are
// drawn at the angle of their date. The SVG wheel on screen and the wheel in the PDF use the same numbers.

import { dayOfYear, daysInMonth, daysInYear, toIso } from './dates.js';

export const WHEEL = {
  size: 800,
  center: 400,
  monthOuter: 384,
  monthInner: 330,
  quarterOuter: 326,
  quarterInner: 300,
  ringsOuter: 294,
  ringsInner: 108,
};

/** The angle in degrees (0 = top, clockwise) of the middle of a day. */
export function angleOfDate(iso) {
  const year = Number(iso.slice(0, 4));
  return ((dayOfYear(iso) - 0.5) / daysInYear(year)) * 360;
}

/** The angle at the start of a day (0:00). */
export function angleAtDayStart(iso) {
  const year = Number(iso.slice(0, 4));
  return ((dayOfYear(iso) - 1) / daysInYear(year)) * 360;
}

/** Start and end angles of a month. */
export function monthAngles(year, month) {
  const start = angleAtDayStart(toIso(year, month, 1));
  const end = month === 12 ? 360 : angleAtDayStart(toIso(year, month + 1, 1));
  return { start, end, mid: (start + end) / 2, days: daysInMonth(year, month) };
}

export function quarterAngles(year, quarter) {
  const first = monthAngles(year, quarter * 3 - 2);
  const last = monthAngles(year, quarter * 3);
  return { start: first.start, end: last.end, mid: (first.start + last.end) / 2 };
}

/** A point at radius r and angle a (degrees from the top, clockwise). */
export function point(r, a, c = WHEEL.center) {
  const rad = ((a - 90) * Math.PI) / 180;
  return { x: round(c + r * Math.cos(rad)), y: round(c + r * Math.sin(rad)) };
}

function round(n) {
  return Math.round(n * 100) / 100;
}

/** An SVG path for a ring segment between two radii and two angles. */
export function ringSegment(r0, r1, a0, a1, c = WHEEL.center) {
  const large = a1 - a0 > 180 ? 1 : 0;
  if (a1 - a0 >= 359.999) {
    // A full ring: two half arcs on each radius.
    const o1 = point(r1, 0, c);
    const o2 = point(r1, 180, c);
    const i1 = point(r0, 0, c);
    const i2 = point(r0, 180, c);
    return `M ${o1.x} ${o1.y} A ${r1} ${r1} 0 1 1 ${o2.x} ${o2.y} A ${r1} ${r1} 0 1 1 ${o1.x} ${o1.y} Z M ${i1.x} ${i1.y} A ${r0} ${r0} 0 1 0 ${i2.x} ${i2.y} A ${r0} ${r0} 0 1 0 ${i1.x} ${i1.y} Z`;
  }
  const p1 = point(r1, a0, c);
  const p2 = point(r1, a1, c);
  const p3 = point(r0, a1, c);
  const p4 = point(r0, a0, c);
  return `M ${p1.x} ${p1.y} A ${r1} ${r1} 0 ${large} 1 ${p2.x} ${p2.y} L ${p3.x} ${p3.y} A ${r0} ${r0} 0 ${large} 0 ${p4.x} ${p4.y} Z`;
}

/** An arc path along radius r, for text that follows the ring. */
export function arcPath(r, a0, a1, c = WHEEL.center) {
  const p1 = point(r, a0, c);
  const p2 = point(r, a1, c);
  return `M ${p1.x} ${p1.y} A ${r} ${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${p2.x} ${p2.y}`;
}

/** The same arc drawn from a1 back to a0 (counter-clockwise), so text on the lower half reads left to right. */
export function arcPathReversed(r, a0, a1, c = WHEEL.center) {
  const p1 = point(r, a1, c);
  const p2 = point(r, a0, c);
  return `M ${p1.x} ${p1.y} A ${r} ${r} 0 ${a1 - a0 > 180 ? 1 : 0} 0 ${p2.x} ${p2.y}`;
}

/** The inner and outer radius of each category ring, outermost first. */
export function categoryRings(count) {
  if (count === 0) return [];
  const width = (WHEEL.ringsOuter - WHEEL.ringsInner) / count;
  return Array.from({ length: count }, (_, i) => ({ outer: WHEEL.ringsOuter - i * width, inner: WHEEL.ringsOuter - (i + 1) * width, mid: WHEEL.ringsOuter - (i + 0.5) * width, width }));
}

/**
 * Positions for the occurrences of a year. Occurrences of the same category that would overlap are moved inwards
 * or outwards within their ring, so each marker stays visible and clickable.
 */
export function markerPositions(occurrenceList, categories) {
  const rings = categoryRings(categories.length);
  const markerRadius = Math.max(4, Math.min(9, (rings[0]?.width ?? 18) / 2.6));
  const placed = [];
  const byCategory = new Map(categories.map((c, i) => [c.id, i]));
  const lastAngle = new Map();
  for (const o of occurrenceList) {
    const index = byCategory.get(o.activity.categoryId);
    if (index === undefined) continue;
    const ring = rings[index];
    const angle = angleOfDate(o.date);
    // How close in degrees two markers can be on this ring without overlapping.
    const minGap = ((markerRadius * 2.1) / (2 * Math.PI * ring.mid)) * 360;
    const previous = lastAngle.get(index);
    let lane = 0;
    if (previous && angle - previous.angle < minGap) lane = (previous.lane + 1) % 3;
    lastAngle.set(index, { angle, lane });
    const offset = lane === 0 ? 0 : (lane === 1 ? -1 : 1) * Math.min(ring.width / 3, markerRadius * 1.6);
    const r = ring.mid + offset;
    placed.push({ ...o, angle, r, ...point(r, angle), size: markerRadius, color: categories[index].color });
  }
  return { markers: placed, rings, markerRadius };
}

/**
 * The layer of other apps' deadlines on the wheel: a band inside the centre circle, around the year, so the
 * category rings stay as they are. Two lanes, outer first.
 */
export const LAYER_BAND = { lanes: [89, 78], size: 4.5 };

/**
 * One marker per day for the layer's items of a year (items: { date }), at the angle of the day. A day close to the
 * previous one goes to the other lane, so neighbouring markers stay apart.
 */
export function layerMarkerPositions(items, year) {
  const byDate = new Map();
  for (const item of items) {
    if (!item.date.startsWith(`${year}-`)) continue;
    const list = byDate.get(item.date);
    if (list) list.push(item);
    else byDate.set(item.date, [item]);
  }
  const outer = LAYER_BAND.lanes[0];
  const minGap = ((LAYER_BAND.size * 2.4) / (2 * Math.PI * outer)) * 360;
  const markers = [];
  let previous = null;
  for (const date of [...byDate.keys()].sort()) {
    const angle = angleOfDate(date);
    const lane = previous && angle - previous.angle < minGap ? 1 - previous.lane : 0;
    previous = { angle, lane };
    markers.push({ date, items: byDate.get(date), angle, lane, size: LAYER_BAND.size, ...point(LAYER_BAND.lanes[lane], angle) });
  }
  return markers;
}
