<script setup>
// Filters for the calendar: categories (toggle chips), the responsible person and the status.
import { computed } from 'vue';
import { t } from '../i18n/index.js';

const props = defineProps({
  filter: { type: Object, required: true },
  categories: { type: Array, required: true },
  persons: { type: Array, required: true },
});
const emit = defineEmits(['update']);

const active = computed(() => props.filter.categories.length > 0 || props.filter.person !== '' || props.filter.status !== 'all');

function toggle(id) {
  const list = props.filter.categories.includes(id) ? props.filter.categories.filter((c) => c !== id) : [...props.filter.categories, id];
  emit('update', { ...props.filter, categories: list });
}

function clear() {
  emit('update', { categories: [], person: '', status: 'all' });
}
</script>

<template>
  <div class="filter-bar" role="search" :aria-label="t('filter.label')">
    <fieldset class="filter-categories">
      <legend class="visually-hidden">{{ t('filter.categories') }}</legend>
      <button
        v-for="c in categories"
        :key="c.id"
        type="button"
        class="filter-chip"
        :class="{ on: filter.categories.includes(c.id) }"
        :style="{ '--chip': c.color }"
        :aria-pressed="filter.categories.includes(c.id) ? 'true' : 'false'"
        @click="toggle(c.id)"
      >
        <span class="dot" aria-hidden="true"></span>{{ c.name }}
      </button>
    </fieldset>
    <div class="filter-selects">
      <label class="inline-field">
        <span>{{ t('filter.person') }}</span>
        <select :value="filter.person" @change="emit('update', { ...filter, person: $event.target.value })">
          <option value="">{{ t('filter.everyone') }}</option>
          <option value="-">{{ t('filter.unassigned') }}</option>
          <option v-for="p in persons" :key="p.id" :value="p.id">{{ p.name }}</option>
        </select>
      </label>
      <label class="inline-field">
        <span>{{ t('filter.status') }}</span>
        <select :value="filter.status" @change="emit('update', { ...filter, status: $event.target.value })">
          <option value="all">{{ t('filter.all') }}</option>
          <option value="open">{{ t('filter.open') }}</option>
          <option value="done">{{ t('filter.done') }}</option>
        </select>
      </label>
      <button v-if="active" type="button" class="button button-small" @click="clear">{{ t('filter.clear') }}</button>
      <!-- More choices of the page, such as the layer of other apps' deadlines. -->
      <slot />
    </div>
  </div>
</template>
