// Short status messages ("Saved", "Imported 42 activities") shown in a polite live region.
import { reactive } from 'vue';

export const notices = reactive([]);
let next = 1;

export function notify(text, kind = 'info', timeout = 5000) {
  const id = next++;
  notices.push({ id, text, kind });
  if (timeout) setTimeout(() => dismiss(id), timeout);
  return id;
}

export function dismiss(id) {
  const i = notices.findIndex((n) => n.id === id);
  if (i >= 0) notices.splice(i, 1);
}
