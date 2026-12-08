<script setup>
// Months side by side, each with its activities: three months for the quarter view, twelve for the year view. Deadlines
// of other apps (the layer) are listed under the plan's activities of each month, apart from them.
import { computed } from 'vue';
import { daysInMonth, toIso } from '../domain/dates.js';
import { formatDate, months, t } from '../i18n/index.js';
import { whenText } from '../suite-layer.js';
import OccurrenceItem from './OccurrenceItem.vue';

const props = defineProps({
  year: { type: Number, required: true },
  monthList: { type: Array, required: true },
  occurrences: { type: Array, required: true },
  categories: { type: Array, required: true },
  personName: { type: Function, required: true },
  today: { type: String, required: true },
  compact: Boolean,
  /** Items of other apps, read-only (see suite-layer.js). */
  layer: { type: Array, default: () => [] },
});
const emit = defineEmits(['open', 'toggle', 'month', 'layer']);

const columns = computed(() =>
  props.monthList.map((m) => {
    const from = toIso(props.year, m, 1);
    const to = toIso(props.year, m, daysInMonth(props.year, m));
    const items = props.occurrences.filter((o) => o.date >= from && o.date <= to);
    return { month: m, name: months()[m - 1], items, done: items.filter((o) => o.done).length };
  }),
);

// Apart from the columns, so the layer arriving later does not redo the plan's lists.
const layerByMonth = computed(() => {
  const map = new Map();
  for (const item of props.layer) {
    const m = Number(item.date.slice(5, 7));
    if (Number(item.date.slice(0, 4)) !== props.year) continue;
    const list = map.get(m);
    if (list) list.push(item);
    else map.set(m, [item]);
  }
  return map;
});
</script>

<template>
  <div class="period-list" :class="{ compact }">
    <section v-for="col in columns" :key="col.month" class="period-month" :aria-labelledby="`period-${col.month}`">
      <header class="period-head">
        <h3 :id="`period-${col.month}`">
          <button type="button" class="link-button" @click="emit('month', col.month)">{{ col.name }}</button>
        </h3>
        <span class="muted small">{{ t('period.count', { done: col.done, total: col.items.length }) }}</span>
      </header>
      <ul v-if="col.items.length" class="occurrence-list">
        <OccurrenceItem
          v-for="o in col.items"
          :key="`${o.activity.id}-${o.date}`"
          :occurrence="o"
          :categories="categories"
          :person-name="personName"
          :today="today"
          @open="emit('open', $event)"
          @toggle="(occ, done) => emit('toggle', occ, done)"
        />
      </ul>
      <p v-else class="muted small empty-month">{{ t('period.empty') }}</p>
      <ul v-if="layerByMonth.get(col.month)" class="layer-list" :aria-label="t('layer.toggle')">
        <li v-for="item in layerByMonth.get(col.month)" :key="item.key" class="layer-entry">
          <span class="monogram" aria-hidden="true">{{ item.monogram }}</span>
          <button type="button" class="occurrence-main" :aria-label="t('layer.item', { title: item.title, app: item.appName, when: whenText(item, formatDate) })" @click="emit('layer', [item])">
            <span class="occurrence-title">{{ item.title }}</span>
            <span class="occurrence-meta">
              <span>{{ whenText(item, (d) => formatDate(d, false)) }}</span>
              <span>{{ item.appName }}</span>
            </span>
          </button>
        </li>
      </ul>
    </section>
  </div>
</template>
