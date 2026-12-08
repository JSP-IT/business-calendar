Business Calendar in server mode now gives JSP Business Suite two more things: an agenda of any range of days, the base for showing every app's deadlines in one calendar, and demo data that an administrator can add with one button and remove again. Local mode is unchanged.

## Added

- **Agenda for the suite:** `GET /api/suite/agenda?from=YYYY-MM-DD&to=YYYY-MM-DD&tz=<time zone>` lists the planned activities of every day of a range of up to 92 days, repeats included, sorted by day. Each item is the same as in the day's feed, with the same id, so the suite can merge them. Every role may read it.
- **Demo data for the suite:** `POST /api/suite/demo` adds the annual plan of an invented small company in Finnish or English: 24 activities (one-off and repeating, deadlines, overdue ones, some today and in the coming weeks, one done earlier today), four invented people, and the administrator who pressed the button as the responsible person of a share of them. It uses the plan's own categories and adds only the default ones that are missing. `DELETE /api/suite/demo` removes it again, and `GET /api/suite/demo` tells whether it is there. Adding and removing needs the admin role.
- **Real data stays as it is:** every demo record is marked in the database, and removing the demo deletes only marked records. A real activity for a demo person keeps no responsible person, and real activities in a demo category move to the first real category, as when they are deleted in the app. The invented people are no users and cannot sign in.

## Changed

- The ids of the feed's planned activities now name the day (`activity:<id>:<date>`), so a repeating activity has one id per occurrence, as in the agenda.

## Update

Pull the new image and restart the container. In server mode the database gets its demo mark automatically at start; nothing else changes.

The image (`ghcr.io/jsp-it/business-calendar:0.3.0`, also `:0.3`) is built for `linux/amd64` and `linux/arm64`. The static site archives below work as before on any static host (always in local mode); check them with `sha256sum -c SHA256SUMS --ignore-missing`.
