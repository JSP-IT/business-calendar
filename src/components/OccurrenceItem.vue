<script setup>
// One occurrence of an activity in a list: a done checkbox, the category colour, the title and details.
import { computed } from 'vue';
import { Diamond } from '@lucide/vue';
import { formatDate, t } from '../i18n/index.js';
import { canEdit } from '../session.js';

const props = defineProps({
  occurrence: { type: Object, required: true },
  categories: { type: Array, required: true },
  personName: { type: Function, required: true },
  today: { type: String, required: true },
  showDate: { type: Boolean, default: true },
  showYear: { type: Boolean, default: false },
});
const emit = defineEmits(['open', 'toggle']);
const category = computed(() => props.categories.find((c) => c.id === props.occurrence.activity.categoryId));
const overdue = computed(() => !props.occurrence.done && props.occurrence.date < props.today);
</script>

<template>
  <li class="occurrence" :class="{ done: occurrence.done, overdue }">
    <input
      type="checkbox"
      :checked="occurrence.done"
      :disabled="!canEdit()"
      :aria-label="t('activity.markDoneFor', { title: occurrence.activity.title, date: formatDate(occurrence.date) })"
      @change="emit('toggle', occurrence, $event.target.checked)"
    />
    <span class="dot" :style="{ background: category?.color }" aria-hidden="true"></span>
    <button type="button" class="occurrence-main" @click="emit('open', occurrence)">
      <span class="occurrence-title">
        <Diamond v-if="occurrence.activity.deadline" :size="13" class="deadline-icon" :aria-label="t('activity.deadline')" />
        {{ occurrence.activity.title }}
      </span>
      <span class="occurrence-meta">
        <span v-if="showDate">{{ formatDate(occurrence.date, showYear) }}</span>
        <span v-if="category">{{ category.name }}</span>
        <span v-if="occurrence.activity.personId">{{ personName(occurrence.activity.personId) }}</span>
        <span v-if="overdue" class="tag tag-overdue">{{ t('status.overdue') }}</span>
      </span>
    </button>
  </li>
</template>
