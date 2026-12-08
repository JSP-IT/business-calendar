<script setup>
// The annual planning wheel: months on the outer ring, quarters inside them and one ring per category, with each
// activity drawn at the angle of its date. Months and quarters open the month and quarter views; activities open
// their details. Every interactive part is a focusable button with a text label. Deadlines of other apps (the layer)
// are drawn as hollow squares in a band around the year, one per day, and open their read-only details.
import { computed } from 'vue';
import { LAYER_BAND, WHEEL, angleOfDate, arcPath, arcPathReversed, layerMarkerPositions, markerPositions, monthAngles, point, quarterAngles, ringSegment } from '../domain/wheel.js';
import { formatDate, months, monthsShort, t } from '../i18n/index.js';

const props = defineProps({
  year: { type: Number, required: true },
  occurrences: { type: Array, required: true },
  categories: { type: Array, required: true },
  today: { type: String, required: true },
  personName: { type: Function, required: true },
  /** Items of other apps, read-only (see suite-layer.js). */
  layer: { type: Array, default: () => [] },
});
const emit = defineEmits(['open', 'month', 'quarter', 'layer']);

const monthList = computed(() =>
  Array.from({ length: 12 }, (_, i) => {
    const a = monthAngles(props.year, i + 1);
    // Labels on the lower half run the other way, so they are not upside down.
    const lower = a.mid > 90 && a.mid < 270;
    const r = lower ? WHEEL.monthInner + 21 : WHEEL.monthOuter - 21;
    return {
      month: i + 1,
      path: ringSegment(WHEEL.monthInner, WHEEL.monthOuter, a.start, a.end),
      labelPath: lower ? arcPathReversed(r, a.start + 0.5, a.end - 0.5) : arcPath(r, a.start + 0.5, a.end - 0.5),
      label: monthsShort()[i],
      name: months()[i],
      current: props.today.startsWith(`${props.year}-${String(i + 1).padStart(2, '0')}`),
    };
  }),
);

const quarterList = computed(() =>
  [1, 2, 3, 4].map((q) => {
    const a = quarterAngles(props.year, q);
    return { quarter: q, path: ringSegment(WHEEL.quarterInner, WHEEL.quarterOuter, a.start, a.end), label: point((WHEEL.quarterInner + WHEEL.quarterOuter) / 2, a.mid) };
  }),
);

const placed = computed(() => markerPositions(props.occurrences, props.categories));
const rings = computed(() => placed.value.rings.map((ring, i) => ({ ...ring, category: props.categories[i], path: ringSegment(ring.inner, ring.outer, 0, 360) })));
const spokes = computed(() =>
  Array.from({ length: 12 }, (_, i) => {
    const a = monthAngles(props.year, i + 1).start;
    return { from: point(WHEEL.ringsInner, a), to: point(WHEEL.ringsOuter, a) };
  }),
);

const todayLine = computed(() => {
  if (!props.today.startsWith(String(props.year))) return null;
  const a = angleOfDate(props.today);
  return { from: point(WHEEL.ringsInner - 4, a), to: point(WHEEL.monthOuter + 8, a), dot: point(WHEEL.monthOuter + 8, a) };
});

const stats = computed(() => ({ done: props.occurrences.filter((o) => o.done).length, total: props.occurrences.length }));

function status(o) {
  if (o.done) return t('status.done');
  if (o.date < props.today) return t('status.overdue');
  return t('status.open');
}

function label(o) {
  const category = props.categories.find((c) => c.id === o.activity.categoryId);
  const parts = [formatDate(o.date), o.activity.title, o.activity.deadline ? t('activity.deadline') : '', category?.name ?? '', o.activity.personId ? props.personName(o.activity.personId) : '', status(o)];
  return parts.filter(Boolean).join(', ');
}

// A separate computation from the plan's markers: the layer arriving later does not redo them.
const layerMarkers = computed(() => layerMarkerPositions(props.layer, props.year));

function layerLabel(m) {
  const items = m.items.map((i) => `${i.title} (${i.appName})`).join('; ');
  return `${t('layer.day', { count: m.items.length, date: formatDate(m.date) })}: ${items}`;
}

function diamond(m) {
  const s = m.size * 1.3;
  return `M ${m.x} ${m.y - s} L ${m.x + s} ${m.y} L ${m.x} ${m.y + s} L ${m.x - s} ${m.y} Z`;
}

function key(e, fn) {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    fn();
  }
}
</script>

<template>
  <figure class="wheel">
    <svg :viewBox="`0 0 ${WHEEL.size} ${WHEEL.size}`" role="group" :aria-label="t('wheel.label', { year, done: stats.done, total: stats.total })">
      <g class="wheel-months">
        <g
          v-for="m in monthList"
          :key="m.month"
          class="wheel-month"
          :class="{ current: m.current, odd: m.month % 2 === 1 }"
          role="button"
          tabindex="0"
          :aria-label="t('wheel.openMonth', { month: m.name })"
          @click="emit('month', m.month)"
          @keydown="key($event, () => emit('month', m.month))"
        >
          <title>{{ t('wheel.openMonth', { month: m.name }) }}</title>
          <path :d="m.path" />
          <path :id="`wheel-month-label-${m.month}`" :d="m.labelPath" fill="none" stroke="none" />
          <text class="wheel-month-label" aria-hidden="true">
            <textPath :href="`#wheel-month-label-${m.month}`" startOffset="50%" text-anchor="middle">{{ m.label }}</textPath>
          </text>
        </g>
      </g>
      <g class="wheel-quarters">
        <g
          v-for="q in quarterList"
          :key="q.quarter"
          class="wheel-quarter"
          role="button"
          tabindex="0"
          :aria-label="t('wheel.openQuarter', { quarter: q.quarter })"
          @click="emit('quarter', q.quarter)"
          @keydown="key($event, () => emit('quarter', q.quarter))"
        >
          <title>{{ t('wheel.openQuarter', { quarter: q.quarter }) }}</title>
          <path :d="q.path" />
          <text :x="q.label.x" :y="q.label.y" dy="0.35em" text-anchor="middle" aria-hidden="true">Q{{ q.quarter }}</text>
        </g>
      </g>
      <g class="wheel-rings" aria-hidden="true">
        <path v-for="ring in rings" :key="ring.category.id" :d="ring.path" :fill="ring.category.color" class="wheel-ring" />
        <line v-for="(s, i) in spokes" :key="i" :x1="s.from.x" :y1="s.from.y" :x2="s.to.x" :y2="s.to.y" class="wheel-spoke" />
      </g>
      <g v-if="todayLine" class="wheel-today" aria-hidden="true">
        <line :x1="todayLine.from.x" :y1="todayLine.from.y" :x2="todayLine.to.x" :y2="todayLine.to.y" />
        <circle :cx="todayLine.dot.x" :cy="todayLine.dot.y" r="6" />
      </g>
      <g class="wheel-markers">
        <g
          v-for="m in placed.markers"
          :key="`${m.activity.id}-${m.date}`"
          class="wheel-marker"
          :class="{ done: m.done, overdue: !m.done && m.date < today, deadline: m.activity.deadline }"
          role="button"
          tabindex="0"
          :aria-label="label(m)"
          @click="emit('open', m)"
          @keydown="key($event, () => emit('open', m))"
        >
          <title>{{ label(m) }}</title>
          <circle class="wheel-marker-hit" :cx="m.x" :cy="m.y" :r="m.size + 4" />
          <path v-if="m.activity.deadline" :d="diamond(m)" :fill="m.done ? 'var(--surface)' : m.color" :stroke="m.color" />
          <circle v-else :cx="m.x" :cy="m.y" :r="m.size" :fill="m.done ? 'var(--surface)' : m.color" :stroke="m.color" />
        </g>
      </g>
      <g class="wheel-center" aria-hidden="true">
        <circle :cx="WHEEL.center" :cy="WHEEL.center" :r="WHEEL.ringsInner - 10" />
        <text :x="WHEEL.center" :y="WHEEL.center - 8" text-anchor="middle" class="wheel-year">{{ year }}</text>
        <text :x="WHEEL.center" :y="WHEEL.center + 26" text-anchor="middle" class="wheel-progress">{{ t('wheel.progress', stats) }}</text>
      </g>
      <g v-if="layerMarkers.length" class="wheel-layer">
        <circle :cx="WHEEL.center" :cy="WHEEL.center" :r="LAYER_BAND.lanes[0]" class="wheel-layer-guide" aria-hidden="true" />
        <g
          v-for="m in layerMarkers"
          :key="m.date"
          class="wheel-layer-marker"
          role="button"
          tabindex="0"
          :aria-label="layerLabel(m)"
          @click="emit('layer', m.items)"
          @keydown="key($event, () => emit('layer', m.items))"
        >
          <title>{{ layerLabel(m) }}</title>
          <circle class="wheel-marker-hit" :cx="m.x" :cy="m.y" :r="m.size + 3.5" />
          <rect :x="m.x - m.size" :y="m.y - m.size" :width="m.size * 2" :height="m.size * 2" rx="1.5" />
          <circle v-if="m.items.length > 1" :cx="m.x" :cy="m.y" r="1.6" class="wheel-layer-more" />
        </g>
      </g>
    </svg>
  </figure>
</template>
