import { createApp } from 'vue';
import App from './App.vue';
import SignInPage from './pages/SignInPage.vue';
import { LANGUAGES } from './domain/defaults.js';
import { browserLanguage, language, t } from './i18n/index.js';
import { session, safeUrl, signInUrl } from './session.js';
import { detectMode, request } from './storage/api.js';
import { RemoteDatabase } from './storage/remote.js';
import { Store } from './storage/store.js';
import './styles.css';

/** A screen: a component with its props, or a message. */
const screen = (component, props) => ({ component, props });
const message = (key) => ({ message: t(key) });

/** Local mode: the plan is stored in this browser (IndexedDB), as it always has been. */
async function startLocal() {
  language.value = browserLanguage();
  try {
    return screen(App, { store: await Store.open(language.value) });
  } catch {
    // IndexedDB can be unavailable, for example in some private browsing modes.
    return message('app.storageUnavailable');
  }
}

/** Server mode: sign in with single sign-on, then work on the organisation's shared plan. */
async function startServer(config) {
  session.mode = 'server';
  session.providerName = config.providerName;
  session.suiteUrl = config.suiteUrl;
  session.suiteLayer = config.suiteLayer;
  session.suiteTasks = config.suiteTasks;
  // The personal settings (language, theme) are kept in this browser.
  const personal = new RemoteDatabase({ language: browserLanguage() });
  language.value = personal.settings().language;
  document.documentElement.lang = language.value;
  document.title = t('app.name');

  let status;
  try {
    status = await request('GET', '/api/auth/status');
  } catch {
    return message('app.serverUnavailable');
  }
  if (!status.user) {
    // Straight to single sign-on, except right after signing out and within a minute of the last time (the server
    // decides both), so that a browser that loses its session cookie cannot loop.
    if (status.ssoAuto) {
      window.location.assign(signInUrl());
      return message('signIn.redirecting');
    }
    return screen(SignInPage, { signedOut: Boolean(status.signedOut) });
  }
  session.user = status.user;
  if (LANGUAGES.includes(status.language) && status.language !== language.value) {
    // The person came from the suite, which names its language: saved like a choice in the settings, before anything
    // is drawn.
    language.value = status.language;
    await personal.putMeta('settings', { ...personal.settings(), language: status.language }).catch(() => undefined);
  }
  session.suiteUrl = safeUrl(status.suiteUrl) ?? config.suiteUrl;
  session.providerName = status.sso?.providerName ?? config.providerName;
  if (typeof status.suiteLayer === 'boolean') session.suiteLayer = status.suiteLayer;
  if (typeof status.suiteTasks === 'boolean') session.suiteTasks = status.suiteTasks;
  session.suiteBar = status.suiteBar === true;
  try {
    return screen(App, { store: await Store.open(language.value, new RemoteDatabase({ role: status.user.role, language: language.value })) });
  } catch (err) {
    // The session ended in between: starting again signs in.
    if (err?.status === 401) window.location.reload();
    return message('app.serverUnavailable');
  }
}

async function start() {
  const root = document.getElementById('app');
  const config = await detectMode();
  let result;
  if (config.mode === 'server') {
    result = await startServer(config);
  } else if (config.mode === 'unavailable') {
    language.value = browserLanguage();
    result = message('app.serverUnavailable');
  } else {
    result = await startLocal();
  }
  if (result.component) {
    createApp(result.component, result.props).mount(root);
  } else {
    const text = document.createElement('p');
    text.className = 'start-error';
    text.textContent = result.message;
    root.replaceChildren(text);
  }
}

void start();

// The service worker keeps a copy of the application's files, so that the page opens without a network connection. Only in
// the built application: the development server always serves fresh files.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => undefined);
  });
}
