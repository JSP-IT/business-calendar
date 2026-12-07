<script setup>
// Templates: ready-made annual plans and the user's own. A template is applied to a year to create its activities,
// and a year's plan can be saved as a template for the next year.
import { computed, ref } from 'vue';
import { CopyPlus, Trash2 } from '@lucide/vue';
import { today as todayIso } from '../domain/dates.js';
import { builtInTemplates, templateFromActivities } from '../domain/defaults.js';
import { occurrences } from '../domain/recurrence.js';
import { LIMITS } from '../io/backup.js';
import { language, months, t } from '../i18n/index.js';
import { notify } from '../notify.js';
import { canEdit } from '../session.js';
import AppModal from '../components/AppModal.vue';

const props = defineProps({ store: { type: Object, required: true } });
const state = props.store.state;
const thisYear = Number(todayIso().slice(0, 4));

const builtIn = computed(() => builtInTemplates(language.value));
const own = computed(() => state.templates);
const categoryName = (id) => state.categories.find((c) => c.id === id)?.name ?? t('templates.restoredCategory');
const recurrenceName = (r) => t(`recurrence.${r}`);

function when(item) {
  if (item.recurrence === 'monthly') return t('templates.everyMonth', { day: item.day });
  return language.value === 'fi' ? `${item.day}.${item.month}.` : `${item.day} ${months()[item.month - 1]}`;
}

const applying = ref(null);
const applyYear = ref(thisYear);
const saving = ref(false);
const saveForm = ref({ name: '', description: '', year: thisYear });
const saveError = ref('');
const deleting = ref(null);

const years = computed(() => Array.from({ length: 6 }, (_, i) => thisYear - 1 + i));
const existingInYear = computed(() => state.activities.filter((a) => occurrences(a, `${applyYear.value}-01-01`, `${applyYear.value}-12-31`).length).length);

function startApply(template) {
  applying.value = template;
  applyYear.value = thisYear;
}

function apply() {
  const count = props.store.applyTemplate(applying.value, Number(applyYear.value), language.value);
  notify(t('notice.templateApplied', { count, year: applyYear.value }), 'success');
  applying.value = null;
}

/** Each activity with an occurrence in the year, dated at its first occurrence in that year. */
function activitiesOfYear(year) {
  const result = [];
  for (const a of state.activities) {
    const first = occurrences(a, `${year}-01-01`, `${year}-12-31`)[0];
    if (first) result.push({ ...a, date: first });
  }
  return result.sort((a, b) => a.date.localeCompare(b.date));
}

function startSave() {
  saveForm.value = { name: '', description: '', year: thisYear };
  saveError.value = '';
  saving.value = true;
}

function saveTemplate() {
  const name = saveForm.value.name.trim();
  const list = activitiesOfYear(Number(saveForm.value.year));
  if (!name) {
    saveError.value = t('templates.error.name');
    document.getElementById('template-name')?.focus();
    return;
  }
  if (list.length === 0) {
    saveError.value = t('templates.error.empty', { year: saveForm.value.year });
    return;
  }
  const template = templateFromActivities(name, saveForm.value.description.trim(), list.slice(0, LIMITS.templateItems));
  props.store.saveTemplate(template);
  notify(t('notice.templateSaved', { name, count: template.items.length }), 'success');
  saving.value = false;
}

function remove() {
  props.store.deleteTemplate(deleting.value.id);
  notify(t('notice.templateDeleted', { name: deleting.value.name }));
  deleting.value = null;
}
</script>

<template>
  <div class="page templates-page">
    <div class="page-head">
      <h1>{{ t('templates.title') }}</h1>
      <button v-if="canEdit()" type="button" class="button button-primary" @click="startSave"><CopyPlus :size="16" aria-hidden="true" />{{ t('templates.saveYear') }}</button>
    </div>
    <p class="lead">{{ t('templates.intro') }}</p>

    <h2>{{ t('templates.builtIn') }}</h2>
    <div class="card-grid">
      <article v-for="tpl in builtIn" :key="tpl.id" class="card template-card">
        <h3>{{ tpl.name }}</h3>
        <p class="muted">{{ tpl.description }}</p>
        <p class="small">{{ t('templates.items', { count: tpl.items.length }) }}</p>
        <details>
          <summary>{{ t('templates.show') }}</summary>
          <ul class="template-items">
            <li v-for="(item, i) in tpl.items" :key="i">
              <span class="template-when">{{ when(item) }}</span>
              <span>
                {{ item.title }}
                <span class="template-meta muted small">{{ categoryName(item.categoryId) }} · {{ recurrenceName(item.recurrence) }}<template v-if="item.deadline"> · {{ t('activity.deadline') }}</template></span>
              </span>
            </li>
          </ul>
        </details>
        <div v-if="canEdit()" class="card-actions">
          <button type="button" class="button button-primary" @click="startApply(tpl)">{{ t('templates.apply') }}</button>
        </div>
      </article>
    </div>

    <h2>{{ t('templates.own') }}</h2>
    <p v-if="own.length === 0" class="muted">{{ t('templates.noOwn') }}</p>
    <div v-else class="card-grid">
      <article v-for="tpl in own" :key="tpl.id" class="card template-card">
        <h3>{{ tpl.name }}</h3>
        <p v-if="tpl.description" class="muted">{{ tpl.description }}</p>
        <p class="small">{{ t('templates.items', { count: tpl.items.length }) }}</p>
        <details>
          <summary>{{ t('templates.show') }}</summary>
          <ul class="template-items">
            <li v-for="(item, i) in tpl.items" :key="i">
              <span class="template-when">{{ when(item) }}</span>
              <span>
                {{ item.title }}
                <span class="template-meta muted small">{{ categoryName(item.categoryId) }} · {{ recurrenceName(item.recurrence) }}</span>
              </span>
            </li>
          </ul>
        </details>
        <div v-if="canEdit()" class="card-actions">
          <button type="button" class="button button-primary" @click="startApply(tpl)">{{ t('templates.apply') }}</button>
          <button type="button" class="icon-button" :aria-label="t('templates.delete', { name: tpl.name })" @click="deleting = tpl"><Trash2 :size="16" aria-hidden="true" /></button>
        </div>
      </article>
    </div>

    <AppModal v-if="applying" :title="t('templates.applyTitle', { name: applying.name })" @close="applying = null">
      <form id="apply-form" class="form-grid" @submit.prevent="apply">
        <label class="field span-2">
          <span>{{ t('templates.year') }}</span>
          <select v-model.number="applyYear" data-autofocus>
            <option v-for="y in years" :key="y" :value="y">{{ y }}</option>
          </select>
        </label>
        <p class="span-2">{{ t('templates.applyText', { count: applying.items.length }) }}</p>
        <p v-if="existingInYear" class="notice span-2">{{ t('templates.applyWarning', { count: existingInYear, year: applyYear }) }}</p>
      </form>
      <template #footer>
        <button type="button" class="button" @click="applying = null">{{ t('common.cancel') }}</button>
        <button type="submit" form="apply-form" class="button button-primary">{{ t('templates.apply') }}</button>
      </template>
    </AppModal>

    <AppModal v-if="saving" :title="t('templates.saveYear')" @close="saving = false">
      <form id="save-template-form" class="form-grid" novalidate @submit.prevent="saveTemplate">
        <label class="field span-2">
          <span>{{ t('templates.name') }}</span>
          <input id="template-name" v-model="saveForm.name" :maxlength="LIMITS.name" data-autofocus />
        </label>
        <label class="field span-2">
          <span>{{ t('templates.description') }}</span>
          <textarea v-model="saveForm.description" rows="2" :maxlength="LIMITS.description"></textarea>
        </label>
        <label class="field">
          <span>{{ t('templates.fromYear') }}</span>
          <select v-model.number="saveForm.year">
            <option v-for="y in years" :key="y" :value="y">{{ y }}</option>
          </select>
        </label>
        <p class="field-help span-2 muted small">{{ t('templates.saveHelp', { count: activitiesOfYear(saveForm.year).length }) }}</p>
        <p v-if="saveError" class="field-error span-2" role="alert">{{ saveError }}</p>
      </form>
      <template #footer>
        <button type="button" class="button" @click="saving = false">{{ t('common.cancel') }}</button>
        <button type="submit" form="save-template-form" class="button button-primary">{{ t('common.save') }}</button>
      </template>
    </AppModal>

    <AppModal v-if="deleting" :title="t('templates.deleteTitle')" @close="deleting = null">
      <p>{{ t('templates.deleteText', { name: deleting.name }) }}</p>
      <template #footer>
        <button type="button" class="button" data-autofocus @click="deleting = null">{{ t('common.cancel') }}</button>
        <button type="button" class="button button-danger" @click="remove">{{ t('common.delete') }}</button>
      </template>
    </AppModal>
  </div>
</template>
