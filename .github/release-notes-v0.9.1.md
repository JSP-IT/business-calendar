Business Calendar 0.9.1 names only the apps of Business Suite that really do not answer. If you use the app without the suite, you do not need this version.

## Fixed

- When one or two apps of Business Suite were stopped, the calendar told that many others could not be reached either. Now only those that are stopped are named, and an app that does not answer is asked once and not for every part of the year.

## Upgrading

Take a backup first, as before every update. Then pull the new image and restart the container, or replace the application. No database changes and no new settings.

Business Suite 0.21.0 uses this version, and so does 0.20.0 after `docker compose pull && docker compose up -d`.



See the [changelog](https://github.com/JSP-IT/business-calendar/blob/main/CHANGELOG.md) for details.
