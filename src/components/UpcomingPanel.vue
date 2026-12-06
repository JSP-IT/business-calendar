<script setup>
// What needs attention now: overdue activities and those due in the next days.
import { t } from '../i18n/index.js';
import OccurrenceItem from './OccurrenceItem.vue';

defineProps({
  overdue: { type: Array, required: true },
  soon: { type: Array, required: true },
  days: { type: Number, required: true },
  categories: { type: Array, required: true },
  personName: { type: Function, required: true },
  today: { type: String, required: true },
});
const emit = defineEmits(['open', 'toggle']);
</script>

<template>
  <aside class="upcoming" :aria-label="t('upcoming.label')">
    <section v-if="overdue.length" class="upcoming-section">
      <h2 class="upcoming-title overdue-title">{{ t('upcoming.overdue', { count: overdue.length }) }}</h2>
      <ul class="occurrence-list">
        <OccurrenceItem
          v-for="o in overdue"
          :key="`${o.activity.id}-${o.date}`"
          :occurrence="o"
          :categories="categories"
          :person-name="personName"
          :today="today"
          show-year
          @open="emit('open', $event)"
          @toggle="(occ, done) => emit('toggle', occ, done)"
        />
      </ul>
    </section>
    <section class="upcoming-section">
      <h2 class="upcoming-title">{{ t('upcoming.soon', { days }) }}</h2>
      <ul v-if="soon.length" class="occurrence-list">
        <OccurrenceItem
          v-for="o in soon"
          :key="`${o.activity.id}-${o.date}`"
          :occurrence="o"
          :categories="categories"
          :person-name="personName"
          :today="today"
          @open="emit('open', $event)"
          @toggle="(occ, done) => emit('toggle', occ, done)"
        />
      </ul>
      <p v-else class="muted small">{{ t('upcoming.none') }}</p>
    </section>
  </aside>
</template>
