<script setup>
// The application shell: header with navigation and save status, the current page and status messages. In server
// mode the header also shows the signed-in person and sign-out and starts with a link back to the suite.
import { computed, onBeforeUnmount, onMounted, ref, watch, watchEffect } from 'vue';
import { ArrowLeft, Bell, CalendarDays, LayoutTemplate, LogOut, Settings } from '@lucide/vue';
import logo from './assets/logo.svg';
import { language, t } from './i18n/index.js';
import { dismiss, notices, notify } from './notify.js';
import { canEdit, isServer, session, signInUrl } from './session.js';
import { request, SESSION_ENDED_EVENT } from './storage/api.js';
import { badgeText, createSuiteBar } from './suite-bar.js';
import CalendarPage from './pages/CalendarPage.vue';
import SettingsPage from './pages/SettingsPage.vue';
import TemplatesPage from './pages/TemplatesPage.vue';

const props = defineProps({ store: { type: Object, required: true } });
const state = props.store.state;

const ROUTES = { '#/': CalendarPage, '#/templates': TemplatesPage, '#/settings': SettingsPage };
const route = ref(normalize(window.location.hash));
const page = computed(() => ROUTES[route.value]);
const signingOut = ref(false);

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

async function onVisibility() {
  if (document.visibilityState === 'hidden') {
    flush();
    return;
  }
  if (!isServer()) return;
  // Server mode: back on the page (perhaps after signing in again in another tab), save what is waiting or show
  // what others have changed meanwhile.
  if (session.expired) {
    const status = await request('GET', '/api/auth/status').catch(() => null);
    if (status?.user) {
      session.user = status.user;
      session.expired = false;
    }
  }
  await props.store.resume();
}

function onSessionEnded() {
  session.expired = true;
}

// Server mode: tell why a save did not go through. A refused change is replaced by what the server has.
props.store.watchProblems((problem) => {
  if (problem === 'session') session.expired = true;
  else notify(t(`remote.${problem}`), problem === 'conflict' ? 'info' : 'error', problem === 'network' ? 8000 : 5000);
});

async function signOut() {
  signingOut.value = true;
  await props.store.flush();
  const res = await request('POST', '/api/auth/logout').catch(() => undefined);
  // The single sign-on session ends at the provider too, which then returns to the start page.
  window.location.assign(res?.logoutUrl ?? './');
}

// The suite bar (server mode with SUITE_URL): asked after the page has appeared, never holding it up.
// Its answer tells the language chosen in the suite, which is taken into use like a choice in the settings.
const suiteBar = createSuiteBar({ onLanguage: (lang) => props.store.updateSettings({ language: lang }) });
const suiteMessages = computed(() => suiteBar.messages());
const bellLabel = computed(() => {
  const bar = suiteBar.state.bar;
  return bar && bar.unread > 0 ? `${t('suiteBar.notifications')}, ${bar.unreadText}` : t('suiteBar.notifications');
});

/** Removes the banner and moves the focus to the page's main content. */
function dismissMessage(id) {
  suiteBar.dismiss(id);
  document.getElementById('main')?.focus({ preventScroll: true });
}

onMounted(() => {
  window.addEventListener('hashchange', onHash);
  window.addEventListener('pagehide', flush);
  window.addEventListener(SESSION_ENDED_EVENT, onSessionEnded);
  document.addEventListener('visibilitychange', onVisibility);
  suiteBar.start(language.value);
});
onBeforeUnmount(() => {
  window.removeEventListener('hashchange', onHash);
  window.removeEventListener('pagehide', flush);
  window.removeEventListener(SESSION_ENDED_EVENT, onSessionEnded);
  document.removeEventListener('visibilitychange', onVisibility);
  suiteBar.stop();
});

// The count's words and the banners' texts come in the page's language, and the suite is told what the person chose.
watch(language, (lang) => void suiteBar.changeLanguage(lang));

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
// First in the header at every width, always with the same text; on a row of its own where there is little room.
const suiteLink = computed(() => (isServer() && session.suiteUrl ? `${session.suiteUrl}${session.suiteUrl.endsWith('/') ? '' : '/'}` : ''));
const saveText = computed(() => (state.status === 'saved' && isServer() ? t('save.savedServer') : t(`save.${state.status}`)));
</script>

<template>
  <a class="skip-link" href="#main" @click.prevent="onHash">{{ t('nav.skip') }}</a>
  <header class="app-header" :class="{ 'app-header-server': isServer() }">
    <a v-if="suiteLink" class="suite-link" :href="suiteLink">
      <ArrowLeft :size="16" aria-hidden="true" />
      <span>{{ t('suite.link') }}</span>
    </a>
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
    <span class="save-status" :class="state.status" role="status">{{ saveText }}</span>
    <div v-if="isServer()" class="account">
      <a v-if="session.suiteUrl && suiteBar.state.bar" class="suite-bell" :href="suiteBar.state.bar.panelUrl" :title="t('suiteBar.notifications')" :aria-label="bellLabel">
        <Bell :size="18" aria-hidden="true" />
        <span v-if="suiteBar.state.bar.unread > 0" class="suite-bell-badge" aria-hidden="true">{{ badgeText(suiteBar.state.bar.unread) }}</span>
      </a>
      <span class="account-name">
        <span>{{ session.user?.name }}</span>
        <span class="muted small">{{ t(`role.${session.user?.role}`) }}</span>
      </span>
      <button type="button" class="button button-small" :disabled="signingOut" @click="signOut"><LogOut :size="16" aria-hidden="true" /><span class="sign-out-text">{{ t('signIn.signOut') }}</span></button>
    </div>
  </header>
  <div v-if="suiteMessages.length" class="suite-banners">
    <div v-for="m in suiteMessages" :key="m.id" class="banner suite-banner" :class="{ 'banner-info': m.severity !== 'warning' }">
      <p class="suite-banner-text">
        <strong>{{ m.severity === 'warning' ? t('suiteBar.warning') : t('suiteBar.info') }}:</strong> {{ m.text }}
        <a v-if="m.link" :href="m.link" target="_blank" rel="noopener noreferrer">{{ t('suiteBar.readMore') }}<span class="visually-hidden"> {{ t('layer.newTab') }}</span></a>
      </p>
      <button type="button" class="button button-small" @click="dismissMessage(m.id)">{{ t('suiteBar.dismiss') }}</button>
    </div>
  </div>
  <p v-if="session.expired" class="banner banner-error" role="alert">
    {{ t('remote.sessionEnded') }}
    <a :href="signInUrl()" target="_blank" rel="noopener">{{ t('remote.signInAgain') }}</a>
  </p>
  <p v-if="isServer() && !canEdit()" class="banner">{{ t('role.viewOnly') }}</p>
  <main id="main" tabindex="-1">
    <component :is="page" :store="store" />
  </main>
  <footer class="app-footer">
    <span>{{ isServer() ? t('app.footerServer') : t('app.footer') }}</span>
  </footer>
  <div class="visually-hidden" aria-live="polite">{{ suiteBar.state.announcement }}</div>
  <div class="notices" aria-live="polite">
    <p v-for="n in notices" :key="n.id" class="toast" :class="`toast-${n.kind}`" :role="n.kind === 'error' ? 'alert' : undefined">
      <span>{{ n.text }}</span>
      <button type="button" class="icon-button" :aria-label="t('common.close')" @click="dismiss(n.id)">×</button>
    </p>
  </div>
</template>
