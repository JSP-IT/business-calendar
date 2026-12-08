Business Calendar in server mode can now show the deadlines of the other JSP-IT Business Suite apps on the calendar: checklists, meetings, bookings, contract and document deadlines, onboarding tasks and the like, next to the organisation's own plan. Local mode is unchanged.

## Added

- **Other apps' deadlines:** with the new setting `SUITE_AGENDA_URLS` (the other apps' addresses inside your network), a switch **Other apps' deadlines** next to the filters shows their agenda items as a read-only layer. It is on by default and each person's choice is remembered in their browser.
- **In every view:** hollow squares in a band around the year on the wheel, a list under each month in the year and quarter views, and outlined chips with the app's initials in the month view. Each opens its title, details, time and app, with a link that opens the item in its own app in a new tab.
- **Fast and independent:** only the range on the screen is asked, after the plan is drawn. The apps are asked in parallel, each for at most 5 seconds; an app that cannot be reached is named in a small note and the others are still shown. Apps where the person has no role, and older versions without an agenda, are left out without a word.
- **Each person's own rights:** the calendar's server asks the apps with the signed-in person's own access token, so every app shows only what that person may see there. There are no service accounts or shared secrets between the apps.
- **Never part of the plan:** the items are not saved, edited, backed up or exported to PDF or iCalendar.
- `GET /api/suite-layer?from=YYYY-MM-DD&to=YYYY-MM-DD` for the web client, documented in the README.

## Security

- The person's access token, refresh token and its expiry are kept in their session on the server, sealed with a key derived from the client secret, and are never sent to the browser or logged. They are refreshed shortly before they expire and deleted with the session. When a refresh is refused, the layer asks the person to sign in again and links to single sign-on.
- Answers from the other apps are checked as untrusted input: shape, types and lengths, and only `http`/`https` links.

## Changed

- JSP Business Suite is now called JSP-IT Business Suite.

## Update

Pull the new image and restart the container. In server mode the database gets a place for the session tokens automatically at start. To show the other apps' deadlines, set `SUITE_AGENDA_URLS` (JSP-IT Business Suite does this for you); sessions from before this version see a note to sign in again once.

The image (`ghcr.io/jsp-it/business-calendar:0.4.0`, also `:0.4`) is built for `linux/amd64` and `linux/arm64`. The static site archives below work as before on any static host (always in local mode); check them with `sha256sum -c SHA256SUMS --ignore-missing`.
