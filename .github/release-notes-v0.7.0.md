Business Calendar in server mode can now send an occurrence of an activity as a task to Business Checklists or to an onboarding in Employee Onboarding, and shows how the task is doing. Nothing changes without the new setting, and local mode is unchanged.

## Added

- **Send as a task:** the activity dialog has a **Send as a task** button for editors. It lists, per app, the checklists or onboardings the person may add a task to; the task gets the activity's title and description, the occurrence's date as its due date and a link back to the occurrence in the calendar.
- **The status shown back:** under the occurrence, "Sent as a task to Business Checklists: VAT return" with a link to the task, its status (open, done on a date, or cancelled) and who sent it and when. The status is asked when an editor opens the calendar or returns to its tab, each task at most once a minute.
- **Done there, done here:** when the task is done in the other app, the occurrence is marked done in the calendar once, with the time it was done there. A cancelled task only shows its status.
- **No duplicates:** sending again to the same app gives back the same task (`Idempotency-Key` `business-calendar:activity:<activity id>:<date>:<app>`).
- **When something fails:** if the other app cannot be reached, refuses the person or the checklist is gone, the dialog says so, nothing is recorded and the person can try again. A renewed sign-in is asked for with a link.
- **Kept with the plan:** server-mode backups and the suite export keep the task links, and the suite import's `urlRewrites` change their addresses. Deleting an activity deletes its links.
- **New optional setting** `SUITE_TASK_URLS`: the addresses of the apps that take tasks, inside your network (the suite's compose sets them). Without it, without single sign-on or for viewers there is no button.
- **How it works:** the browser asks only the calendar's own server, which calls the other apps' task endpoints with the signed-in person's own access token, 5 seconds per call, without following redirects, and checks their answers as untrusted input.
- Finnish and English, light and dark theme, usable with the keyboard and a screen reader.

## Changed

- The person's tokens are now also kept, sealed, in their server-side session when only `SUITE_TASK_URLS` is set. They still never reach the browser and are deleted at sign-out.

## Update

Pull the new image and restart the container. The database gets a place for the task links automatically at start. In the suite, set `SUITE_TASK_URLS` to the internal addresses of Business Checklists and Employee Onboarding (the suite's compose does this).

The image (`ghcr.io/jsp-it/business-calendar:0.7.0`, also `:0.7`) is built for `linux/amd64` and `linux/arm64`. The static site archives below work as before on any static host (always in local mode); check them with `sha256sum -c SHA256SUMS --ignore-missing`.
