Business Calendar 0.8.0 fits Business Suite 0.19.0: one language and one sign-out in the whole suite, the same link back in every header, and a more complete **Today** on the dashboard. Without the suite the app works as before, and it can also be isolated from all networks.

## Added

- Signing out of Business Suite, or of any app of it, now ends the session in this app too, so that nobody stays signed in on a shared computer. The single sign-on provider has to be set up to tell the app; see the README.
- `ISOLATED_MODE=true` for the container and the Node.js server: they make no connections to other servers. The app works in local mode as before, and if single sign-on (`OIDC_ISSUER`) is set as well, the server does not start and tells why, so that nobody opens connections by mistake.
- People in the plan can have an email address (optional, in the settings). With it, the activities a person is responsible for are their own in Business Suite, so the dashboard's Today shows them with **Only my tasks**. No email is sent, and the address stays in the plan, its backups and the suite's export package. Older backups work as before. The suite's example data has the address of the person who adds it.

## Changed

- The link back to Business Suite is now always the first item of the header, as in the suite's other apps, and always says **Business Suite**. On narrow screens it is on a thin row of its own above the app's name. The app's other texts call the suite Business Suite too, in both languages.
- In Finnish, the calendar and the other apps of Business Suite are called by their Finnish names everywhere, as here *Vuosikello*, also in the other apps' deadlines and in sent tasks. Earlier the names were partly in English.
- In the calendar, the names of Staff Manager and Timesheet no longer have *JSP-* in front of them.
- The page itself now carries the Content-Security-Policy, which lets it connect only to the address it came from. The protection holds also on web hosts that cannot send headers. A new test in a real browser goes through local mode and checks that nothing is sent anywhere.
- The README tells which operating modes there are, what works when a connection is missing, and what is exchanged with the other JSP-IT applications.

## Fixed

- The app follows the language chosen in Business Suite: it opens in that language and stays in it. Changing the language in the app's settings changes it in the whole suite.
- The pages, the templates among them, no longer scroll sideways on narrow phones, and the header fits at every width.
- The dashboard's Today in Business Suite now lists every overdue activity that the card's number counts (up to 84 days back). Before, an overdue activity was listed only if it was marked as a deadline. Activities that are due today and not done are highlighted in the same way.

## Upgrading

Take a backup first, as before every update. Then pull the new image and restart the container, or replace the application. The database is updated by itself at the start. `ISOLATED_MODE` is a new, optional setting; without it nothing changes.

Business Suite 0.19.0 uses this version. Update there the whole suite and run its `upgrade.sh`, which makes signing out reach every app; an older suite stays with version 0.7.

The image (`ghcr.io/jsp-it/business-calendar:0.8.0`, also `:0.8`) is built for `linux/amd64` and `linux/arm64`. The static site archives below work on any static host (always in local mode); check them with `sha256sum -c SHA256SUMS --ignore-missing`.
