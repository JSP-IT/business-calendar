# Business Calendar

[![CI](https://github.com/JSP-IT/business-calendar/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/JSP-IT/business-calendar/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/JSP-IT/business-calendar)](https://github.com/JSP-IT/business-calendar/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![TypeScript](https://img.shields.io/badge/TypeScript-6-3178c6)
![Vue 3](https://img.shields.io/badge/Vue-3-42b883)
![Vite](https://img.shields.io/badge/Vite-8-646cff)
![Fastify 5](https://img.shields.io/badge/Fastify-5-000000)

> **Part of [Business Suite](https://github.com/JSP-IT/jsp-business-suite)**: JSP-IT business apps as one self-hosted suite, with single sign-on, a shared dashboard and one Docker Compose setup. Business Calendar also works on its own, as described below.

Plan the business year on an **annual planning wheel**. Business Calendar helps a small business keep track of the
things that come round every month and every year: tax and payroll deadlines, financial statements, campaigns,
reviews, maintenance and audits. Each activity has a **category** with its own colour, a **responsible person**, a
date and an optional **monthly or yearly repeat**. Mark each occurrence **done**, see what is **overdue** and what is
**coming up**, and look at the plan as a **wheel**, a **year**, a **quarter** or a **month**. Start from the
**ready-made annual plan** for a small business, save your own year as a **template**, and **export** the plan as a
**PDF** or an **iCalendar** file. The interface is in **Finnish and English**, with **light and dark themes**.
In Finnish the app is called *Vuosikello*.

It works on its own, without a server, an account or any other application: the plan stays in your own browser, and
after the first visit the page works **offline** too. An organisation can also share one plan on its own server with
single sign-on. See [Operating Modes and Deployment Options](#operating-modes-and-deployment-options).

![The annual planning wheel with upcoming deadlines](docs/screenshots/wheel.png)

## Contents

- [Features](#features)
- [Screenshots](#screenshots)
- [Quick start](#quick-start)
- [Using the application](#using-the-application)
- [Operating Modes and Deployment Options](#operating-modes-and-deployment-options)
- [Integrations with other JSP-IT applications](#integrations-with-other-jsp-it-applications)
- [Repeating activities](#repeating-activities)
- [Exports: PDF and iCalendar](#exports-pdf-and-icalendar)
- [Backups and where data is stored](#backups-and-where-data-is-stored)
- [Sample files](#sample-files)
- [Server mode](#server-mode)
- [Deployment](#deployment)
- [Development](#development)
- [Security](#security)
- [License](#license)

## Features

- **Annual planning wheel** as the main view: the months on the outer ring, the quarters inside them and one ring
  per category, with every activity drawn at its date. Deadlines are diamonds, done activities are hollow,
  overdue ones have a red outline, and a red line shows today. Click a month or a quarter to open it, or an
  activity to edit it.
- **Year, quarter and month views:** the months side by side with their activities, or a calendar grid for one
  month (a list of days on a phone).
- **Activities and deadlines** with a title, description, category, responsible person and date. Any activity can
  be marked as a deadline.
- **Repeats every month or every year**, with an optional end date. An activity on the 31st falls on the last day
  of shorter months.
- **Completion tracking** for each occurrence: tick it in a list or in the activity dialog. Each view shows how
  many of its activities are done.
- **Needs attention:** overdue activities and those due in the next 30 days (configurable) beside the calendar.
- **Filters** by category, responsible person (or unassigned) and status. They apply to every view and to the
  exports.
- **Categories with your own colours.** Seven example categories to start with: financial administration, human
  resources, marketing, sales, maintenance, quality management and business development.
- **People** who can be made responsible for activities.
- **Templates:** a built-in annual plan for a small business (39 activities) and a set of monthly routines, plus
  your own templates saved from any year.
- **PDF export:** the wheel with a legend on a landscape page, then every activity month by month.
- **iCalendar export** (`.ics`) for Outlook, Google Calendar, Apple Calendar and other calendar programs, with the
  repeats as recurrence rules.
- **JSON backups** of all data, validated completely before anything is replaced.
- **Finnish and English** user interface, **light and dark themes** (or the device setting), desktop and phone
  layouts, keyboard-operable and labelled for screen readers.
- **Optional server mode:** one shared plan for the whole organisation, single sign-on, viewer, editor and
  administrator roles, the day's activities and numbers on the Business Suite dashboard, an agenda of any range
  of days for the suite, removable demo data, the **other apps' deadlines** of the suite as a read-only layer
  on the calendar, **sending an activity as a task** to Business Checklists or Employee Onboarding with its status
  shown back, and the suite's export and import for moving the plan to another installation.

## Screenshots

| | |
|---|---|
| ![Year view](docs/screenshots/year.png) | ![Month view](docs/screenshots/month.png) |
| Year view: every month with its activities | Month view with today and the overdue deadlines |
| ![Editing an activity](docs/screenshots/activity.png) | ![Templates](docs/screenshots/templates.png) |
| Editing a monthly deadline | The built-in annual plan and monthly routines |
| ![The wheel in Finnish](docs/screenshots/wheel-fi.png) | ![Quarter view in Finnish](docs/screenshots/quarter-fi.png) |
| The wheel in Finnish | Quarter view in Finnish |
| ![Dark theme](docs/screenshots/wheel-dark.png) | ![Settings](docs/screenshots/settings.png) |
| Dark theme | Categories, people, backups and sample data |

<p>
  <img src="docs/screenshots/phone-fi.png" alt="The calendar on a phone" width="260">
</p>

## Quick start

**With Docker:**

```bash
docker run -d -p 8080:8080 --read-only --tmpfs /tmp ghcr.io/jsp-it/business-calendar:0.7
```

or, from a clone of this repository, `docker compose up -d --build`.

Open http://localhost:8080 (set `PORT=9000` to use another port). Without configuration the container runs in
local mode and stores nothing: every user's plan stays in their own browser.

**From a release:** download `business-calendar-v0.9.1.zip` from the
[releases](https://github.com/JSP-IT/business-calendar/releases), check it against `SHA256SUMS` and copy the
contents to any static web server (see [Deployment](#deployment)).

**From source** (Node.js 24 or later):

```bash
npm ci
npm run dev        # http://localhost:5173
```

The first time you open the application the calendar is empty. Choose **Templates → Small business annual cycle →
Apply** to fill a year with a ready-made plan, or **Settings → Load sample data** to try it with invented people
and completed activities.

## Using the application

1. **Settings:** choose the language and theme, adjust the categories and their colours, and add the people who
   are responsible for activities.
2. **Templates:** apply the annual plan or the monthly routines to a year. The activities are added to the
   calendar; nothing is replaced. Edit them afterwards as you like.
3. **Calendar:** the **Wheel**, **Year**, **Quarter** and **Month** tabs show the same plan. The arrows move to the
   previous or next year, quarter or month, and **Today** returns to the current one. In the month view, the
   **+** button on a day adds an activity on that day.
4. **New activity:** give it a title, category, responsible person and date, choose whether it repeats, and tick
   **This is a deadline** for statutory and other fixed dates.
5. **Mark activities done** with the checkbox in the lists, or in the activity dialog (which opens for the
   occurrence you clicked). Each occurrence of a repeating activity is marked separately.
6. **Needs attention** beside the calendar lists what is overdue (up to a year back) and what is due soon.
7. **Next year:** choose **Templates → Save a year as a template**, then apply that template to the new year. Each
   activity is saved with its first date in the chosen year.

**Deleting a category** moves its activities and template items to another category you choose. **Deleting a
person** keeps their activities without a responsible person.

**An email address for a person** (optional, **Settings → People**) tells which activities are whose in Business
Suite: with **Only my tasks** (in Finnish *Vain omat tehtäväni*), the dashboard's Today shows the activities whose
responsible person has the address you sign in with. The calendar never sends email. The address is kept with the plan,
so everyone who can open the plan sees it, and it is in the backups and in the suite's export package. The calendar
gives it to no other app or service.

**Keyboard:** every part of the wheel is a button: Tab moves between the months, quarters and activities, and
Enter or Space opens them. The view tabs move with the arrow keys. Dialogs keep focus inside, and Escape closes
them.

## Operating Modes and Deployment Options

Business Calendar works alone: it needs no other JSP-IT application and no settings. The default is **local mode**,
where the plan stays in your own browser; the server that serves the page only gives out files.

| Mode | Support | In this app |
|---|---|---|
| Standalone | Supported | The default. Planning, repeats, templates and exports work without the suite or any other application. |
| Server | Supported | Optional. `OIDC_ISSUER` turns it on: one shared plan on your server, with single sign-on and roles. See [Server mode](#server-mode). |
| Local | Supported | The default. The plan is in the browser of one device, and the page connects only to the address it came from. |
| Offline | Supported **from version 0.9.0** | In local mode after the first visit: the browser keeps a copy of the app, so it also opens without a network. Needs HTTPS or `localhost`. See [Offline use](#offline-use). Server mode does not work offline. |
| Isolated | Partially supported **from version 0.8.0** | Local mode makes no outbound connections, and `ISOLATED_MODE=true` makes sure that a container stays that way. The shared server mode needs single sign-on, so it cannot be isolated. |
| Headless | Not supported | The plan is made on the screen, and the results already come out as PDF, iCalendar and JSON files, so a command-line tool would save no step. |
| Suite-integrated | Supported | Optional, in server mode as a part of [Business Suite](https://github.com/JSP-IT/jsp-business-suite). See [Integrations with other JSP-IT applications](#integrations-with-other-jsp-it-applications). |
| Several organizations | Supported | One server for organizations that do not share anything, each with its own address, database and sign-in. Off by default. See [Several organizations on one server](#several-organizations-on-one-server). |

| | Local mode | Server mode |
|---|---|---|
| Needs a server | Any static web server, or the container | The container and an OpenID Connect provider |
| Internet | Not needed | Not needed when the provider is in your own network |
| Local network | Only for the first visit and new versions | Yes, all the time |
| Sign-in | None | Single sign-on only |
| Where the data is | The browser's IndexedDB on this device | SQLite in the `/data` volume of your server |
| Data this app owns | Activities and their completions, categories, responsible people (names, and an optional email address), templates | The same as one shared plan, and the links to the tasks sent to other apps |
| Synchronization | None: every browser has its own plan | None between devices or apps; everyone works on the same plan, and a save based on an old version is refused |
| Backup and restore | [A JSON file](#backups-and-where-data-is-stored) that you save yourself | [The same file, or the database](#backups-and-moving-a-plan-to-the-server) |

### Several organizations on one server

An accounting office or a group of companies can serve several organizations from one server process. They share the
program and the port, and nothing else: each has its own address, database, sign-in, settings and background
work. Without the setting `ORGANIZATIONS_PATH` nothing of this is in use, and an installation is for one organization as
always.

`ORGANIZATIONS_PATH` is a folder with a file for each organization. The name of the file, without `.json`, is the name of
the organization: letters `a`–`z`, numbers and hyphens. The file has the same settings as an installation for one
organization, for example `/organizations/acme.json`:

```json
{
  "PUBLIC_URL": "https://calendar.acme.example",
  "OIDC_ISSUER": "https://auth.acme.example/realms/acme",
  "OIDC_CLIENT_SECRET_FILE": "/run/secrets/acme-oidc"
}
```

```bash
docker build -t business-calendar:local .
docker run -d --name business-calendar -p 127.0.0.1:8080:8080 -v business-calendar-data:/data -v ./organizations:/organizations:ro \
  -e ORGANIZATIONS_PATH=/organizations -e TRUST_PROXY=true business-calendar:local
```

| Setting | Where | Meaning |
| --- | --- | --- |
| `ORGANIZATIONS_PATH` | Environment | The folder with the files. |
| `ORGANIZATIONS_DATA_PATH` | Environment | Where the data is, by default `/data`. Each organization has a folder there with its name, and its database `business-calendar.db` in it. `DATABASE_PATH` is not in use. |
| `PUBLIC_URL` | File, required | The address of the organization. Its host chooses the organization, so every organization needs a host of its own. |
| `HOSTS` | File | More hosts that lead to the organization, separated by commas, such as a name that other apps use inside the network. |
| The settings of single sign-on, the suite and the other apps | File only | The server does not start when one of them is in its environment, because it would concern everybody. |
| `COOKIE_SECURE`, `SESSION_IDLE_MINUTES`, `SESSION_MAX_HOURS` | Either | In the environment they concern every organization that does not have its own. |
| `ISOLATED_MODE` | Either | In the environment it concerns every organization, and then no file can have it. |

- The folder is read every five seconds. A new file starts an organization, a changed one starts it again, and a removed
  one stops it. The others go on. The data of a removed organization stays until you delete its folder.
- **The reverse proxy must pass on the host** that the person's browser asked for, and let in only the hosts that are in
  use. `X-Forwarded-Host` does not choose the organization.
- A file with an unknown setting, or with an address or a database that another organization already has, is not used: the
  log tells why, and the address answers 404. If such a mistake is made in the file of an organization that runs, it stops
  until the file is corrected.
- An organization that cannot start, for example because its database is away, answers 503 and is tried again every 30
  seconds.
- An organization that is being stopped or started again answers 503 too. When its file has been taken away, 404 tells
  that it has stopped and nothing uses its database any more.
- `/healthz` at any other address tells about the process, and at the organization's address about that organization.
- An organization without `OIDC_ISSUER` in its file is in local mode: its address only gives out the page, and everything stays in each browser.
- The organizations share the memory and the processor, are updated together, and all stop if the process stops. The time zone (`TZ`) is the same for everybody. The
  files can have secrets: let only the server read them. When an organization must not depend on the others in this way,
  give it an installation of its own.

### When something is not available

| Not available | What happens |
|---|---|
| Internet | Nothing changes, as long as your own web server and, in server mode, the sign-in provider can be reached. |
| The network or the web server, local mode | After the first visit everything works, also after closing and reopening the page: see [Offline use](#offline-use). |
| The app's server, server mode | Unsaved changes stay in the open page and are sent again. Do not close the page before they are saved. A page opened then says that the server cannot be reached; it never shows an empty local plan instead. |
| The sign-in provider, server mode | Nobody new can sign in. Those who are signed in go on until their session ends, but the other apps' deadlines and tasks stop when the access token has expired. |
| Another app of the suite | Its deadlines are missing, and a note names the app; the other apps' deadlines are shown. A task cannot be sent to it: nothing is recorded, and you can try again later. |
| The suite's dashboard | The notification bell and the administrators' messages are missing. Everything else works. |

### Examples

**One person, nothing leaves the computer.** Start the container, open http://localhost:8080 and choose **Templates →
Small business annual cycle → Apply**. No settings, no account:

```bash
docker run -d -p 127.0.0.1:8080:8080 --read-only --tmpfs /tmp ghcr.io/jsp-it/business-calendar:0.7
```

**A company that wants to be sure that the app connects nowhere** (from version 0.8.0). The page opens on the local
network, everyone has a plan of their own in their own browser, and the server refuses to start if somebody later adds
single sign-on to it:

```bash
docker run -d -p 8080:8080 --read-only --tmpfs /tmp -e ISOLATED_MODE=true ghcr.io/jsp-it/business-calendar:0.8
```

**An office with one common plan.** The accountant, the property manager and the sales team see the same wheel, and
only editors change it. Use the suite, which sets everything, or run the app with your own sign-in provider: see
[Running it](#running-it).

**Limitations:** local mode does not move the plan between browsers or devices by itself; use a backup file. Server mode
has one plan per server, or per [organization](#several-organizations-on-one-server), and no passwords of its own. `ISOLATED_MODE=true` together with `OIDC_ISSUER` stops the start
with an explanation, because sign-in needs a connection to the provider. It limits only the app's own server: use the
firewall or an internal container network to limit everything else on the machine. How the modes work in the whole suite:
[Operating modes](https://github.com/JSP-IT/jsp-business-suite/blob/main/docs/operating-modes.md).

## Integrations with other JSP-IT applications

Every integration is optional, and all but the files need server mode. In local mode the calendar talks to no other
application.

| Application | Integration | Data exchanged | Requirements |
|---|---|---|---|
| [Business Checklists](https://github.com/JSP-IT/business-checklists) | [An activity as a task](#sending-activities-as-tasks) | **Out:** title, description, date, a link back and the assignee's email address. **In:** the task's status | `SUITE_TASK_URLS`; editor or administrator here, and a role there that may add tasks |
| [Employee Onboarding](https://github.com/JSP-IT/employee-onboarding) | [An activity as a task](#sending-activities-as-tasks) of an onboarding | The same as above | `SUITE_TASK_URLS`; editor or administrator here, and the right to that onboarding there |
| Business Checklists, Meeting Minutes, Office Booking, Contract Reminder, Document Expiry Tracker, Employee Onboarding, Quotation Calculator, Equipment Checkout, Handover Log, Cashflow Planner and Staff Manager | [Their deadlines and events on the calendar](#other-apps-deadlines) | **In:** title, time, status and a link. Shown only, never saved in the plan | `SUITE_AGENDA_URLS`, and a role in the other app |
| [Meeting Minutes](https://github.com/JSP-IT/meeting-minutes) | Coming activities as topics of a meeting | **Out:** the activities of the chosen days | `SUITE_AGENDA_URLS` in Meeting Minutes, nothing here |
| [Business Suite](https://github.com/JSP-IT/jsp-business-suite) dashboard | [Numbers and the day's activities](#business-suite-dashboard) | **Out:** the numbers of activities, and the activities by day | Single sign-on of the suite |
| Business Suite dashboard | [Notification bell and administrators' messages](#notifications-and-messages-in-the-suite) | **In:** the person's number of unread notifications, the messages and the person's language. **Out:** that a message was dismissed, and the language the person chose here | `SUITE_URL` |
| Business Suite dashboard | Example data, and [moving to another installation](#moving-to-another-suite-installation) | **Out:** the whole plan, when an administrator exports it. **In:** the same plan, or the example data | The `admin` role |
| Any program | Files | **Out:** iCalendar, PDF and JSON backup. **In:** JSON backup | None; works also in local mode |

- **A task to Business Checklists:** the VAT return of 12 June is in the plan. The editor opens it, chooses **Send as a
  task** and the checklist "Month-end". When the bookkeeper ticks the task there, the activity is marked done here.
- **A task to Employee Onboarding:** the activity "Book the safety training" goes to the onboarding of the person who
  starts on Monday, with its date.
- **Other apps' deadlines:** when you plan the campaign of October, you see on the same page that the lease has to be
  terminated by 15 October (Contract Reminder) and that the meeting room is booked.
- **Topics for a meeting:** the secretary of the management meeting picks next month's activities from the calendar in
  Meeting Minutes.
- **iCalendar:** export the financial deadlines and import the file into Outlook. A newer export updates the same events
  in programs that support it.

**Configuration.** The suite sets everything. Outside it, set `OIDC_ISSUER`, `PUBLIC_URL` and the client secret, and
then only the addresses you want to use: see [Running it](#running-it).

**Sign-in and roles.** The calendar's server asks the other apps with the signed-in person's own access token, so
everyone sees only what they may see there, and needs a role in both apps. There are no shared passwords or service
accounts between the apps. The roles of the calendar are in [Roles](#roles).

**Who owns the data.** The calendar owns the activities. A task that was sent belongs to the app that received it; the
calendar keeps a link and the last known status. Sending again gives the same task, not a second one. The other apps
own their deadlines, and the calendar keeps them for at most a minute.

**When the other side is away.** The plan works as before; see
[When something is not available](#when-something-is-not-available). With `ISOLATED_MODE=true` the app runs in local
mode, so there are no integrations, only files.

**Limitations:** the calendar and the other apps do not synchronize: moving an activity does not move the task that was
sent, and nothing is changed in the other apps' records. The other apps' deadlines are not in the PDF, iCalendar or
backup files. The calendar sends no notifications and no email. How the suite's apps are
connected: [App connections](https://github.com/JSP-IT/jsp-business-suite/blob/main/docs/app-connections.md).

## Repeating activities

| Repeats | Behaviour |
|---|---|
| Does not repeat | Once, on its date. |
| Every month | On the same day every month from the first date. On the 29th, 30th or 31st, months without that day use their last day. |
| Every year | On the same date every year. 29 February falls on 28 February in other years. |

A repeating activity can have an end date (**Repeats until**); without one it repeats indefinitely. Completion is
stored per occurrence, so marking January done does not affect February. Deleting a repeating activity deletes all
of its occurrences; to stop it, set an end date instead.

## Exports: PDF and iCalendar

Both exports use the current filters, so you can export, for example, only the financial deadlines or one
person's activities.

- **PDF** exports the year shown: page 1 is the wheel with a legend, the following pages list every activity month
  by month with its date, category, responsible person and status. The PDF is made in the browser with the standard
  PDF fonts, which cover Finnish and other Western European letters; other characters are shown as “?”.
- **iCalendar** (`.ics`) exports the activities themselves, with their repeats as recurrence rules (RFC 5545), as
  all-day events. Import the file into Outlook, Google Calendar or Apple Calendar to see the plan alongside your
  meetings. Each event has a stable identifier, so importing a newer export again updates the events instead of
  duplicating them in programs that support it. Completion is not exported.

## Backups and where data is stored

In **local mode** all data is stored in **IndexedDB in your browser, on this device only**. Nothing is sent
anywhere. Clearing the browser's site data for the page deletes it, and another browser or device does not see it.
(In [server mode](#server-mode) the plan is on the server instead, and backups work as described there.)

- **Settings → Export backup** saves all activities and their completions, categories, people, your templates and
  settings in one JSON file. Export one regularly and keep it somewhere safe.
- **Settings → Import backup** replaces all data in this browser with a backup. The file is validated completely
  first (types, lengths, dates, colours and every reference between activities, categories and people); a damaged
  file is refused with the place of the problem, and nothing changes.
- A backup is also the way to move the plan to another browser or computer.

### Offline use

From version 0.9.0, **local mode** works without a network connection after the first visit. The browser keeps a copy of
the application's files (a service worker, `sw.js`), so the page opens also when the network or the web server is away
and after the browser has been closed. The plan can be viewed and changed, and PDF, iCalendar and backup files are made as usual.

- **What it needs:** one visit with a connection, over **HTTPS** or on `localhost`. Browsers allow no offline copy on
  other plain `http://` addresses; there an open page goes on working, but it cannot be opened again without the server.
- **New versions** come by themselves when the page is opened with a connection. An open page is never changed or
  reloaded in the middle of work, and a version that did not arrive as a whole is not taken into use. Your plan
  and settings are not touched.
- **What is stored:** only the application's own files. The plan is in IndexedDB as before, and clearing the site's data
  in the browser deletes both, so export a backup regularly.
- **Server mode does not work offline.** Nothing shared is stored in the browser: without the server the page says that
  the server cannot be reached, and never shows the shared plan or an empty local plan instead.

## Sample files

The [samples](samples) folder contains files made with the sample data (**Settings → Load sample data**), with the
date set to 14 April 2027:

- [annual-plan-en.pdf](samples/annual-plan-en.pdf) and [annual-plan-fi.pdf](samples/annual-plan-fi.pdf): PDF exports in English and Finnish.
- [annual-plan-en.ics](samples/annual-plan-en.ics) and [annual-plan-fi.ics](samples/annual-plan-fi.ics): iCalendar exports.
- [backup-en.json](samples/backup-en.json): a backup that you can import to see the same plan.

The people in the sample data are invented.

## Server mode

In server mode the container is the application's own server: it keeps **one shared plan for the organisation** in
a SQLite database, signs people in with **single sign-on** and checks every change against the person's **role**.
It is meant for [Business Suite](https://github.com/JSP-IT/jsp-business-suite), which sets up Keycloak, the
host names and the settings below for you, but works with any OpenID Connect provider that can put client roles
in its tokens.

Server mode is on when `OIDC_ISSUER` is set. Without it nothing changes: the image, the release archives and any
static host run the local mode described above. The browser asks the server which mode it runs in
(`GET /api/config`); on a static host the build's own file `api/config` answers local mode (a host without it
answers 404, which also means local mode).

### What changes for the people who use it

- **Sign-in:** there is no password and no sign-in form. Opening the application goes straight to single sign-on
  and back to the page asked for, so a person who is already signed in to the suite gets in without a click. After
  signing out, a page with a "You have signed out." notice and a sign-in button is shown instead.
- **One shared plan:** activities and their completions, categories, people and own templates are stored on the
  server and shared by everyone. Changes are saved a moment after they are made, as in local mode, and the
  header shows when they are saved. Coming back to the tab shows what others have changed meanwhile.
- **Personal settings:** the language, the theme and the number of upcoming days are each person's own and stay in
  their browser. With `SUITE_URL`, the language is the one the person has chosen in Business Suite, and a
  choice in the calendar's settings changes it in the whole suite.
- **Conflicts:** when two people change the same activity at the same time, the second save is refused and that
  person sees "Someone else changed this; showing the latest version." with the other person's change.
- **Failures:** when the server cannot be reached, unsaved changes stay on the page and are saved again shortly.
  When the session has ended, a banner asks the person to sign in again in a new tab; the waiting changes are
  saved when they come back.
- With `SUITE_URL`, the header starts with a link back to the suite dashboard, **← Business Suite** (on
  narrow screens on a row of its own). At the other end are the signed-in person, their role and a **Sign out** button. Signing out also
  ends the single sign-on session. The other way round, signing out of the suite or of another app of it ends the
  calendar's session in that browser too, when the provider is [set up](#running-it) to tell the calendar.
  An open page then asks to sign in again.
- **Other apps' deadlines:** with `SUITE_AGENDA_URLS`, the calendar can show the deadlines, meetings, bookings and
  tasks of the suite's other apps on top of the plan. See [Other apps' deadlines](#other-apps-deadlines).
- **Notifications and messages of the suite:** with `SUITE_URL`, a bell in the header shows the
  person's unread notifications, and the suite administrators' messages appear under the header. See
  [Notifications and messages in the suite](#notifications-and-messages-in-the-suite).
- **Send as a task:** with `SUITE_TASK_URLS`, an editor can send an occurrence of an activity as a task to Business
  Checklists or to an onboarding in Employee Onboarding, and sees how the task is doing. See
  [Sending activities as tasks](#sending-activities-as-tasks).

### Roles

The role comes from the provider at every sign-in: the claim `resource_access.<client id>.roles` (Keycloak's client
roles) holds `viewer`, `editor` or `admin`; with several, the most privileged one counts. A person without any of
them gets a "You do not have access to this app" page and no session.

| | Viewer | Editor | Admin |
|---|:-:|:-:|:-:|
| See the plan in every view, filter it, export PDF and iCalendar files | ✓ | ✓ | ✓ |
| Export a backup of the shared plan | ✓ | ✓ | ✓ |
| Add, change and delete activities, mark them done, apply and save templates | | ✓ | ✓ |
| Change the categories and people, load the sample data | | ✓ | ✓ |
| Import a backup that replaces the shared plan, clear the shared plan | | | ✓ |

The server enforces the roles on every request; the browser only hides or disables what the role may not do.
Viewers see the plan read-only with the note "You can view; ask your administrator for edit rights."

### Running it

Register the application at the provider as a confidential client (in the suite this is done for you):

- client id `business-calendar` (or set `OIDC_CLIENT_ID`);
- redirect URI `PUBLIC_URL/auth/oidc/callback` and post-logout redirect URI `PUBLIC_URL/`;
- the authorization code flow with PKCE (`S256`) and the scopes `openid profile email`;
- client roles `viewer`, `editor` and `admin` in `resource_access.<client id>.roles`;
- for signing out everywhere at once, the back-channel logout URL `<address>/auth/oidc/backchannel-logout` with the
  session id included (in Keycloak, **Backchannel logout session required**), where `<address>` is one at which the
  provider reaches this app: `PUBLIC_URL`, or an internal address such as `http://calendar:8080`.

Then run the image with the settings, a volume for `/data` and HTTPS in front of it:

```yaml
services:
  calendar:
    image: ghcr.io/jsp-it/business-calendar:0.7
    environment:
      PUBLIC_URL: https://calendar.example.com
      OIDC_ISSUER: https://auth.example.com/realms/jsp-suite
      OIDC_CLIENT_SECRET_FILE: /run/secrets/calendar_oidc_secret
      OIDC_PROVIDER_NAME: Business Suite
      SUITE_URL: https://example.com
      # Optional: the dashboard's address inside your network, for the bell and messages (default: SUITE_URL).
      SUITE_INTERNAL_URL: http://portal.example.com
      # Optional: the other apps whose deadlines the calendar shows (their addresses inside your network).
      SUITE_AGENDA_URLS: http://checklists.example.com,http://meetings.example.com
      # Optional: the other apps an editor can send an activity to as a task.
      SUITE_TASK_URLS: http://checklists.example.com,http://onboarding.example.com
      TRUST_PROXY: "true"
      TZ: Europe/Helsinki
    secrets:
      - calendar_oidc_secret
    volumes:
      - calendar-data:/data
    read_only: true
    tmpfs:
      - /tmp
    security_opt:
      - no-new-privileges:true
    cap_drop:
      - ALL
    restart: unless-stopped
secrets:
  calendar_oidc_secret:
    file: ./secrets/calendar_oidc_secret
volumes:
  calendar-data:
```

Server mode refuses to start, with a message that names what is missing, when `PUBLIC_URL` or the client secret
is not set. The database is created on the first start, and the first editor or administrator to open the empty
plan fills it with the seven example categories, as in local mode.

| Setting | Default | Meaning |
|---|---|---|
| `OIDC_ISSUER` | – | Single sign-on provider, for example `https://auth.example.com/realms/jsp-suite`. Turns server mode on. |
| `ISOLATED_MODE` | `false` | **From version 0.8.0.** `true` makes sure that the server makes no outbound connections: it serves local mode, and with `OIDC_ISSUER` it refuses to start and tells why. Any other value than `true` or `false` stops the start too. |
| `PUBLIC_URL` | – | The application's public address, for example `https://calendar.example.com`. Required in server mode: the sign-in addresses and the links on the suite dashboard are built from it. |
| `OIDC_CLIENT_ID` | `business-calendar` | The application's client id at the provider. |
| `OIDC_CLIENT_SECRET` | – | The client secret, or `OIDC_CLIENT_SECRET_FILE`: a file that holds it. |
| `OIDC_PROVIDER_NAME` | – | Name on the sign-in button, for example `Business Suite`. |
| `SUITE_URL` | – | Address of the Business Suite dashboard, linked from the header. With single sign-on it also turns on the suite bar (the bell and the administrators' messages). |
| `SUITE_INTERNAL_URL` | `SUITE_URL` | The dashboard's address as the calendar's server reaches it, for the suite bar (the suite's compose sets `http://portal:8080`). `http://` or `https://`; an invalid address stops the start with a message. |
| `SUITE_AGENDA_URLS` | – | Comma-separated base addresses (`http://` or `https://`) of the other suite apps whose deadlines the calendar shows, as the calendar's server reaches them. Empty or unset hides the layer; it is off without single sign-on. An invalid address stops the start with a message. See [Other apps' deadlines](#other-apps-deadlines). |
| `SUITE_TASK_URLS` | – | Comma-separated base addresses (`http://` or `https://`) of the other suite apps an editor can send an activity to as a task, as the calendar's server reaches them. Empty or unset hides the "Send as a task" button; it is off without single sign-on. An invalid address stops the start with a message. See [Sending activities as tasks](#sending-activities-as-tasks). |
| `DATABASE_PATH` | `/data/business-calendar.db` | SQLite database file of the shared plan. |
| `COOKIE_SECURE` | `true` when `PUBLIC_URL` is `https://` | Mark the cookies `Secure`. |
| `TRUST_PROXY` | `false` | Trust `X-Forwarded-*` headers from a reverse proxy. |
| `SESSION_IDLE_MINUTES` | `480` | Sign out after this much inactivity. |
| `SESSION_MAX_HOURS` | `168` | Maximum session length. |
| `TZ` | `UTC` in the image | Time zone that decides what "today" is for the suite dashboard's numbers, and the days of the other apps' deadlines. |
| `HOST`, `PORT` | `0.0.0.0`, `8080` | Address and port to listen on. |
| `LOG_LEVEL` | `info` | `fatal`, `error`, `warn`, `info`, `debug`. |

### Backups and moving a plan to the server

- **Settings → Export backup** downloads the shared plan in the same backup format as local mode, for every role.
- **Settings → Import a backup (replaces the shared data)** is for administrators. It replaces the whole shared
  plan of everyone, after the same complete validation as in local mode, in one transaction: a damaged file changes
  nothing.
- **To move a plan from a browser to the server**, export a backup in local mode and import it as an administrator
  in server mode. Personal settings in the file are not imported.
- In server mode a backup also holds the links of occurrences [sent as tasks](#sending-activities-as-tasks)
  (`suiteTasks`), and importing it restores them; a backup without them clears them. Local mode keeps no such links.
- Back up the `/data` volume as well, for example by copying the database file while the container is stopped.

With [several organizations](#several-organizations-on-one-server), the folder `/data/<name>` has the database of one
organization. To restore only one, take its file out of the folder of the organizations, wait until its address answers 404,
copy its data back and return the file. The folder of the files needs a backup too.

### Business Suite dashboard

The suite's dashboard asks the application, with the signed-in person's access token, for:

- **Numbers** (`GET /api/suite/summary`): overdue activities that are not done (up to a year back), activities due
  today, activities in the next 7 days, and all activities this year. Each links to the calendar. What is overdue
  comes from the same rule as the calendar's **Needs attention** list.
- **The day's feed** (`GET /api/suite/feed?date=YYYY-MM-DD&tz=<time zone>`): the activities planned on the day
  (all day, with the category and the responsible person), and the activities marked done during the day, up to now.
  What is not done yet is highlighted (`warning`) today, and overdue (`danger`) on an earlier day.
- **The agenda** (`GET /api/suite/agenda?from=YYYY-MM-DD&to=YYYY-MM-DD&tz=<time zone>`): the feed's planned
  activities for every day of a range of at most 92 days, repeats included, sorted by day (at most 500). An
  activity on a day has the same id as in that day's feed (`activity:<id>:<date>`), so the suite can merge them.
  An activity that is not done stays on its day as overdue, whether it is marked as a deadline or not, so the dashboard's
  Today lists as many overdue activities as the number says. Today asks for 84 days back; the number and the calendar go
  back a year.

`scope=all`, which the dashboard's Today adds to the agenda, changes nothing, because everyone sees the whole plan.
`mine` is `true` when the activity's responsible person has the [email address](#using-the-application) the person signs in
with, in any letter case. Names are never compared. The dashboard's **Only my tasks** shows these activities; an activity
whose responsible person has no address in the plan is nobody's own.

Every role may see them. See the suite's
[integration contract](https://github.com/JSP-IT/jsp-business-suite/blob/main/docs/integration.md).

**Demo data** (`/api/suite/demo`): the suite has a button for administrators that fills every application with
example data and removes it again.

- `POST /api/suite/demo?tz=<time zone>` (admin) adds the annual plan of an invented small company in the language of
  `Accept-Language`: 24 activities (one-off and monthly or yearly, deadlines, done and overdue ones, some today and
  in the coming days, one marked done earlier today), four invented people, and the person who pressed the button
  as the responsible person of a share of them, with their own email address, so that these are their own in Today
  (a real person in the plan with that address is used as they are). It uses the plan's own categories and adds only the default
  categories that are missing. An earlier demo is replaced, so there is always one set.
- `DELETE /api/suite/demo` (admin) removes the demo data and nothing else. A real activity for a demo person keeps
  no responsible person, and real activities and template items in a demo category move to the first real
  category, as when they are deleted in the app.
- `GET /api/suite/demo` (every role) tells whether demo data is there: `{"demo": {"present": true, "items": 34}}`.

Every record the demo adds is marked as demo data in the database, so removing it never depends on names or
content. The invented people are names in the plan only: they have no email address, are no users and cannot sign in.

### Moving to another suite installation

Business Suite moves all its apps' data from one installation to another (for example from a hosted suite to
the organisation's own server) with one export and one import, which the suite's dashboard runs for every app. The
calendar takes part with the shared plan and its users; see the
[suite's README](https://github.com/JSP-IT/jsp-business-suite#readme). In local mode there is nothing on the server
to move: use a backup file instead.

- `GET /api/suite/export` (admin) gives the export document: the whole own plan, without demo data and without
  anything about sign-in (no subjects, roles or sessions). An own activity of a demo person has no responsible
  person in it, and records in a demo category are in the first real category, as after removing the demo.
- `GET /api/suite/import` (admin) tells whether the calendar can take an import: `empty` is true when it has no own
  people, activities or templates (categories, users and demo data do not count), `blocking` counts what it has,
  `demo` tells whether demo data is there and `importedFrom` is the id of the export imported last.
- `POST /api/suite/import` (admin) with `{"contract": 1, "exportId": "<uuid>", "document": {...}, "urlRewrites": [...]}`
  (up to 64 MB) imports a document into an empty calendar in one transaction: it refuses a calendar that is not
  empty (409 `not_empty` with the counts), an unknown format or a newer version (400 `unsupported_format`) and any
  invalid value or broken reference (400 `invalid_document` with the place in `detail`) before anything is written.
  It removes the demo data as `DELETE /api/suite/demo` does, replaces the categories, and stores every record with
  its own id, so links to them keep working. The only addresses of other apps the calendar stores are those of the
  [tasks it sent](#sending-activities-as-tasks); `urlRewrites` changes them (the longest matching `from` prefix
  wins). It sends nothing to anyone.
- **People** are matched by email address, without regard to case: the administrator who runs the import, and
  anyone who has already signed in, keep their user. Everyone else gets a user with that email address and name,
  deactivated if they were, with the lowest role (viewer) and no sign-in: single sign-on links them at their first
  sign-in, by their verified email address, and gives them their role.

The export document's `data` is the [backup format](#backups-and-moving-a-plan-to-the-server) without the personal
settings, and every record also names the users who created and last changed it:

```json
{
  "contract": 1,
  "app": "business-calendar",
  "format": "business-calendar-suite-export",
  "formatVersion": 1,
  "appVersion": "0.9.1",
  "exportedAt": "2026-12-08T10:15:00.000Z",
  "users": [{ "ref": "u1", "email": "maija@example.com", "name": "Maija Virtanen", "active": true, "prefs": {} }],
  "data": {
    "format": "business-calendar-backup",
    "version": 1,
    "categories": [{ "id": "finance", "name": "Financial administration", "color": "#2563eb", "createdBy": "u1", "updatedBy": "u1" }],
    "persons": [{ "id": "p1", "name": "Aino Virtanen", "createdBy": "u1", "updatedBy": "u1" }],
    "activities": [{ "id": "vat", "title": "VAT return", "...": "as in a backup", "createdBy": "u1", "updatedBy": null }],
    "templates": [],
    "suiteTasks": []
  },
  "counts": { "categories": 1, "persons": 1, "activities": 1, "templates": 0 }
}
```

- `users`: every user of the calendar, with a `ref` (`u` and the local id) that `createdBy` and `updatedBy` use,
  the email address in lower case, the name and whether the user is active. `prefs` is always empty: the personal
  settings stay in each browser. `createdBy` and `updatedBy` are `null` when nobody is known.
- The records are in the order they were stored, which is the order the app shows them in; the same plan always
  gives the same document apart from `exportedAt`. Their versions are not exported: imported records start again
  at version 1.
- `suiteTasks`: the links of the own activities' occurrences [sent as tasks](#sending-activities-as-tasks), as in a
  backup, each with `sentBy`, the `ref` of the user who sent it (or `null`).
- `counts` gives the number of records of each kind. The import validates `data` with the same code as a backup
  import, so anything a backup may not hold is refused.

### Other apps' deadlines

With `SUITE_AGENDA_URLS`, the calendar shows what is due in the other apps of Business Suite (checklists,
meetings, bookings, contract and document deadlines, onboarding tasks and the like) as a layer on top of the plan.
The suite sets the addresses of all its apps that have a server; the calendar leaves out an address that points to
itself.

- **For everyone with a role:** the switch **Other apps' deadlines** next to the filters is on by default, and each
  person's choice is remembered in their browser.
- **Every view:** on the wheel the items are hollow squares in a band around the year, one per day; in the year and
  quarter views they are listed under each month's activities; in the month view they are outlined chips with the
  app's initials. Each opens its title, details, time and app, with a link to the item in its own app (in a new
  tab). Only the range on the screen is asked, after the plan is drawn, so the plan never waits for the layer.
- **Read-only:** the items are never saved in the plan, never edited here, and are not part of backups, the PDF or
  the iCalendar export. They follow the person's rights in each app: an app where the person has no role, or an
  older version without an agenda, is left out without a word.
- **When something fails:** an app that cannot be reached is named in a small note ("Not reachable right now:
  Meeting Minutes."), and the others are still shown. When the person's sign-in has to be renewed, a note links to
  single sign-on, which returns to the same page.

How it works: the browser asks the calendar's own server (`GET /api/suite-layer?from=YYYY-MM-DD&to=YYYY-MM-DD`, at
most 400 days). The server asks every app's `GET /api/suite/agenda` in parallel, in parts of at most 92 days, with
the signed-in person's **own access token**; each app applies the person's role there. No service accounts or
shared secrets are involved: Keycloak puts every app the person has a role in into the token's audience. Each call
has 5 seconds, and redirects are not followed; an app that cannot be reached is not asked for the other parts. The answers are checked as untrusted input (contract version 1,
types, lengths; only `http`/`https` links) and kept for at most a minute per session and range.

**The person's tokens:** at sign-in, the access token, the refresh token and the access token's expiry are kept in
the person's session on the server, sealed with AES-256-GCM under a key derived from the client secret. They are
never sent to the browser and never logged, and they are deleted with the session at sign-out or when it ends. An
access token that expires within 30 seconds is refreshed at the provider's token endpoint (with the client id and
secret) before a call; parallel calls of one session wait for one refresh. A session from before version 0.4.0, or
one whose refresh is refused, gets the "sign in again" note. Without `SUITE_AGENDA_URLS` and `SUITE_URL` no tokens
are kept.

The answer to the browser:

```json
{
  "items": [
    {
      "app": "meeting-minutes",
      "appName": "Meeting Minutes",
      "id": "meeting:12",
      "kind": "agenda",
      "date": "2026-12-10",
      "time": "2026-12-10T10:00:00+02:00",
      "end": "2026-12-10T11:00:00+02:00",
      "allDay": false,
      "title": "Weekly team meeting",
      "detail": "Meeting room 2",
      "tone": "neutral",
      "url": "https://meetings.example.com/meetings/12"
    }
  ],
  "sources": [{ "app": "meeting-minutes", "appName": "Meeting Minutes", "state": "ok" }],
  "signIn": false
}
```

- `items`: the apps' agenda items with `app` and `appName`, and `date`, the day in the calendar's time zone (`TZ`);
  `time` and `end` are given in that zone too. De-duplicated by app and id, sorted by time, at most 5000. `url` is
  `null` when the app gave no `http(s)` address. `appName` comes from a built-in table of the JSP-IT apps, else it
  is the app's id.
- `sources`: one per app, with `state` `ok`, `forbidden` (403: no role there), `unsupported` (404 or 405: a version
  without the agenda) or `unavailable` (any other answer, a timeout, a network error, an answer that is not a
  contract 1 agenda, or 401). An app that has not answered yet is named by its host.
- `signIn`: `true` when the person has to sign in again: there is no token, its refresh failed, or an app refused
  the token (401).

### Sending activities as tasks

With `SUITE_TASK_URLS`, an editor can hand one occurrence of an activity (the VAT return of 12 June, say) to the
place where the work is followed: a checklist in Business Checklists, or an onboarding in Employee Onboarding. The
suite sets the addresses of the apps that take tasks. Without the setting, without single sign-on, in local mode
and for viewers there is no button, and the calendar works as before.

- **Sending:** the activity's dialog has a **Send as a task** button. It lists, per app, the checklists or
  onboardings the person may add a task to there; the person picks one and presses **Send**. The task gets the
  activity's title, its description, the occurrence's date as the due date, and a link back to the occurrence in the
  calendar. When the activity's responsible person has the same name as exactly one user of the calendar, that
  user's email address is given as the assignee; otherwise there is none. The email address of a person in the
  plan is not used for this.
- **What the calendar shows:** under the occurrence, "Sent as a task to Business Checklists: VAT return" with a link
  to the task (in a new tab), its status (open, done on a date, or cancelled), and when and by whom it was sent.
- **Done there, done here:** when the task is done in the other app, the occurrence is marked done in the calendar,
  once, with the time it was done there. Someone who opens the occurrence again afterwards keeps it open. A cancelled
  task only shows its status.
- **Sending again** to the same app gives back the same task: nothing is duplicated, even after a failure in between.
  Another app gets a task of its own.
- **When something fails:** if the other app cannot be reached, refuses the person, or the checklist is gone, the
  dialog says so, nothing is recorded and the person can try again later. When the person's sign-in has to be
  renewed, the dialog links to single sign-on. An app that is not reachable is named in the dialog, and the others
  can still be used.
- **Kept with the plan:** the links are in server-mode backups and in the [export](#moving-to-another-suite-installation)
  for moving to another installation. Deleting an activity deletes its links (the tasks stay in the other app).

How it works: the browser asks the calendar's own server, which calls the other apps' task endpoints of the suite's
integration contract with the signed-in person's **own access token** (kept and refreshed as
[described above](#other-apps-deadlines)), 5 seconds per call, without following redirects, and checks their answers
as untrusted input. `GET /api/suite/tasks/targets` lists where a task can go, and `POST /api/suite/tasks` creates it
with the `Idempotency-Key` `business-calendar:activity:<activity id>:<date>:<app>` (a long activity id is replaced by
`x` and 15 characters of its SHA-256 so that the key fits in 80 characters). The status is asked with
`GET /api/suite/tasks?ids=` (50 at a time) when an editor opens the calendar or comes back to its tab, at most once a
minute, and only for tasks that are not yet done or cancelled; each task is asked about at most once a minute. The
link in the task opens the occurrence's activity in the calendar (`#/activity/<id>/<date>`).

### Notifications and messages in the suite

With `SUITE_URL` and single sign-on, the header has a **bell**. It links
to the dashboard's notification panel and shows the number of the person's unread notifications from all the apps
of the suite (`99+` above 99); screen readers hear it as "Notifications, 3 unread". When the number grows while the
page is open, a polite announcement says so. The suite administrators' **messages** (a service break, a new
practice) appear as banners under the header, as "Notice" or "Warning" with an optional "Read more" link and a
**Dismiss** button; a dismissed message goes away in every app of the suite.

How it works: after the page has appeared, the browser asks the calendar's own server (`GET /api/suite-bar`, with
the session cookie; at most 3 seconds), and again every five minutes while the tab is visible. The server asks the
dashboard's `GET /api/suite-bar` with the signed-in person's own access token, kept and refreshed as described above,
at `SUITE_INTERNAL_URL` (the dashboard's address inside the suite's network, default `SUITE_URL`). Each call has 3
seconds, and redirects are not followed. The answer is checked as untrusted input (contract version 1, a
non-negative count, at most 10 messages with an id, `info` or `warning`, 1 to 500 characters of text and an
`http`/`https` link or none; the panel's address only under `SUITE_URL`) and kept for a minute per session.
`POST /api/suite-bar/messages/{id}/dismiss` (with the session cookie and the `X-Requested-With` header) forwards a
dismissal to the dashboard and always answers 204.

The suite has one **language** for a person. The dashboard's links to `/auth/oidc/login` have `lang=fi` or `lang=en`: the
calendar sends it to the sign-in service as `ui_locales`, and the first page is already in it. The bar's answer has the
language too, and an open page changes to it in place. When the person changes the language in the calendar's
settings, `PUT /api/suite-bar/language` tells it to the dashboard with the person's own token; if that fails, the
calendar still changes. The language is only ever saved in the person's own browser, never in the shared plan.

When there is no bar (no `SUITE_URL`, a session without tokens, a refused refresh, or the dashboard refused, was
too slow or answered something else), `GET /api/suite-bar` answers 204: no bell and no banners, and the link back
to the suite stays as it is. The person is never asked to sign in for the bar. Both routes are rate limited per
client address.

The calendar has no notifications of its own for the suite's bell: the people responsible for activities are
people in the plan, not users who sign in, and their optional email address only tells whose activities are whose in
Today. `GET /api/suite/notifications`
answers 404, which the dashboard reads as "no notifications".

### API

The browser uses a small JSON API. Every change needs the session cookie and the header
`X-Requested-With: business-calendar`; answers are never cached. The suite endpoints take the provider's bearer
access token instead of the cookie and need no such header.

| Request | Role | Purpose |
|---|---|---|
| `GET /api/config` | – | The mode, and in server mode the provider name, the suite address, whether the layer of other apps' deadlines is on and whether activities can be sent as tasks |
| `GET /api/auth/status`, `POST /api/auth/logout` | – | The signed-in person; signing out |
| `GET /auth/oidc/login?next=<path>&lang=<fi or en>`, `GET /auth/oidc/callback` | – | Single sign-on |
| `POST /auth/oidc/backchannel-logout` with `logout_token` | the provider's signed logout token | Ends the sessions of that sign-in (OpenID Connect Back-Channel Logout) |
| `GET /api/data` | viewer | The whole plan, with the version of every record |
| `PUT /api/<kind>/<id>` with `{data, version}` | editor | Saves a category, person, activity or template; 409 with the current record when someone else changed it first |
| `DELETE /api/<kind>/<id>` | editor | Deletes one |
| `GET /api/backup`, `POST /api/backup` | viewer, admin | Exports or imports a backup |
| `GET /api/suite-layer?from=&to=` | viewer | Other apps' deadlines for the range shown (with `SUITE_AGENDA_URLS` only) |
| `GET /api/suite-tasks/targets` | editor | Where an occurrence can be sent as a task, per app (with `SUITE_TASK_URLS` only) |
| `POST /api/activities/<id>/suite-task` with `{date, app, target}` | editor | Sends an occurrence as a task; `{state, task}`, where `state` is `ok`, `sign_in`, `forbidden`, `unsupported`, `unavailable`, `not_found` or `unknown_app` |
| `POST /api/suite-tasks/status` | editor | Asks the other apps how the sent tasks are doing; `{signIn, changed}` |
| `GET /api/suite-bar`, `POST /api/suite-bar/messages/<id>/dismiss`, `PUT /api/suite-bar/language` with `{language}` | viewer | The suite bar: the bell's count and the administrators' messages (204 when there is none); dismissing a message; telling the suite the language the person chose |
| `GET /api/suite/summary`, `GET /api/suite/feed`, `GET /api/suite/agenda` | viewer (bearer token) | The suite dashboard and agenda |
| `GET /api/suite/demo`, `POST /api/suite/demo`, `DELETE /api/suite/demo` | viewer, admin, admin (bearer token) | Whether demo data is there; adding and removing it |
| `GET /api/suite/export`, `GET /api/suite/import`, `POST /api/suite/import` | admin (bearer token) | Moving the plan to another suite installation |
| `GET /healthz` | – | Health check |

## Deployment

In local mode the application is a static site: `npm run build` (or a release archive) produces `index.html`, an
`assets` folder, `favicon.svg` and the service worker `sw.js`. It uses relative paths and hash-based addresses (`#/templates`), so it works from any
folder or subpath and needs no rewrite rules. Serve it over **HTTPS**; browsers keep IndexedDB data per origin
(scheme, host and port), so keep the same address once people use it.

**Docker:** the image runs a small Node.js server as an unprivileged user, with the same security headers as
[nginx.conf](nginx.conf) and a health check at `/healthz`. Without configuration it serves the site in local mode and
stores nothing; the same image runs [server mode](#server-mode) when it is configured.

```bash
docker compose up -d --build            # http://localhost:8080
docker build -t business-calendar . && docker run -d -p 8080:8080 --read-only --tmpfs /tmp business-calendar
```

**nginx:** copy the files to the web root and use the headers from [nginx.conf](nginx.conf) (it is also in the
release archives), in particular the Content-Security-Policy:

```nginx
add_header Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" always;
```

**Caddy:**

```caddyfile
calendar.example.com {
    root * /srv/business-calendar
    file_server
    header Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
    header X-Content-Type-Options nosniff
    header Referrer-Policy no-referrer
}
```

**GitHub Pages or any static host:** publish the contents of `dist/`. Static hosts that cannot set headers work too:
from version 0.8.0 `index.html` carries the same Content-Security-Policy itself. Only `frame-ancestors`, which stops other
sites from showing the app in a frame, needs the header.

**The service worker** (`sw.js`, for [offline use](#offline-use)) needs no settings of its own: the policy above allows it,
and browsers check it for a new version on every visit. If your server sends a `Cache-Control` header, send `no-cache`
for `index.html` and `sw.js`, as [nginx.conf](nginx.conf) and the Docker image do.

**On one computer without a web server:** run `npx vite preview` after `npm run build`, or any local static file server.
Opening `index.html` directly from the file system does not work, because browsers do not load JavaScript modules
from `file://` addresses.

## Development

Requirements: Node.js 24 or later.

```bash
npm ci
npm run dev          # development server with hot reload (local mode)
npm run lint         # ESLint for the web client and the server
npm run typecheck    # TypeScript check of the server
npm test             # Vitest: the web client's tests, then the server's
npm run build        # static site in dist/
npm run build:server # compiled server in server/dist
npm run test:e2e     # builds, then tests in Chromium (Playwright): local mode connects nowhere, and works offline
npm start            # the server: serves dist/ on http://127.0.0.1:8080, in server mode when OIDC_ISSUER is set
npm run licenses     # licence check of production dependencies
```

The browser test needs Chromium once: `npx playwright install chromium`. With `E2E_CHANNEL=chrome` it uses an installed
Chrome instead.

To try server mode in development, build the client, then start the server with `OIDC_ISSUER`, `PUBLIC_URL` and
`OIDC_CLIENT_SECRET` pointing at a provider of your own (for example a Keycloak in a container); `npm run
dev:server` restarts the server on changes. The database is created in `server/data/`.

Project layout:

| Path | Contents |
|---|---|
| `src/domain` | Dates, repeats, filters, wheel geometry, default categories, templates and sample data |
| `src/io` | iCalendar export and JSON backups |
| `src/export` | PDF export |
| `src/storage` | IndexedDB database, the server mode's remote database and API calls, and the application state |
| `src/session.js` | The mode, the signed-in person and their role |
| `src/components`, `src/pages` | Vue user interface |
| `src/i18n` | Finnish and English texts |
| `src/suite-layer.js` | The layer of other apps' deadlines in the browser |
| `src/suite-bar.js` | The suite bar in the browser: the bell and the administrators' messages |
| `server/src` | Server (TypeScript, Fastify, `node:sqlite`): settings, single sign-on, sessions and the person's provider tokens, the data API, backups, the suite endpoints (summary, feed, agenda, demo data, export and import), the layer of other apps' deadlines and the suite bar. It validates every change with the backup import code of `src/io` and counts repeats with `src/domain` |
| `server/test` | Server tests, with a stand-in OpenID Connect provider, stand-in suite apps and a stand-in dashboard |
| `e2e` | Browser test of local mode: goes through the app and checks every request |
| `scripts/screenshots.mjs` | Recreates the README screenshots and the sample files |

## Security

See [SECURITY.md](SECURITY.md) for how to report vulnerabilities and how the application handles your data.

## License

[MIT](LICENSE). The licences of the dependencies were reviewed before release; see
[docs/dependency-licenses.md](docs/dependency-licenses.md).
