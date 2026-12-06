import { createApp } from 'vue';
import App from './App.vue';
import { browserLanguage, language, t } from './i18n/index.js';
import { Store } from './storage/store.js';
import './styles.css';

async function start() {
  const root = document.getElementById('app');
  language.value = browserLanguage();
  let store;
  try {
    store = await Store.open(language.value);
  } catch {
    // IndexedDB can be unavailable, for example in some private browsing modes.
    const message = document.createElement('p');
    message.className = 'start-error';
    message.textContent = t('app.storageUnavailable');
    root.replaceChildren(message);
    return;
  }
  createApp(App, { store }).mount(root);
}

void start();
