<script setup>
// A month as a calendar grid (weeks start on Monday). On narrow screens the grid becomes a list of days. Deadlines of
// other apps (the layer) follow the plan's activities of each day, as outlined chips with the app's monogram.
import { computed } from 'vue';
import { Plus } from '@lucide/vue';
import { daysInMonth, toIso, weekday } from '../domain/dates.js';
import { formatDate, months, t, weekdaysShort } from '../i18n/index.js';
import { whenText } from '../suite-layer.js';

const props = defineProps({
  year: { type: Number, required: true },
  month: { type: Number, required: true },
  occurrences: { type: Array, required: true },
  categories: { type: Array, required: true },
  today: { type: String, required: true },
  canCreate: { type: Boolean, default: true },
  /** Items of other apps, read-only (see suite-layer.js). */
  layer: { type: Array, default: () => [] },
});
const emit = defineEmits(['open', 'create', 'layer']);

const cells = computed(() => {
  const first = toIso(props.year, props.month, 1);
  const blanks = weekday(first);
  const list = Array.from({ length: blanks }, (_, i) => ({ key: `b${i}`, blank: true }));
  for (let d = 1; d <= daysInMonth(props.year, props.month); d++) {
    const date = toIso(props.year, props.month, d);
    list.push({ key: date, date, day: d, items: props.occurrences.filter((o) => o.date === date), today: date === props.today, weekend: weekday(date) >= 5 });
  }
  return list;
});

// Kept apart from the cells, so the layer arriving later does not redo the plan's part of the grid.
const layerByDate = computed(() => {
  const map = new Map();
  for (const item of props.layer) {
    const list = map.get(item.date);
    if (list) list.push(item);
    else map.set(item.date, [item]);
  }
  return map;
});
const layerOf = (date) => layerByDate.value.get(date) ?? [];

const colorOf = (id) => props.categories.find((c) => c.id === id)?.color ?? '#888888';
</script>

<template>
  <section class="month-view" :aria-label="`${months()[month - 1]} ${year}`">
    <div class="month-grid" role="presentation">
      <div v-for="w in weekdaysShort()" :key="w" class="month-weekday" aria-hidden="true">{{ w }}</div>
      <div
        v-for="cell in cells"
        :key="cell.key"
        class="month-cell"
        :class="{ blank: cell.blank, today: cell.today, weekend: cell.weekend, empty: !cell.blank && cell.items.length === 0 && layerOf(cell.date).length === 0 }"
      >
        <template v-if="!cell.blank">
          <div class="month-cell-head">
            <span class="month-day" :aria-label="formatDate(cell.date)">{{ cell.day }}</span>
            <button v-if="canCreate" type="button" class="icon-button add-day" :aria-label="t('activity.newOn', { date: formatDate(cell.date) })" @click="emit('create', cell.date)"><Plus :size="14" aria-hidden="true" /></button>
          </div>
          <ul class="chips">
            <li v-for="o in cell.items" :key="o.activity.id">
              <button
                type="button"
                class="chip"
                :class="{ done: o.done, overdue: !o.done && o.date < today, deadline: o.activity.deadline }"
                :style="{ '--chip': colorOf(o.activity.categoryId) }"
                :aria-label="`${formatDate(o.date)}: ${o.activity.title}${o.activity.deadline ? ', ' + t('activity.deadline') : ''}, ${o.done ? t('status.done') : o.date < today ? t('status.overdue') : t('status.open')}`"
                @click="emit('open', o)"
              >
                {{ o.activity.title }}
              </button>
            </li>
            <li v-for="item in layerOf(cell.date)" :key="item.key">
              <button
                type="button"
                class="chip chip-layer"
                :title="`${item.title} · ${item.appName}`"
                :aria-label="t('layer.item', { title: item.title, app: item.appName, when: whenText(item, formatDate) })"
                @click="emit('layer', [item])"
              >
                <span class="monogram" aria-hidden="true">{{ item.monogram }}</span>{{ item.title }}
              </button>
            </li>
          </ul>
        </template>
      </div>
    </div>
  </section>
</template>
