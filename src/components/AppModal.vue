<script setup>
// A modal dialog: focus moves into it, Tab stays inside, Escape closes it and focus returns where it was.
import { onBeforeUnmount, onMounted, ref, useId } from 'vue';
import { X } from '@lucide/vue';
import { t } from '../i18n/index.js';

defineProps({ title: { type: String, required: true }, wide: Boolean });
const emit = defineEmits(['close']);
const dialog = ref(null);
const titleId = useId();
let previous = null;

function onKey(e) {
  if (e.key === 'Escape') {
    e.stopPropagation();
    emit('close');
    return;
  }
  if (e.key !== 'Tab') return;
  const items = [...dialog.value.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')];
  if (items.length === 0) return;
  const first = items[0];
  const last = items[items.length - 1];
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
}

onMounted(() => {
  previous = document.activeElement;
  const first = dialog.value.querySelector('[data-autofocus], input, select, textarea, button:not(.modal-close)');
  (first ?? dialog.value).focus();
});
onBeforeUnmount(() => previous?.focus?.());
</script>

<template>
  <div class="modal-backdrop" @mousedown.self="emit('close')">
    <div ref="dialog" class="modal" :class="{ 'modal-wide': wide }" role="dialog" aria-modal="true" :aria-labelledby="titleId" tabindex="-1" @keydown="onKey">
      <div class="modal-head">
        <h2 :id="titleId">{{ title }}</h2>
        <button type="button" class="icon-button modal-close" :aria-label="t('common.close')" @click="emit('close')"><X :size="18" aria-hidden="true" /></button>
      </div>
      <div class="modal-body"><slot /></div>
      <div v-if="$slots.footer" class="modal-foot"><slot name="footer" /></div>
    </div>
  </div>
</template>
