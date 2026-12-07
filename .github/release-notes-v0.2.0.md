Business Calendar can now be shared by a whole organisation. The new, optional server mode keeps one plan on your own server, signs people in with single sign-on and lets their role decide who views and who edits. Without configuration nothing changes: the plan stays in each browser, as before.

## Server mode

- **One shared plan:** activities and their completions, categories, people and templates are stored in SQLite on the server and shared by everyone. Changes are saved a moment after they are made, and others' changes appear when you come back to the tab.
- **Single sign-on only:** people sign in through OpenID Connect (Keycloak in JSP Business Suite). There are no passwords; signing out also ends the single sign-on session.
- **Roles:** viewers see the plan read-only and can export it, editors change it, and admins can also import a backup that replaces the shared plan. The server checks the role on every request.
- **Safe saving:** when two people change the same activity, the second change is refused and the latest version is shown. If the server cannot be reached or the session ends, unsaved changes are kept and saved later.
- **JSP Business Suite dashboard:** the numbers of overdue activities, activities due today, in the next 7 days and this year, and a feed of the day's planned and completed activities.
- **Moving to the server:** export a backup in the browser and import it as an administrator.

Server mode is switched on with `OIDC_ISSUER` together with `PUBLIC_URL` and the client secret; it refuses to start without them. The README has the settings, a compose example and how to register the app at the provider.

## Changed

- The container image now runs a small Node.js server on `node:24-alpine` instead of nginx, as an unprivileged user. In local mode it serves the site with the same security headers and stores nothing. The health check is `/healthz`, and the image declares a `/data` volume for server mode.

## Update

Pull the new image and restart the container; it runs in local mode until server mode is configured. JSP Business Suite moves to this version, with server mode and single sign-on set up, in its next release.

The image (`ghcr.io/jsp-it/business-calendar:0.2.0`, also `:0.2`) is built for `linux/amd64` and `linux/arm64`. The static site archives below work as before on any static host (always in local mode); check them with `sha256sum -c SHA256SUMS --ignore-missing`.
