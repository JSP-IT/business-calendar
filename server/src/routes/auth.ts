// The web client's session in server mode. There is no password sign-in: people come through single sign-on only,
// and the client goes there by itself (ssoAuto) except right after signing out and within the loop guard.
import type { FastifyInstance } from 'fastify';
import { flagCookie, parseCookies, sessionCookie, type ServerContext } from '../http.ts';
import { deleteSession, SESSION_COOKIE, sessionIdToken, sessionKey } from '../auth/sessions.ts';
import { readLang } from '../auth/sso-messages.ts';

const COOKIE_PREFIX = SESSION_COOKIE.split('_')[0];
/** Set when the web client is sent to single sign-on by itself. While it lasts, the client waits for a click (loop guard). */
export const SSO_AUTO_COOKIE = `${COOKIE_PREFIX}_sso_auto`;
/** Set at sign-out. The client then says "You have signed out." and does not go to single sign-on by itself. */
export const SIGNED_OUT_COOKIE = `${COOKIE_PREFIX}_signed_out`;
/** Set at a sign-in that named a language: carries it to the page once. */
export const LANGUAGE_COOKIE = `${COOKIE_PREFIX}_lang`;

export async function registerAuthRoutes(app: FastifyInstance, ctx: ServerContext): Promise<void> {
  const { config } = ctx;

  app.get('/api/auth/status', async (req, reply) => {
    const cookies = parseCookies(req.headers.cookie);
    const signedOut = !req.user && cookies[SIGNED_OUT_COOKIE] === '1';
    // The client goes to single sign-on by itself, except right after sign-out, and at most once a minute, so that a
    // browser that does not keep the session cookie cannot loop.
    const ssoAuto = !req.user && !signedOut && !cookies[SSO_AUTO_COOKIE];
    if (ssoAuto) reply.header('Set-Cookie', flagCookie(SSO_AUTO_COOKIE, '1', config, 60));
    else if (req.user && cookies[SIGNED_OUT_COOKIE]) reply.header('Set-Cookie', flagCookie(SIGNED_OUT_COOKIE, '', config, 0));
    // The language chosen in the suite, told once: from then on the page keeps it like the person's own choice.
    const language = req.user ? readLang(cookies[LANGUAGE_COOKIE]) : null;
    if (language) reply.header('Set-Cookie', flagCookie(LANGUAGE_COOKIE, '', config, 0));
    return {
      user: req.user,
      ...(language ? { language } : {}),
      sso: { providerName: ctx.oidc.settings.providerName },
      suiteUrl: config.suiteUrl,
      suiteLayer: config.suiteAgendaUrls.length > 0,
      // "Send as a task" to other apps (SUITE_TASK_URLS); the page shows it to editors.
      suiteTasks: ctx.suiteTasks !== null,
      // The suite bar (bell and messages) may be shown: SUITE_URL with single sign-on. The page asks /api/suite-bar.
      suiteBar: ctx.suiteBar !== null,
      ssoAuto,
      signedOut,
    };
  });

  /** Ends the session here and returns the provider's sign-out address, where the client goes next. */
  app.post('/api/auth/logout', async (req, reply) => {
    let idToken = '';
    if (req.sessionToken) {
      idToken = sessionIdToken(ctx.db, req.sessionToken);
      // The person's provider tokens go with the session row.
      deleteSession(ctx.db, req.sessionToken);
      ctx.suite?.cache.forget(sessionKey(req.sessionToken));
      ctx.suiteBar?.forget(req.sessionToken);
    }
    // The provider returns to the app's start page; the client shows a notice there instead of signing in again.
    reply.header('Set-Cookie', [sessionCookie('', config, 0), flagCookie(SIGNED_OUT_COOKIE, '1', config, 600)]);
    const logoutUrl = idToken ? await ctx.oidc.logoutUrl(idToken) : null;
    return logoutUrl ? { ok: true, logoutUrl } : { ok: true };
  });
}
