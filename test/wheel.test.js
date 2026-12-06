import { describe, expect, it } from 'vitest';
import { WHEEL, angleOfDate, categoryRings, markerPositions, monthAngles, point, quarterAngles, ringSegment } from '../src/domain/wheel.js';
import { defaultCategories, newActivity } from '../src/domain/defaults.js';
import { expand } from '../src/domain/recurrence.js';

describe('planning wheel geometry', () => {
  it('runs the year clockwise from the top', () => {
    expect(monthAngles(2027, 1).start).toBe(0);
    expect(monthAngles(2027, 12).end).toBe(360);
    expect(monthAngles(2027, 7).start).toBeCloseTo((181 / 365) * 360);
    expect(quarterAngles(2027, 3).start).toBeCloseTo(monthAngles(2027, 7).start);
    expect(angleOfDate('2027-01-01')).toBeCloseTo((0.5 / 365) * 360);
    expect(angleOfDate('2028-12-31')).toBeCloseTo((365.5 / 366) * 360);
  });

  it('places points with 0 degrees at the top', () => {
    expect(point(100, 0)).toEqual({ x: 400, y: 300 });
    expect(point(100, 90)).toEqual({ x: 500, y: 400 });
    expect(point(100, 180)).toEqual({ x: 400, y: 500 });
  });

  it('draws segments and full rings', () => {
    const quarter = ringSegment(100, 200, 0, 90);
    expect(quarter.startsWith('M 400 200 A 200 200 0 0 1 600 400')).toBe(true);
    const full = ringSegment(100, 200, 0, 360);
    expect(full.match(/A /g)).toHaveLength(4);
  });

  it('splits the inner area into one ring per category', () => {
    const rings = categoryRings(7);
    expect(rings).toHaveLength(7);
    expect(rings[0].outer).toBe(WHEEL.ringsOuter);
    expect(rings[6].inner).toBeCloseTo(WHEEL.ringsInner);
    expect(categoryRings(0)).toEqual([]);
  });

  it('puts markers on their category ring and moves overlapping ones to other lanes', () => {
    const categories = defaultCategories('en');
    const a = newActivity({ title: 'A', categoryId: 'hr', date: '2027-03-01' });
    const b = newActivity({ title: 'B', categoryId: 'hr', date: '2027-03-01' });
    const c = newActivity({ title: 'C', categoryId: 'gone', date: '2027-03-01' });
    const { markers, rings } = markerPositions(expand([a, b, c], '2027-01-01', '2027-12-31'), categories);
    expect(markers).toHaveLength(2);
    expect(markers[0].r).toBe(rings[1].mid);
    expect(markers[1].r).not.toBe(markers[0].r);
    expect(markers[1].r).toBeGreaterThan(rings[1].inner);
    expect(markers[1].r).toBeLessThan(rings[1].outer);
    expect(markers[0].color).toBe('#c026d3');
  });
});
