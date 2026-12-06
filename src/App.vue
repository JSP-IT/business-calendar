<script setup>
// The application shell: header with navigation and save status, the current page and status messages.
import { computed, onBeforeUnmount, onMounted, ref, watchEffect } from 'vue';
import { CalendarDays, LayoutTemplate, Settings } from '@lucide/vue';
import logo from './assets/logo.svg';
import { language, t } from './i18n/index.js';
import { dismiss, notices } from './notify.js';
import CalendarPage from './pages/CalendarPage.vue';
import SettingsPage from './pages/SettingsPage.vue';
import TemplatesPage from './pages/TemplatesPage.vue';

const props = defineProps({ store: { type: Object, required: true } });
const state = props.store.state;

const ROUTES = { '#/': CalendarPage, '#/templates': TemplatesPage, '#/settings': SettingsPage };
const route = ref(normalize(window.location.hash));
const page = computed(() => ROUTES[route.value]);

function normalize(hash) {
  return hash in ROUTES ? hash : '#/';
}

function onHash() {
  route.value = normalize(window.location.hash);
  // A new page starts from the top, with keyboard focus at the start of its content.
  window.scrollTo(0, 0);
  document.getElementById('main')?.focus({ preventScroll: true });
}

function flush() {
  void props.store.flush();
}

function onVisibility() {
  if (document.visibilityState === 'hidden') flush();
}

onMounted(() => {
  window.addEventListener('hashchange', onHash);
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', onVisibility);
});
onBeforeUnmount(() => {
  window.removeEventListener('hashchange', onHash);
  window.removeEventListener('pagehide', flush);
  document.removeEventListener('visibilitychange', onVisibility);
});

watchEffect(() => {
  language.value = state.settings.language;
  document.documentElement.lang = state.settings.language;
  document.title = t('app.name');
  if (state.settings.theme === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = state.settings.theme;
});

const links = computed(() => [
  { href: '#/', label: t('nav.calendar'), icon: CalendarDays },
  { href: '#/templates', label: t('nav.templates'), icon: LayoutTemplate },
  { href: '#/settings', label: t('nav.settings'), icon: Settings },
]);
</script>

<template>
  <a class="skip-link" href="#main" @click.prevent="onHash">{{ t('nav.skip') }}</a>
  <header class="app-header">
    <a class="brand" href="#/">
      <img :src="logo" alt="" width="28" height="28" />
      <span>{{ t('app.name') }}</span>
    </a>
    <nav :aria-label="t('nav.label')">
      <ul class="nav-list">
        <li v-for="l in links" :key="l.href">
          <a :href="l.href" class="nav-link" :aria-current="route === l.href ? 'page' : undefined">
            <component :is="l.icon" :size="18" aria-hidden="true" /><span>{{ l.label }}</span>
          </a>
        </li>
      </ul>
    </nav>
    <span class="save-status" :class="state.status" role="status">{{ t(`save.${state.status}`) }}</span>
  </header>
  <main id="main" tabindex="-1">
    <component :is="page" :store="store" />
  </main>
  <footer class="app-footer">
    <span>{{ t('app.footer') }}</span>
  </footer>
  <div class="notices" aria-live="polite">
    <p v-for="n in notices" :key="n.id" class="toast" :class="`toast-${n.kind}`" :role="n.kind === 'error' ? 'alert' : undefined">
      <span>{{ n.text }}</span>
      <button type="button" class="icon-button" :aria-label="t('common.close')" @click="dismiss(n.id)">×</button>
    </p>
  </div>
</template>
