# Changelog

All notable changes to this project are documented in this file. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- **Several organizations on one server.** With the new setting `ORGANIZATIONS_PATH`, a folder with a settings file for each
  organization, one server process serves many of them. Each has its own address, database, sign-in and settings.
  Organizations are added, changed and removed while the others go on. The address of one that is stopping answers 503, and
  404 only when nothing uses its data any more: then it can be backed up, restored or deleted. Without the setting nothing
  changes.

## [0.9.1] - 2027-01-01

### Fixed

- When one or two apps of Business Suite were stopped, the calendar told that many others could not be reached either.
  Now only those that are stopped are named, and an app that does not answer is asked once and not for every part of the year.

## [0.9.0] - 2027-01-01

### Added

- The app works **offline** in local mode: after the first visit over HTTPS (or on `localhost`) you can open and change the plan, and make PDF, iCalendar and backup files without a
  network, also after closing the browser. New versions come by themselves when there is a connection, and never disturb
  an open page. Nothing changes in server mode: it needs the server, and nothing shared is stored in the browser.

### Changed

- A browser that has used the app in server mode tells that the server cannot be reached when there is no connection.
  Before, it could open an empty local plan instead.
- Customer Management, Project Management and Invoicing are known by their names and addresses: their deadlines
  have the name of the app in the language of the page, also when the app does not answer.

## [0.8.0] - 2026-12-26

### Added

- Signing out of Business Suite, or of any app of it, now ends the session in this app too, so that nobody stays
  signed in on a shared computer. The single sign-on provider has to be set up to tell the app; see the README.
- `ISOLATED_MODE=true` for the container and the Node.js server: they make no connections to other servers. The app works
  in local mode as before, and if single sign-on (`OIDC_ISSUER`) is set as well, the server does not start and tells
  why, so that nobody opens connections by mistake.
- People in the plan can have an email address (optional, in the settings). With it, the activities a person is
  responsible for are their own in Business Suite, so the dashboard's Today shows them with **Only my tasks**. No
  email is sent, and the address stays in the plan, its backups and the suite's export package. Older backups work as
  before. The suite's example data has the address of the person who adds it.

### Fixed

- The app follows the language chosen in Business Suite: it opens in that language and stays in it. Changing the
  language in the app's settings changes it in the whole suite.
- The pages, the templates among them, no longer scroll sideways on narrow phones, and the header fits at every width.
- The dashboard's Today in Business Suite now lists every overdue activity that the card's number counts (up to 84
  days back). Before, an overdue activity was listed only if it was marked as a deadline. Activities that are due today
  and not done are highlighted in the same way.

### Changed

- The link back to Business Suite is now always the first item of the header, as in the suite's other apps, and
  always says **Business Suite**. On narrow screens it is on a thin row of its own above the app's name. The app's
  other texts call the suite Business Suite too, in both languages.
- In Finnish, the calendar and the other apps of Business Suite are called by their Finnish names everywhere, as
  here *Vuosikello*, also in the other apps' deadlines and in sent tasks. Earlier the names were partly in English.
- In the calendar, the names of Staff Manager and Timesheet no longer have *JSP-* in front of them.
- The page itself now carries the Content-Security-Policy, which lets it connect only to the address it came from. The
  protection holds also on web hosts that cannot send headers. A new test in a real browser goes through local mode
  and checks that nothing is sent anywhere.
- The README tells which operating modes there are, what works when a connection is missing, and what is exchanged with
  the other JSP-IT applications.

## [0.7.5] - 2026-12-26

### Changed

- The example data that JSP-IT Business Suite adds is now that of the example company the suite's apps share: the
  same people are responsible for the activities as in the other apps.

## [0.7.4] - 2026-12-25

### Changed

- The new apps of JSP-IT Business Suite are shown by their names, JSP-StaffManager and JSP-Timesheet, and not by their
  ids.
- Updated fastify to 5.12.10 (the server) and @lucide/vue to 1.94.0 (the icons), and the development and test tools (Vite,
  ESLint, jsdom, typescript-eslint).

## [0.7.3] - 2026-12-14

### Fixed

- A static host (the release archive, nginx) no longer answers the start-up mode check `GET /api/config` with 404,
  which browsers showed as an error in the console: the build has its own `api/config` file that answers local mode.
  The Node server keeps answering the check itself.

### Changed

- The README screenshots now also come in Finnish (`docs/screenshots/fi/`), taken by the same script run.
- Development tools: jsdom 31.1.0 and @types/node 26.6.12.

## [0.7.2] - 2026-12-13

### Changed

- Updated the web client's icons to @lucide/vue 1.89.0 and the server's token library to jose 6.3.1 (key resolver
  inputs are now isolated). No visible changes.
- Development tools: Vite 8.4.2.

## [0.7.1] - 2026-12-13

### Fixed

- The suite layer names Equipment Checkout, Handover Log and Cashflow Planner by their names instead of their ids,
  or their addresses when they do not answer.

## [0.7.0] - 2026-12-13

### Added

- Send as a task (server mode with the new setting `SUITE_TASK_URLS`): an editor can send an occurrence of an
  activity as a task to Business Checklists or to an onboarding in Employee Onboarding. The occurrence shows "Sent as
  a task to <app>: <title>" with a link to the task, its status (open, done, cancelled) and who sent it and when.
  When the task is done there, the occurrence is marked done here once; a cancelled task only shows its status.
  Sending again to the same app gives the same task (`Idempotency-Key`
  `business-calendar:activity:<activity id>:<date>:<app>`). Without the setting, single sign-on or the editor role
  there is no button. Finnish and English, light and dark theme.
- `GET /api/suite-tasks/targets`, `POST /api/activities/{id}/suite-task` and `POST /api/suite-tasks/status` for the
  web client: the server calls the other apps' task endpoints with the signed-in person's own access token (5
  seconds per call, no redirects, answers checked as untrusted input). The status of tasks that are not yet done or
  cancelled is asked when an editor opens the calendar or returns to it, each task at most once a minute.
- The link in a task opens the occurrence's activity in the calendar (`#/activity/<id>/<date>`).
- Server-mode backups and the suite export keep the task links (`suiteTasks`, in the export with the user who sent
  each one); the suite import's `urlRewrites` now change the tasks' addresses.

### Changed

- The person's tokens are now also kept when only `SUITE_TASK_URLS` is set.

## [0.6.0] - 2026-12-13

### Added

- The suite bar of JSP-IT Business Suite (server mode with `SUITE_URL`): a bell next to the link back to the suite
  shows the person's unread notifications from all the apps of the suite and links to the dashboard's notification
  panel, and the suite administrators' messages appear as banners under the header, with "Read more" and "Dismiss".
  A polite announcement tells screen reader users when the number grows. Finnish and English, light and dark theme.
- `GET /api/suite-bar` and `POST /api/suite-bar/messages/{id}/dismiss` for the web client: the server asks the
  dashboard with the signed-in person's own access token (3 seconds per call, answers checked as untrusted input and
  kept for a minute per session) and answers 204 when there is no bar. Both are rate limited per client address.
- New optional setting `SUITE_INTERNAL_URL`: the dashboard's address as the calendar's server reaches it (the
  suite's compose sets `http://portal:8080`); `SUITE_URL` by default.

### Changed

- The person's access and refresh tokens are now kept, sealed, in the server-side session whenever single sign-on
  is on and `SUITE_URL` or `SUITE_AGENDA_URLS` is set (before: only with `SUITE_AGENDA_URLS`). Nothing else about
  them changes.
- New server dependency: @fastify/rate-limit (MIT).

## [0.5.0] - 2026-12-08

### Added

- Moving to another JSP-IT Business Suite installation (server mode): `GET /api/suite/export` gives the whole own
  plan (categories, people, activities with their completions, own templates) and its users as one export document,
  without demo data or anything about sign-in; `GET /api/suite/import` tells whether the calendar is empty enough
  for an import; and `POST /api/suite/import` imports a document into an empty calendar in one transaction, after
  validating all of it with the backup import's code. Records keep their ids, people are matched by email address
  or added without a sign-in, demo data is removed first, and nothing is sent. Administrators only, with the
  provider's access token. The document's `data` is the backup format; see the README.
- The database remembers the id of the export imported last (a new table, created automatically at start).

## [0.4.1] - 2026-12-08

### Changed

- Clearer Finnish: the JSP-IT Business Suite dashboard's number says "Erääntyy 7 päivän sisällä", as in the other apps, and the screen reader text of the other apps' markers on the planning wheel reads "Muista sovelluksista 10.6.2027, kohteita 2" (before, one item was read as "1 kohdetta").

## [0.4.0] - 2026-12-08

### Added

- Other apps' deadlines as a layer on the calendar (server mode with the new setting `SUITE_AGENDA_URLS`): the
  agendas of the other JSP-IT Business Suite apps, asked with the signed-in person's own access token, as read-only
  markers in the wheel, year, quarter and month views, with a link to each item in its app. A switch next to the
  filters turns the layer off and on for each person; apps that cannot be reached are named, and a note asks to
  sign in again when needed. The items are never saved, backed up or exported with the plan.
- `GET /api/suite-layer?from=&to=` for the web client: the merged agenda items of the other apps for up to 400 days,
  with the state of each app.
- The person's access token, refresh token and its expiry are kept, sealed, in their server-side session and
  refreshed before they expire, for calls to other apps of the suite. They never reach the browser.

### Changed

- JSP Business Suite is now called JSP-IT Business Suite.

## [0.3.0] - 2026-12-08

### Added

- `GET /api/suite/agenda?from=&to=&tz=` for JSP Business Suite: the planned activities of every day of a range of up
  to 92 days, repeats included, with the same items and ids as the day's feed.
- `GET`, `POST` and `DELETE /api/suite/demo` for JSP Business Suite: administrators add a realistic, marked demo plan
  in Finnish or English and remove it again without touching real data.

### Changed

- The ids of the feed's planned activities name the day too (`activity:<id>:<date>`), so a repeating activity has
  one id per occurrence, as in the agenda.

## [0.2.0] - 2026-12-07

### Added

- Optional server mode, switched on with `OIDC_ISSUER`: one shared plan for the organisation, stored in SQLite on
  the server, with single sign-on through OpenID Connect (Keycloak in JSP Business Suite). There is no password
  sign-in: the app goes straight to single sign-on, shows a signed-out notice after signing out and signs out at the
  provider too.
- Roles from the provider (`resource_access.<client id>.roles`): viewers see the plan read-only, editors change it,
  admins also import a backup that replaces the shared plan and clear it. The server checks the role on every
  request.
- Record versions in server mode: a change made from an old copy is refused, and the person sees the latest
  version. Unsaved changes are kept and saved again when the server is back or the person has signed in again,
  and others' changes appear when the tab is shown again.
- `GET /api/suite/summary` and `GET /api/suite/feed` for the JSP Business Suite dashboard: overdue activities, those
  due today, in the next 7 days and this year, and the day's planned and completed activities.
- The signed-in person, their role, a sign-out button and a link back to the suite in the header (server mode).

### Changed

- The container image runs a small Node.js server (`node:24-alpine`, unprivileged) instead of nginx. Without
  configuration it serves the site in local mode with the same security headers as before and stores nothing;
  `/healthz` is the health check. The image declares a `/data` volume for server mode.
- Backup validation is shared by the browser and the server, which validates every change like a backup import.

Local mode, the default, is unchanged: the plan stays in the browser, and the static release archives work on any
static host as before.

## [0.1.2] - 2026-12-07

### Changed

- The container image is built on `nginxinc/nginx-unprivileged:1.31-alpine` (was 1.29). The app itself is unchanged.

## [0.1.1] - 2026-12-06

### Added

- Container images for `linux/amd64` and `linux/arm64` on GitHub Container Registry (`ghcr.io/jsp-it/business-calendar:0.1.1` and
  `:0.1`), published by the release workflow. The image is also part of the JSP Business Suite.

## [0.1.0] - 2026-12-06

### Added

- Interactive annual planning wheel with month, quarter and category rings, deadlines, completion and today.
- Year, quarter and month views with period navigation.
- Activities with title, description, category, responsible person, date and deadline flag.
- Monthly and yearly repeats with an optional end date; month-end and leap-day handling.
- Completion tracking for each occurrence and progress for each view.
- Overdue and upcoming activities beside the calendar, with a configurable number of days.
- Filters by category, responsible person and status for every view and export.
- Configurable categories and colours, with seven example categories, and responsible people.
- Built-in annual plan and monthly routines templates; own templates saved from any year.
- PDF export with the wheel and a month-by-month list; iCalendar export with recurrence rules.
- JSON backup and import of all data, validated before anything is replaced.
- Sample data, Finnish and English user interface, light and dark themes, desktop and phone layouts.
- Docker image (unprivileged nginx with a strict Content-Security-Policy), CI and release workflow.

[Unreleased]: https://github.com/JSP-IT/business-calendar/compare/v0.9.1...HEAD
[0.9.1]: https://github.com/JSP-IT/business-calendar/compare/v0.9.0...v0.9.1
[0.9.0]: https://github.com/JSP-IT/business-calendar/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/JSP-IT/business-calendar/compare/v0.7.5...v0.8.0
[0.7.5]: https://github.com/JSP-IT/business-calendar/compare/v0.7.4...v0.7.5
[0.7.4]: https://github.com/JSP-IT/business-calendar/compare/v0.7.3...v0.7.4
[0.7.3]: https://github.com/JSP-IT/business-calendar/compare/v0.7.2...v0.7.3
[0.7.2]: https://github.com/JSP-IT/business-calendar/compare/v0.7.1...v0.7.2
[0.7.1]: https://github.com/JSP-IT/business-calendar/compare/v0.7.0...v0.7.1
[0.7.0]: https://github.com/JSP-IT/business-calendar/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/JSP-IT/business-calendar/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/JSP-IT/business-calendar/compare/v0.4.1...v0.5.0
[0.4.1]: https://github.com/JSP-IT/business-calendar/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/JSP-IT/business-calendar/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/JSP-IT/business-calendar/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/JSP-IT/business-calendar/compare/v0.1.2...v0.2.0
[0.1.2]: https://github.com/JSP-IT/business-calendar/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/JSP-IT/business-calendar/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/JSP-IT/business-calendar/releases/tag/v0.1.0
