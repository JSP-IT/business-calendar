# Contributing

Thank you for helping to improve Business Calendar. Bug reports, translations, templates, documentation and code
are all welcome.

## Reporting issues

- Search the existing issues first.
- For bugs, describe what you did, what you expected and what happened, and include the version, browser and
  operating system. If a backup does not import or an export looks wrong, attach a small file that shows the
  problem, with any real names and business data removed.
- Report security problems privately as described in [SECURITY.md](SECURITY.md), not in public issues.

## Development setup

Requirements: Node.js 24 or later and npm.

```bash
npm ci
npm run dev    # http://localhost:5173
```

## Before you open a pull request

```bash
npm run lint
npm test
npm run build
```

CI runs the same steps, plus a dependency licence check, `npm audit`, a check that the build has no inline scripts
or styles, and a Docker smoke test.

## Guidelines

- **Small, focused pull requests** with a clear description of the change and why it is needed.
- **Tests:** add or update tests with every behaviour change. Date, repeat, wheel, iCalendar, backup and storage
  changes need unit tests in `test/`; user interface changes need a test in `test/app.test.js` when they change a
  workflow.
- **Dates:** activities happen on whole days. Keep dates as `YYYY-MM-DD` strings and use the functions in
  `src/domain/dates.js`; do not use `Date` objects for calendar arithmetic.
- **Repeats:** the application (`src/domain/recurrence.js`) and the iCalendar export (`src/io/ics.js`) must agree.
  A change to one needs the same change and a test in the other.
- **Data model:** a change to stored data needs a backup format version, a migration in `src/storage/db.js` and
  validation in `src/io/backup.js`.
- **Security:** never insert raw HTML (ESLint refuses `v-html` and `innerHTML`), never add inline scripts or styles
  (the Content-Security-Policy refuses them), and do not add network requests: the application must work without
  any server or external service.
- **Translations:** every text is in `src/i18n/en.js` and `src/i18n/fi.js`; a test checks that both have the same
  keys and that every key used in the code exists.
- **Accessibility:** controls need visible labels or `aria-label`s, keyboard access and visible focus. Every part of
  the planning wheel that can be clicked must also be reachable with the keyboard and have a text label.
- **Dependencies:** only add a dependency when it is clearly needed. Its licence must be on the allow list in
  `scripts/check-licenses.mjs`.
- **Screenshots:** when the user interface changes visibly, update them with `scripts/screenshots.mjs`.

## Commit messages

Use the imperative mood and explain why, for example “Move month-end repeats to the last day of the month”.

## License

By contributing you agree that your contributions are licensed under the [MIT License](LICENSE).
