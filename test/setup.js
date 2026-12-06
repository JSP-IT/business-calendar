import 'fake-indexeddb/auto';
import { afterEach, vi } from 'vitest';

// jsdom does not scroll.
window.scrollTo = () => {};

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});
