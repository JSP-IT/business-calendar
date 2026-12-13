// How the application runs and who uses it.
//
// Local mode (the default): the plan is kept in this browser only, there is no sign-in and everything may be changed.
// Server mode: the plan is stored on the organisation's server and shared; people sign in with single sign-on and
// their role decides what they may do: viewers read, editors change the plan, admins also import backups.

import { reactive } from 'vue';

export const ROLES = ['viewer', 'editor', 'admin'];

export const session = reactive({
  /** 'local' or 'server' */
  mode: 'local',
  /** The signed-in person in server mode: { name, email, role }. */
  user: null,
  /** Name of the single sign-on service on the sign-in button, or null. */
  providerName: null,
  /** Address of the JSP-IT Business Suite dashboard, or null. */
  suiteUrl: null,
  /** Whether the server shows the other apps' deadlines as a layer (server mode with SUITE_AGENDA_URLS). */
  suiteLayer: false,
  /** Whether occurrences can be sent as tasks to other apps (server mode with SUITE_TASK_URLS). */
  suiteTasks: false,
  /** Whether the server may show the suite bar: the bell and the administrators' messages (SUITE_URL). */
  suiteBar: false,
  /** True when the server has said that the session has ended. */
  expired: false,
});

export const isServer = () => session.mode === 'server';

/** Whether the person may change the plan: always in local mode, editors and admins in server mode. */
export const canEdit = () => !isServer() || session.user?.role === 'editor' || session.user?.role === 'admin';

/** Whether the person may replace or clear all data: always in local mode, admins in server mode. */
export const isAdmin = () => !isServer() || session.user?.role === 'admin';

/** The single sign-on address that returns to the page shown now. */
export function signInUrl(location = window.location) {
  return `/auth/oidc/login?next=${encodeURIComponent(`${location.pathname}${location.search}${location.hash}` || '/')}`;
}

/** An http(s) address, or null: addresses from the server are only ever used as links. */
export function safeUrl(value) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}
