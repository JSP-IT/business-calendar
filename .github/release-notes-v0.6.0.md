Business Calendar in server mode now takes part in the suite bar of JSP-IT Business Suite: a bell with the person's unread notifications from all the apps of the suite, and the suite administrators' messages under the header. Nothing appears outside the suite, and local mode is unchanged.

## Added

- **Bell** next to the link back to the suite: the number of the person's unread notifications (`99+` above 99), linking to the dashboard's notification panel. Screen readers hear "Notifications, 3 unread", and a polite announcement tells when the number grows while the page is open.
- **Administrators' messages** as banners under the header, as "Notice" or "Warning", with an optional "Read more" link and a "Dismiss" button. A dismissed message goes away in every app of the suite.
- **How it works:** the browser asks the calendar's own server (`GET /api/suite-bar`) after the page has appeared and every five minutes while the tab is visible. The server asks the dashboard with the signed-in person's own access token, at most 3 seconds per call, checks the answer as untrusted input and keeps it for a minute per session. Both routes are rate limited per client address.
- **New optional setting** `SUITE_INTERNAL_URL`: the dashboard's address as the calendar's server reaches it (the suite's compose sets `http://portal:8080`). Without it, `SUITE_URL` is used.
- Finnish and English, light and dark theme, usable with the keyboard and a screen reader.

## Changed

- The person's tokens are now kept, sealed, in their server-side session whenever single sign-on is on and `SUITE_URL` is set, so the bar works without `SUITE_AGENDA_URLS`. They still never reach the browser and are deleted at sign-out.
- The calendar has no notifications of its own for the bell: the people responsible for activities are names in the plan, not users who sign in. The dashboard reads the missing notifications endpoint as "no notifications".

## Update

Pull the new image and restart the container. In the suite, set `SUITE_INTERNAL_URL` to the dashboard's internal address (the suite's compose does this). Sessions from before this version have no tokens if `SUITE_AGENDA_URLS` was not set: the bell appears after the next sign-in.

The image (`ghcr.io/jsp-it/business-calendar:0.6.0`, also `:0.6`) is built for `linux/amd64` and `linux/arm64`. The static site archives below work as before on any static host (always in local mode); check them with `sha256sum -c SHA256SUMS --ignore-missing`.
