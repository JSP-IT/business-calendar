<script setup>
// Deadlines from other apps of JSP-IT Business Suite (the layer): read-only details, with a link that opens each one
// in its own app in a new tab.
import { computed } from 'vue';
import { ExternalLink } from '@lucide/vue';
import { formatDate, t } from '../i18n/index.js';
import { whenText } from '../suite-layer.js';
import AppModal from './AppModal.vue';

const props = defineProps({ items: { type: Array, required: true } });
const emit = defineEmits(['close']);

const single = computed(() => props.items.length === 1);
const title = computed(() => (single.value ? props.items[0].title : t('layer.dayTitle', { date: formatDate(props.items[0].date) })));
</script>

<template>
  <AppModal :title="title" @close="emit('close')">
    <ul class="layer-details">
      <li v-for="item in items" :key="item.key" class="layer-detail" :class="`tone-${item.tone}`">
        <p class="layer-app"><span class="monogram" aria-hidden="true">{{ item.monogram }}</span>{{ item.appName }}</p>
        <h3 v-if="!single" class="layer-detail-title">{{ item.title }}</h3>
        <p class="layer-when">{{ whenText(item, formatDate) }}</p>
        <p v-if="item.detail" class="layer-detail-text">{{ item.detail }}</p>
        <a v-if="item.url" class="button button-small" :href="item.url" target="_blank" rel="noopener noreferrer">
          <ExternalLink :size="15" aria-hidden="true" />{{ t('layer.open', { app: item.appName }) }}<span class="visually-hidden"> {{ t('layer.newTab') }}</span>
        </a>
      </li>
    </ul>
    <p class="muted small">{{ t('layer.readOnly') }}</p>
    <template #footer>
      <button type="button" class="button" @click="emit('close')">{{ t('common.close') }}</button>
    </template>
  </AppModal>
</template>
