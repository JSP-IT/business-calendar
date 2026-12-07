# Changelog

All notable changes to this project are documented in this file. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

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

[Unreleased]: https://github.com/JSP-IT/business-calendar/compare/v0.1.2...HEAD
[0.1.2]: https://github.com/JSP-IT/business-calendar/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/JSP-IT/business-calendar/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/JSP-IT/business-calendar/releases/tag/v0.1.0
