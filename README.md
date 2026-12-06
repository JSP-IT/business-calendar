# Business Calendar

[![CI](https://github.com/JSP-IT/business-calendar/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/JSP-IT/business-calendar/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/JSP-IT/business-calendar)](https://github.com/JSP-IT/business-calendar/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Plan the business year on an **annual planning wheel**. Business Calendar helps a small business keep track of the
things that come round every month and every year: tax and payroll deadlines, financial statements, campaigns,
reviews, maintenance and audits. Each activity has a **category** with its own colour, a **responsible person**, a
date and an optional **monthly or yearly repeat**. Mark each occurrence **done**, see what is **overdue** and what is
**coming up**, and look at the plan as a **wheel**, a **year**, a **quarter** or a **month**. Start from the
**ready-made annual plan** for a small business, save your own year as a **template**, and **export** the plan as a
**PDF** or an **iCalendar** file. The interface is in **Finnish and English**, with **light and dark themes**.

There is **no server, no account and no external service**: the application is a static web page, and your plan is
stored only in your own browser (IndexedDB).

![The annual planning wheel with upcoming deadlines](docs/screenshots/wheel.png)

## Contents

- [Features](#features)
- [Screenshots](#screenshots)
- [Quick start](#quick-start)
- [Using the application](#using-the-application)
- [Repeating activities](#repeating-activities)
- [Exports: PDF and iCalendar](#exports-pdf-and-icalendar)
- [Backups and where data is stored](#backups-and-where-data-is-stored)
- [Sample files](#sample-files)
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
docker run -d -p 8080:8080 --read-only --tmpfs /tmp ghcr.io/jsp-it/business-calendar:0.1
```

or, from a clone of this repository, `docker compose up -d --build`.

Open http://localhost:8080 (set `PORT=9000` to use another port).

**From a release:** download `business-calendar-v0.1.1.zip` from the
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

**Keyboard:** every part of the wheel is a button: Tab moves between the months, quarters and activities, and
Enter or Space opens them. The view tabs move with the arrow keys. Dialogs keep focus inside, and Escape closes
them.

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

All data is stored in **IndexedDB in your browser, on this device only**. Nothing is sent anywhere. Clearing the
browser's site data for the page deletes it, and another browser or device does not see it.

- **Settings → Export backup** saves all activities and their completions, categories, people, your templates and
  settings in one JSON file. Export one regularly and keep it somewhere safe.
- **Settings → Import backup** replaces all data in this browser with a backup. The file is validated completely
  first (types, lengths, dates, colours and every reference between activities, categories and people); a damaged
  file is refused with the place of the problem, and nothing changes.
- A backup is also the way to move the plan to another browser or computer.

## Sample files

The [samples](samples) folder contains files made with the sample data (**Settings → Load sample data**), with the
date set to 14 April 2027:

- [annual-plan-en.pdf](samples/annual-plan-en.pdf) and [annual-plan-fi.pdf](samples/annual-plan-fi.pdf): PDF exports in English and Finnish.
- [annual-plan-en.ics](samples/annual-plan-en.ics) and [annual-plan-fi.ics](samples/annual-plan-fi.ics): iCalendar exports.
- [backup-en.json](samples/backup-en.json): a backup that you can import to see the same plan.

The people in the sample data are invented.

## Deployment

The application is a static site: `npm run build` (or a release archive) produces `index.html`, an `assets`
folder and `favicon.svg`. It uses relative paths and hash-based addresses (`#/templates`), so it works from any
folder or subpath and needs no rewrite rules. Serve it over **HTTPS**; browsers keep IndexedDB data per origin
(scheme, host and port), so keep the same address once people use it.

**Docker** (unprivileged nginx with security headers, see [nginx.conf](nginx.conf)):

```bash
docker compose up -d --build            # http://localhost:8080
docker build -t business-calendar . && docker run -d -p 8080:8080 --read-only --tmpfs /tmp business-calendar
```

**nginx:** copy the files to the web root and use the headers from [nginx.conf](nginx.conf), in particular the
Content-Security-Policy:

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

**GitHub Pages or any static host:** publish the contents of `dist/`. Static hosts that cannot set headers still
work, without the extra protection of the Content-Security-Policy header.

**Offline use on one computer:** run `npx vite preview` after `npm run build`, or any local static file server.
Opening `index.html` directly from the file system does not work, because browsers do not load JavaScript modules
from `file://` addresses.

## Development

Requirements: Node.js 24 or later.

```bash
npm ci
npm run dev          # development server with hot reload
npm run lint         # ESLint
npm test             # Vitest: dates, repeats, wheel geometry, filters, iCalendar, backups, storage, PDF and UI tests
npm run build        # static site in dist/
npm run licenses     # licence check of production dependencies
```

Project layout:

| Path | Contents |
|---|---|
| `src/domain` | Dates, repeats, filters, wheel geometry, default categories, templates and sample data |
| `src/io` | iCalendar export and JSON backups |
| `src/export` | PDF export |
| `src/storage` | IndexedDB database and the application state |
| `src/components`, `src/pages` | Vue user interface |
| `src/i18n` | Finnish and English texts |
| `scripts/screenshots.mjs` | Recreates the README screenshots and the sample files |

## Security

See [SECURITY.md](SECURITY.md) for how to report vulnerabilities and how the application handles your data.

## License

[MIT](LICENSE). The licences of the dependencies were reviewed before release; see
[docs/dependency-licenses.md](docs/dependency-licenses.md).
