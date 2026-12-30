# Security policy

## Reporting a vulnerability

Please **do not open a public issue** for security problems. Report them privately through GitHub's
[private vulnerability reporting](https://github.com/JSP-IT/business-calendar/security/advisories/new) for this
repository. Include the affected version, a description and, if possible, steps to reproduce.

We aim to acknowledge reports within 5 business days and will agree on a fix and disclosure timeline with you.

## Supported versions

| Version | Supported |
| --- | --- |
| 0.7.x | Yes |
| < 0.7 | No |

## Scope

Of particular interest: cross-site scripting through activity, category, person or template text or backups;
injection into exported iCalendar files; files that make the application hang or crash the browser tab; anything
that sends data off the device in local mode; and, in server mode, sign-in, session, role and cross-site request
forgery problems, anything that lets a person read or change data their role does not allow, and anything that
exposes the person's provider tokens or sends them anywhere else than the configured apps.

## How the application handles your data

- **Local mode (the default): no server, no accounts, no external services.** The application is a static web
  page. Activities, categories, people, templates and settings are stored only in the browser's IndexedDB on the
  user's device. The application makes no network requests apart from loading its own files and asking its own
  site whether it runs in server mode (`GET /api/config`).
- **Server mode (optional):** the shared plan (activities with their completions, categories, people and templates)
  is stored in a SQLite database on the organisation's server, with the user who created and last changed each
  record. For each person the server keeps the provider's subject, name, email address and role, and their
  sessions. Personal settings (language, theme, upcoming days) stay in the browser. Nothing is sent to any other
  service than the organisation's own single sign-on provider, with `SUITE_AGENDA_URLS` and `SUITE_TASK_URLS` the
  other apps of Business Suite listed there, and with `SUITE_URL` the suite's dashboard (`SUITE_INTERNAL_URL`,
  for the suite bar). For an occurrence sent as a task, the server keeps the other app's name, the task's id, title,
  address and status, and who sent it and when.
- **Isolated mode (from version 0.8.0):** with `ISOLATED_MODE=true` the server makes no outbound connections. It serves
  local mode only; together with `OIDC_ISSUER`, or with any other value than `true` or `false`, it refuses to start.
- **Offline copy (from version 0.9.0):** a service worker stores the application's own files, and only them, in the
  browser's cache, so that the page opens without a network connection. It handles only the page and those files, never
  the API or sign-in, and it stores no answers of the server: the shared plan is never in the browser's storage.
  Without the server, a browser that has used server mode shows only that the server cannot be reached.
- **Sign-in and sessions (server mode):** single sign-on only, with the OpenID Connect authorization code flow, PKCE,
  `state` and `nonce`; the ID token is validated (signature, issuer, audience, expiry, nonce). There are no
  passwords. Sessions are random tokens stored only as hashes, in an `HttpOnly`, `SameSite=Strict` cookie (`Secure`
  on HTTPS), and expire after inactivity and after a maximum time. Signing out ends the session at the provider
  too.
- **Calls to other apps (server mode with `SUITE_AGENDA_URLS` or `SUITE_TASK_URLS`):** the server asks the listed
  apps for their agenda, sends them the occurrences an editor chooses as tasks (the activity's title, description
  and date, a link back, and the email address of the user whose name matches the responsible person) and asks how
  those tasks are doing, with the signed-in person's own access token, so each app applies that person's rights; there are no service
  accounts or shared secrets between apps. The person's access token, refresh token and the access token's expiry
  are kept only in their session row on the server, sealed with AES-256-GCM under a key derived from the client
  secret and bound to the session, so a copy of the database alone gives no usable token. They are never sent to the
  browser or written to the log, and they are deleted with the session at sign-out, when it expires or when the
  person is deactivated. Refreshes use the client's credentials at the provider's token endpoint, one at a time per
  session. Calls time out after 5 seconds and follow no redirects, so the token goes only to the listed addresses.
  The apps' answers are treated as untrusted: their shape, types and lengths are checked, text is shown escaped, and
  only `http`/`https` links are used (opened in a new tab with `noopener noreferrer`). Without these settings and
  without `SUITE_URL` no tokens are kept.
- **The suite bar (server mode with `SUITE_URL`):** the server asks the suite's dashboard for the person's number of
  unread notifications and the administrators' messages with the same kept token, and forwards dismissals. The
  browser only asks the app's own server (`/api/suite-bar`, with the session cookie; a dismissal also needs the
  `X-Requested-With` header), never the dashboard, and never gets the token. Calls time out after 3 seconds and
  follow no redirects. The answer is checked like the other apps' answers: the count must be a non-negative whole
  number, at most 10 messages of at most 500 characters are kept, text is shown escaped, links must be
  `http`/`https`, and the notification panel's address is used only under `SUITE_URL`. Answers are kept for a minute
  per session, and the routes are rate limited per client address. On any failure there is simply no bar.
- **Roles and requests (server mode):** the server checks the role on every request (viewer reads, editor changes the
  plan, admin imports backups). Every change needs the header `X-Requested-With: business-calendar`, which other
  sites cannot send, and every change is validated with the same code as a backup import: invalid data is refused
  and unknown fields are dropped. Changes are versioned, so a change made from an old copy is refused instead of
  overwriting someone else's. API answers are never cached. The suite endpoints accept only the provider's access
  tokens issued for this application (never the session cookie, so they need no `X-Requested-With` header), and
  adding or removing demo data needs the admin role. Demo records are marked in the database and removing them
  deletes only marked records; the demo's invented people are not users and cannot sign in.
- **Moving to another suite installation (server mode):** the suite's export and import need the admin role and the
  provider's access token; the person is checked before the body of an import is read. The export holds the plan
  and each user's email address, name and whether they are active, never their provider subject, role, sessions or
  tokens. An import is validated completely, with the backup import's code, before anything is written, and runs in
  one transaction; it is refused when the calendar already has own data. Users it creates have no sign-in and the
  lowest role until single sign-on links them by their verified email address.
- **Output:** all text is rendered through Vue templates, which escape it, and the PDF is drawn with pdf-lib as plain
  text. ESLint refuses raw HTML (`v-html`, `innerHTML`) in the source. A strict Content-Security-Policy (in
  [nginx.conf](nginx.conf), sent by the server of the Docker image and written in `index.html`) allows scripts, styles, images and fonts only from the site itself,
  no plugins, no framing and no form submissions.
- **iCalendar export:** text values are escaped as RFC 5545 requires (backslashes, commas, semicolons and line
  breaks), so activity text cannot add properties or events to the file. Lines are folded without splitting
  characters.
- **Backups:** a backup is validated completely before it replaces anything: size (at most 20 MB), types, lengths,
  identifiers, colours, dates, enumerations, control characters, and every reference between activities,
  categories, people and templates. Unknown fields are dropped. The data is then written in one IndexedDB
  transaction (one database transaction in server mode, where only administrators may import), so a failed import
  changes nothing.
- **Limits:** text fields, the numbers of categories, people, activities, templates and completions are limited, so
  a crafted backup cannot make the application unusable.

## Deployment recommendations

- Serve the application over HTTPS with the headers from [nginx.conf](nginx.conf), in particular the
  Content-Security-Policy. The Docker image sends them itself. From version 0.8.0 `index.html` carries the same policy for hosts that send no headers, except
  `frame-ancestors`, which works only as a header.
- In server mode, run the container behind an HTTPS reverse proxy with an `https://` `PUBLIC_URL` (the cookies are
  then `Secure` and the server sends `Strict-Transport-Security`), keep the client secret in a file
  (`OIDC_CLIENT_SECRET_FILE`), keep the `/data` volume on an encrypted disk and back it up, and give the `admin`
  role only to the people who may replace the whole plan.
- Do not add analytics or other third-party scripts: they would be able to read the plan in the browser.
- Browser data is not encrypted by the application. On shared computers, use a separate browser profile, and
  remember that anyone who can use the browser profile can read the plan.

## Known limitations

- In local mode data lives in one browser on one device. Clearing site data deletes it; users should export backups
  regularly.
- In server mode the database is not encrypted by the application, and the server keeps no history of changes:
  an editor can change or delete any activity. Take backups of the `/data` volume.
- Backups and exports are plain files and are not encrypted.
- The standard PDF fonts cover Western European characters only; other characters are printed as “?”.
- PDFs are not tagged for accessibility.
