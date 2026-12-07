<script setup>
// Server mode: the page shown instead of going to single sign-on by itself, right after signing out or when the last
// automatic attempt was less than a minute ago. There is no password: the button goes to single sign-on.
import { computed } from 'vue';
import { LogIn } from '@lucide/vue';
import logo from '../assets/logo.svg';
import { t } from '../i18n/index.js';
import { session, signInUrl } from '../session.js';

defineProps({ signedOut: Boolean });

const href = computed(() => signInUrl());
const label = computed(() => (session.providerName ? t('signIn.with', { name: session.providerName }) : t('signIn.sso')));
</script>

<template>
  <main id="main" class="sign-in-page">
    <div class="card sign-in-card">
      <p class="brand">
        <img :src="logo" alt="" width="28" height="28" />
        <span>{{ t('app.name') }}</span>
      </p>
      <h1>{{ t('signIn.title') }}</h1>
      <p v-if="signedOut" class="sign-in-notice" role="status">{{ t('signIn.signedOut') }}</p>
      <p class="muted">{{ t('signIn.intro') }}</p>
      <a class="button button-primary" :href="href"><LogIn :size="16" aria-hidden="true" />{{ label }}</a>
      <p v-if="session.suiteUrl" class="small">
        <a :href="session.suiteUrl">{{ t('suite.back') }}</a>
      </p>
    </div>
  </main>
</template>
