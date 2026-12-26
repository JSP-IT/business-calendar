<script setup>
// Settings: language and theme, categories, people, and the data on this device (backup, samples, clearing). In
// server mode the language and theme are personal, the categories and people are shared and can be changed by
// editors, and only admins can import a backup or clear the shared plan.
import { computed, ref } from 'vue';
import { Download, Plus, Trash2, Upload } from '@lucide/vue';
import { initialData, LANGUAGES, THEMES } from '../domain/defaults.js';
import { BackupError, backupFileName, createBackup, LIMITS, parseBackup, readEmail } from '../io/backup.js';
import { download, readText } from '../files.js';
import { language, t } from '../i18n/index.js';
import { notify } from '../notify.js';
import { canEdit, isAdmin, isServer } from '../session.js';
import AppModal from '../components/AppModal.vue';

const props = defineProps({ store: { type: Object, required: true } });
const state = props.store.state;

const PALETTE = ['#2563eb', '#16a34a', '#db2777', '#ea580c', '#7c3aed', '#0891b2', '#ca8a04', '#dc2626', '#4b5563'];
const newCategory = ref({ name: '', color: PALETTE[0] });
const newPerson = ref('');
const deletingCategory = ref(null);
const moveTo = ref('');
const deletingPerson = ref(null);
const importing = ref(null);
const importError = ref('');
const clearing = ref(false);
const fileInput = ref(null);

const countIn = (id) => state.activities.filter((a) => a.categoryId === id).length;
const countFor = (id) => state.activities.filter((a) => a.personId === id).length;
const otherCategories = computed(() => state.categories.filter((c) => c.id !== deletingCategory.value?.id));

function setDays(value) {
  const days = Math.round(Number(value));
  if (Number.isFinite(days) && days >= 1 && days <= 365) props.store.updateSettings({ upcomingDays: days });
}

/** Renames on change; an empty name is refused and the old one is shown again. */
function rename(event, item, update) {
  const name = event.target.value.trim();
  if (name && name.length <= LIMITS.name) {
    update(item.id, name);
  } else {
    event.target.value = item.name;
    notify(t('settings.nameRequired'), 'error');
  }
}

/** Saves a person's email address on change; an empty one removes it, an invalid one is refused like an empty name. */
function changeEmail(event, person) {
  const email = readEmail(event.target.value);
  if (email === null) {
    event.target.value = person.email ?? '';
    notify(t('settings.emailInvalid'), 'error');
    return;
  }
  event.target.value = email;
  props.store.updatePerson(person.id, { email });
}

function addCategory() {
  const name = newCategory.value.name.trim();
  if (!name) return;
  if (state.categories.length >= LIMITS.categories) {
    notify(t('settings.tooMany'), 'error');
    return;
  }
  props.store.addCategory(name, newCategory.value.color);
  newCategory.value = { name: '', color: PALETTE[state.categories.length % PALETTE.length] };
}

function startDeleteCategory(c) {
  deletingCategory.value = c;
  moveTo.value = state.categories.find((x) => x.id !== c.id)?.id ?? '';
}

function deleteCategory() {
  props.store.deleteCategory(deletingCategory.value.id, moveTo.value);
  notify(t('notice.categoryDeleted', { name: deletingCategory.value.name }));
  deletingCategory.value = null;
}

function addPerson() {
  const name = newPerson.value.trim();
  if (!name) return;
  if (state.persons.length >= LIMITS.persons) {
    notify(t('settings.tooMany'), 'error');
    return;
  }
  props.store.addPerson(name);
  newPerson.value = '';
}

function deletePerson() {
  props.store.deletePerson(deletingPerson.value.id);
  notify(t('notice.personDeleted', { name: deletingPerson.value.name }));
  deletingPerson.value = null;
}

// Data

async function exportBackup() {
  await props.store.flush();
  let backup;
  try {
    // Server mode: the plan as the server has it, with this person's settings.
    backup = isServer() ? await props.store.db.backup() : createBackup(props.store.data);
  } catch {
    notify(t('notice.exportFailed'), 'error');
    return;
  }
  download(JSON.stringify(backup, null, 2), backupFileName(), 'application/json');
  notify(t('notice.backupReady'), 'success');
}

async function chooseFile(e) {
  const file = e.target.files?.[0];
  e.target.value = '';
  importError.value = '';
  if (!file) return;
  try {
    if (file.size > LIMITS.backupBytes) throw new BackupError('tooLarge');
    importing.value = parseBackup(await readText(file));
  } catch (err) {
    importError.value = t(`backup.error.${err instanceof BackupError ? err.code : 'notJson'}`, { path: err.path ?? '' });
  }
}

async function confirmImport() {
  const data = importing.value;
  try {
    await props.store.replaceAll(data);
    notify(t('notice.imported', { count: data.activities.length }), 'success');
  } catch {
    notify(t(isServer() ? 'notice.saveFailedServer' : 'notice.saveFailed'), 'error');
  }
  importing.value = null;
}

function loadSamples() {
  const count = props.store.loadSamples(language.value);
  notify(t('notice.samplesLoaded', { count }), 'success');
  window.location.hash = '#/';
}

async function clearAll() {
  try {
    await props.store.replaceAll(initialData(language.value));
    notify(t('notice.cleared'));
  } catch {
    notify(t(isServer() ? 'notice.saveFailedServer' : 'notice.saveFailed'), 'error');
  }
  clearing.value = false;
}
</script>

<template>
  <div class="page settings-page">
    <h1>{{ t('settings.title') }}</h1>

    <section class="card settings-section" aria-labelledby="settings-general">
      <h2 id="settings-general">{{ t('settings.general') }}</h2>
      <div class="form-grid">
        <label class="field">
          <span>{{ t('settings.language') }}</span>
          <select :value="state.settings.language" @change="store.updateSettings({ language: $event.target.value })">
            <option v-for="l in LANGUAGES" :key="l" :value="l">{{ t(`language.${l}`) }}</option>
          </select>
        </label>
        <label class="field">
          <span>{{ t('settings.theme') }}</span>
          <select :value="state.settings.theme" @change="store.updateSettings({ theme: $event.target.value })">
            <option v-for="th in THEMES" :key="th" :value="th">{{ t(`theme.${th}`) }}</option>
          </select>
        </label>
        <label class="field">
          <span>{{ t('settings.upcomingDays') }}</span>
          <input type="number" min="1" max="365" :value="state.settings.upcomingDays" @change="setDays($event.target.value)" />
        </label>
      </div>
      <p v-if="isServer()" class="muted small">{{ t('settings.personal') }}</p>
    </section>

    <section class="card settings-section" aria-labelledby="settings-categories">
      <h2 id="settings-categories">{{ t('settings.categories') }}</h2>
      <ul class="edit-list">
        <li v-for="c in state.categories" :key="c.id">
          <input
            type="color"
            :value="c.color"
            :disabled="!canEdit()"
            :aria-label="t('settings.colorOf', { name: c.name })"
            @change="store.updateCategory(c.id, { color: $event.target.value })"
          />
          <input
            class="grow"
            :value="c.name"
            :readonly="!canEdit()"
            :maxlength="LIMITS.name"
            :aria-label="t('settings.nameOf', { name: c.name })"
            @change="rename($event, c, (id, name) => store.updateCategory(id, { name }))"
          />
          <span class="muted small">{{ t('settings.activities', { count: countIn(c.id) }) }}</span>
          <button v-if="canEdit()" type="button" class="icon-button" :disabled="state.categories.length < 2" :aria-label="t('settings.deleteCategory', { name: c.name })" @click="startDeleteCategory(c)">
            <Trash2 :size="16" aria-hidden="true" />
          </button>
        </li>
      </ul>
      <form v-if="canEdit()" class="add-row" @submit.prevent="addCategory">
        <input v-model="newCategory.color" type="color" :aria-label="t('settings.newCategoryColor')" />
        <input v-model="newCategory.name" class="grow" :maxlength="LIMITS.name" :placeholder="t('settings.newCategory')" :aria-label="t('settings.newCategory')" />
        <button type="submit" class="button"><Plus :size="16" aria-hidden="true" />{{ t('common.add') }}</button>
      </form>
    </section>

    <section class="card settings-section" aria-labelledby="settings-people">
      <h2 id="settings-people">{{ t('settings.people') }}</h2>
      <p class="muted small">{{ t('settings.peopleHelp') }}</p>
      <p id="settings-email-help" class="muted small">{{ t('settings.emailHelp') }}</p>
      <ul v-if="state.persons.length" class="edit-list">
        <li v-for="p in state.persons" :key="p.id" class="person-row">
          <input
            class="grow"
            :value="p.name"
            :readonly="!canEdit()"
            :maxlength="LIMITS.name"
            :aria-label="t('settings.nameOf', { name: p.name })"
            @change="rename($event, p, (id, name) => store.updatePerson(id, { name }))"
          />
          <input
            v-if="canEdit() || p.email"
            class="grow"
            type="email"
            autocomplete="off"
            :value="p.email ?? ''"
            :readonly="!canEdit()"
            :maxlength="LIMITS.email"
            :placeholder="t('settings.email')"
            :aria-label="t('settings.emailOf', { name: p.name })"
            aria-describedby="settings-email-help"
            @change="changeEmail($event, p)"
          />
          <span class="muted small">{{ t('settings.activities', { count: countFor(p.id) }) }}</span>
          <button v-if="canEdit()" type="button" class="icon-button" :aria-label="t('settings.deletePerson', { name: p.name })" @click="deletingPerson = p"><Trash2 :size="16" aria-hidden="true" /></button>
        </li>
      </ul>
      <form v-if="canEdit()" class="add-row" @submit.prevent="addPerson">
        <input v-model="newPerson" class="grow" :maxlength="LIMITS.name" :placeholder="t('settings.newPerson')" :aria-label="t('settings.newPerson')" />
        <button type="submit" class="button"><Plus :size="16" aria-hidden="true" />{{ t('common.add') }}</button>
      </form>
    </section>

    <section class="card settings-section" aria-labelledby="settings-data">
      <h2 id="settings-data">{{ isServer() ? t('settings.dataServer') : t('settings.data') }}</h2>
      <p class="muted">{{ isServer() ? t('settings.privacyServer') : t('settings.privacy') }}</p>
      <div class="button-row">
        <button type="button" class="button" @click="exportBackup"><Download :size="16" aria-hidden="true" />{{ t('settings.exportBackup') }}</button>
        <template v-if="isAdmin()">
          <button type="button" class="button" @click="fileInput.click()"><Upload :size="16" aria-hidden="true" />{{ isServer() ? t('settings.importBackupServer') : t('settings.importBackup') }}</button>
          <input ref="fileInput" type="file" accept=".json,application/json" class="visually-hidden" tabindex="-1" aria-hidden="true" @change="chooseFile" />
        </template>
        <button v-if="canEdit()" type="button" class="button" @click="loadSamples">{{ t('settings.loadSamples') }}</button>
        <button v-if="isAdmin()" type="button" class="button button-danger" @click="clearing = true">{{ isServer() ? t('settings.clearServer') : t('settings.clear') }}</button>
      </div>
      <p v-if="importError" class="field-error" role="alert">{{ importError }}</p>
    </section>

    <AppModal v-if="deletingCategory" :title="t('settings.deleteCategoryTitle')" @close="deletingCategory = null">
      <p>{{ t('settings.deleteCategoryText', { name: deletingCategory.name, count: countIn(deletingCategory.id) }) }}</p>
      <label class="field">
        <span>{{ t('settings.moveTo') }}</span>
        <select v-model="moveTo" data-autofocus>
          <option v-for="c in otherCategories" :key="c.id" :value="c.id">{{ c.name }}</option>
        </select>
      </label>
      <template #footer>
        <button type="button" class="button" @click="deletingCategory = null">{{ t('common.cancel') }}</button>
        <button type="button" class="button button-danger" @click="deleteCategory">{{ t('common.delete') }}</button>
      </template>
    </AppModal>

    <AppModal v-if="deletingPerson" :title="t('settings.deletePersonTitle')" @close="deletingPerson = null">
      <p>{{ t('settings.deletePersonText', { name: deletingPerson.name, count: countFor(deletingPerson.id) }) }}</p>
      <template #footer>
        <button type="button" class="button" data-autofocus @click="deletingPerson = null">{{ t('common.cancel') }}</button>
        <button type="button" class="button button-danger" @click="deletePerson">{{ t('common.delete') }}</button>
      </template>
    </AppModal>

    <AppModal v-if="importing" :title="t('settings.importTitle')" @close="importing = null">
      <p>{{ t('settings.importText', { activities: importing.activities.length, categories: importing.categories.length, persons: importing.persons.length, templates: importing.templates.length }) }}</p>
      <p class="notice">{{ isServer() ? t('settings.importWarningServer') : t('settings.importWarning') }}</p>
      <template #footer>
        <button type="button" class="button" data-autofocus @click="importing = null">{{ t('common.cancel') }}</button>
        <button type="button" class="button button-danger" @click="confirmImport">{{ t('settings.replace') }}</button>
      </template>
    </AppModal>

    <AppModal v-if="clearing" :title="isServer() ? t('settings.clearTitleServer') : t('settings.clearTitle')" @close="clearing = false">
      <p>{{ isServer() ? t('settings.clearTextServer') : t('settings.clearText') }}</p>
      <template #footer>
        <button type="button" class="button" data-autofocus @click="clearing = false">{{ t('common.cancel') }}</button>
        <button type="button" class="button button-danger" @click="clearAll">{{ isServer() ? t('settings.clearServer') : t('settings.clear') }}</button>
      </template>
    </AppModal>
  </div>
</template>
