<script setup>
// "Send as a task": loads where the occurrence can go in the other apps (their targets), lets the person pick one and
// sends it there through the calendar's own server. Text from the other apps is shown as text only.
import { computed, onMounted, ref } from 'vue';
import { Send } from '@lucide/vue';
import { formatDate, language, t } from '../i18n/index.js';
import { signInUrl } from '../session.js';
import { loadTargets, sendTask } from '../suite-tasks.js';
import AppModal from './AppModal.vue';

const props = defineProps({
  activity: { type: Object, required: true },
  date: { type: String, required: true },
  /** The apps this occurrence has already been sent to. */
  sentApps: { type: Array, default: () => [] },
});
const emit = defineEmits(['close', 'sent']);

const targets = ref(null);
const loadFailed = ref(false);
const choice = ref('');
const busy = ref(false);
/** { key, app } of the last failed sending. */
const failure = ref(null);

const FAILURES = {
  forbidden: 'tasks.forbidden',
  not_found: 'tasks.notFound',
  unsupported: 'tasks.failed',
  unavailable: 'tasks.failed',
  unknown_app: 'tasks.failed',
  network: 'tasks.failed',
};

async function load() {
  targets.value = null;
  loadFailed.value = false;
  try {
    targets.value = await loadTargets(language.value);
  } catch {
    loadFailed.value = true;
  }
}
onMounted(load);

const sources = computed(() => targets.value?.sources ?? []);
// An app that answers with no targets (the person may not add tasks there) is left out, like one without a role.
const usable = computed(() => sources.value.filter((s) => s.state === 'ok' && s.app && s.targets.length > 0));
const unavailable = computed(() => sources.value.filter((s) => s.state === 'unavailable'));
const signIn = computed(() => targets.value?.signIn === true || failure.value?.key === 'sign_in');
const chosen = computed(() => {
  const [app, ...rest] = choice.value.split('/');
  return { app, target: rest.join('/') };
});
const appName = (app) => sources.value.find((s) => s.app === app)?.name ?? app;

async function send() {
  const { app, target } = chosen.value;
  if (!app || !target || busy.value) return;
  busy.value = true;
  failure.value = null;
  try {
    const res = await sendTask(props.activity.id, props.date, app, target, language.value);
    if (res.state === 'ok') {
      emit('sent', res);
      return;
    }
    failure.value = { key: res.state, app: appName(app) };
    // The target is gone there: the list is loaded again.
    if (res.state === 'not_found') {
      choice.value = '';
      await load();
    }
  } catch (err) {
    failure.value = { key: err?.status === 404 ? 'gone' : 'network', app: appName(app) };
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <AppModal :title="t('tasks.dialogTitle')" @close="emit('close')">
    <p class="task-subject">{{ activity.title }} · {{ formatDate(date) }}</p>
    <p class="muted small">{{ t('tasks.intro') }}</p>
    <div class="task-notes" aria-live="polite">
      <p v-if="signIn" class="notice">
        {{ t('tasks.signIn') }} <a :href="signInUrl()">{{ t('tasks.signInLink') }}</a>
      </p>
      <p v-if="failure && failure.key === 'gone'" class="notice notice-error">{{ t('tasks.gone') }}</p>
      <p v-else-if="failure && failure.key !== 'sign_in'" class="notice notice-error">{{ t(FAILURES[failure.key] ?? 'tasks.failed', { app: failure.app }) }}</p>
      <p v-if="loadFailed" class="notice notice-error">{{ t('tasks.loadFailed') }}</p>
      <p v-for="s in unavailable" :key="`u-${s.name}`" class="layer-note">{{ t('tasks.unavailable', { app: s.name }) }}</p>
    </div>
    <p v-if="!targets && !loadFailed" class="muted" role="status">{{ t('tasks.loading') }}</p>
    <p v-if="targets && !targets.signIn && usable.length === 0 && unavailable.length === 0" class="task-none">{{ t('tasks.none') }}</p>
    <fieldset v-for="s in usable" :key="s.app" class="task-targets">
      <legend>{{ s.name }}</legend>
      <p v-if="sentApps.includes(s.app)" class="muted small">{{ t('tasks.alreadySent') }}</p>
      <label v-for="target in s.targets" :key="`${s.app}/${target.id}`" class="task-target">
        <input v-model="choice" type="radio" name="task-target" :value="`${s.app}/${target.id}`" />
        <span>
          <span class="task-target-title">{{ target.title }}</span>
          <span v-if="target.detail" class="task-target-detail">{{ target.detail }}</span>
        </span>
      </label>
    </fieldset>
    <template #footer>
      <button type="button" class="button" @click="emit('close')">{{ t('common.cancel') }}</button>
      <button type="button" class="button button-primary" :disabled="!choice || busy" @click="send">
        <Send :size="16" aria-hidden="true" />{{ busy ? t('tasks.sending') : t('tasks.confirm') }}
      </button>
    </template>
  </AppModal>
</template>
