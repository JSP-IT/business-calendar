<script setup>
// Months side by side, each with its activities: three months for the quarter view, twelve for the year view.
import { computed } from 'vue';
import { daysInMonth, toIso } from '../domain/dates.js';
import { months, t } from '../i18n/index.js';
import OccurrenceItem from './OccurrenceItem.vue';

const props = defineProps({
  year: { type: Number, required: true },
  monthList: { type: Array, required: true },
  occurrences: { type: Array, required: true },
  categories: { type: Array, required: true },
  personName: { type: Function, required: true },
  today: { type: String, required: true },
  compact: Boolean,
});
const emit = defineEmits(['open', 'toggle', 'month']);

const columns = computed(() =>
  props.monthList.map((m) => {
    const from = toIso(props.year, m, 1);
    const to = toIso(props.year, m, daysInMonth(props.year, m));
    const items = props.occurrences.filter((o) => o.date >= from && o.date <= to);
    return { month: m, name: months()[m - 1], items, done: items.filter((o) => o.done).length };
  }),
);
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
    </section>
  </div>
</template>
