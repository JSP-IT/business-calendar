<script setup>
// Creating and editing an activity. Opened from an occurrence, it also marks that occurrence done. Read-only for
// people who may only view the plan (server mode).
import { computed, reactive, ref } from 'vue';
import { isIsoDate } from '../domain/dates.js';
import { occurrences } from '../domain/recurrence.js';
import { LIMITS } from '../io/backup.js';
import { formatDate, t } from '../i18n/index.js';
import AppModal from './AppModal.vue';

const props = defineProps({
  activity: { type: Object, required: true },
  occurrenceDate: { type: String, default: '' },
  isNew: Boolean,
  readonly: Boolean,
  categories: { type: Array, required: true },
  persons: { type: Array, required: true },
});
const emit = defineEmits(['save', 'delete', 'close', 'toggle']);

const form = reactive({ ...props.activity, done: { ...props.activity.done } });
const errors = ref({});
const confirmDelete = ref(false);
const done = computed(() => Boolean(props.occurrenceDate && form.done[props.occurrenceDate]));

// Marking the occurrence done is saved at once; the form keeps the same state so a later Save does not undo it.
function toggleDone(checked) {
  if (checked) form.done[props.occurrenceDate] = new Date().toISOString();
  else delete form.done[props.occurrenceDate];
  emit('toggle', checked);
}

function validate() {
  const e = {};
  if (!form.title.trim()) e.title = t('activity.error.title');
  if (!isIsoDate(form.date)) e.date = t('activity.error.date');
  if (form.recurrence !== 'none' && form.until && (!isIsoDate(form.until) || form.until < form.date)) e.until = t('activity.error.until');
  if (!form.categoryId) e.categoryId = t('activity.error.category');
  errors.value = e;
  return Object.keys(e).length === 0;
}

function save() {
  if (props.readonly) return;
  if (!validate()) {
    document.getElementById(`activity-${Object.keys(errors.value)[0]}`)?.focus();
    return;
  }
  const until = form.recurrence === 'none' ? '' : form.until;
  // Completions on dates that no longer belong to the activity are dropped.
  const kept = {};
  for (const [date, at] of Object.entries(form.done)) {
    if (occurrences({ ...form, until }, date, date).length) kept[date] = at;
  }
  emit('save', { ...form, title: form.title.trim(), until, done: kept });
}
</script>

<template>
  <AppModal :title="isNew ? t('activity.new') : readonly ? t('activity.view') : t('activity.edit')" wide @close="emit('close')">
    <form id="activity-form" class="form-grid" novalidate @submit.prevent="save">
      <div v-if="occurrenceDate && !isNew" class="span-2 occurrence-done">
        <label class="check">
          <input type="checkbox" :checked="done" :disabled="readonly" @change="toggleDone($event.target.checked)" />
          {{ t('activity.doneOn', { date: formatDate(occurrenceDate) }) }}
        </label>
      </div>
      <label class="field span-2">
        <span>{{ t('activity.title') }}</span>
        <input id="activity-title" v-model="form.title" :readonly="readonly" :maxlength="LIMITS.title" :aria-invalid="errors.title ? 'true' : undefined" aria-describedby="activity-title-error" data-autofocus />
        <span v-if="errors.title" id="activity-title-error" class="field-error">{{ errors.title }}</span>
      </label>
      <label class="field span-2">
        <span>{{ t('activity.description') }}</span>
        <textarea v-model="form.description" :readonly="readonly" rows="3" :maxlength="LIMITS.description"></textarea>
      </label>
      <label class="field">
        <span>{{ t('activity.category') }}</span>
        <select id="activity-categoryId" v-model="form.categoryId" :disabled="readonly" :aria-invalid="errors.categoryId ? 'true' : undefined">
          <option v-for="c in categories" :key="c.id" :value="c.id">{{ c.name }}</option>
        </select>
        <span v-if="errors.categoryId" class="field-error">{{ errors.categoryId }}</span>
      </label>
      <label class="field">
        <span>{{ t('activity.person') }}</span>
        <select v-model="form.personId" :disabled="readonly">
          <option value="">{{ t('activity.nobody') }}</option>
          <option v-for="p in persons" :key="p.id" :value="p.id">{{ p.name }}</option>
        </select>
      </label>
      <label class="field">
        <span>{{ form.recurrence === 'none' ? t('activity.date') : t('activity.firstDate') }}</span>
        <input id="activity-date" v-model="form.date" :readonly="readonly" type="date" min="1900-01-01" max="2200-12-31" :aria-invalid="errors.date ? 'true' : undefined" />
        <span v-if="errors.date" class="field-error">{{ errors.date }}</span>
      </label>
      <label class="field">
        <span>{{ t('activity.recurrence') }}</span>
        <select v-model="form.recurrence" :disabled="readonly">
          <option value="none">{{ t('recurrence.none') }}</option>
          <option value="monthly">{{ t('recurrence.monthly') }}</option>
          <option value="yearly">{{ t('recurrence.yearly') }}</option>
        </select>
      </label>
      <label v-if="form.recurrence !== 'none'" class="field">
        <span>{{ t('activity.until') }}</span>
        <input id="activity-until" v-model="form.until" :readonly="readonly" type="date" :min="form.date" max="2200-12-31" :aria-invalid="errors.until ? 'true' : undefined" />
        <span v-if="errors.until" class="field-error">{{ errors.until }}</span>
        <span v-else class="muted small">{{ t('activity.untilHelp') }}</span>
      </label>
      <label class="check span-2">
        <input v-model="form.deadline" type="checkbox" :disabled="readonly" />
        {{ t('activity.isDeadline') }}
      </label>
      <p v-if="form.recurrence === 'monthly' && Number(form.date.slice(8, 10)) > 28" class="notice span-2">{{ t('activity.monthEndNote') }}</p>
    </form>
    <template #footer>
      <template v-if="readonly">
        <button type="button" class="button" @click="emit('close')">{{ t('common.close') }}</button>
      </template>
      <template v-else>
        <button v-if="!isNew" type="button" class="button button-danger push-left" @click="confirmDelete = true">{{ t('common.delete') }}</button>
        <button type="button" class="button" @click="emit('close')">{{ t('common.cancel') }}</button>
        <button type="submit" form="activity-form" class="button button-primary">{{ t('common.save') }}</button>
      </template>
    </template>
  </AppModal>
  <AppModal v-if="confirmDelete" :title="t('activity.deleteTitle')" @close="confirmDelete = false">
    <p>{{ t(activity.recurrence === 'none' ? 'activity.deleteMessage' : 'activity.deleteRecurring', { title: activity.title }) }}</p>
    <template #footer>
      <button type="button" class="button" data-autofocus @click="confirmDelete = false">{{ t('common.cancel') }}</button>
      <button type="button" class="button button-danger" @click="emit('delete')">{{ t('common.delete') }}</button>
    </template>
  </AppModal>
</template>
