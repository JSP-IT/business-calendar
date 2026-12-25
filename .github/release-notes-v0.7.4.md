Business Calendar 0.7.4 shows the new apps of JSP-IT Business Suite by their names. Updating is worth it if you use the suite with JSP-StaffManager or JSP-Timesheet; otherwise it can wait.

## Changed

- The new apps of JSP-IT Business Suite are shown by their names, JSP-StaffManager and JSP-Timesheet, and not by their ids.
- Libraries: fastify 5.12.10 (the server) and @lucide/vue 1.94.0 (the icons).
- Development and test tools: Vite 8.4.4, ESLint 10.17.0, jsdom 31.3.0 and typescript-eslint 8.76.0. They are not part of the application.

## Upgrading

Pull the new image and restart the container, or replace the application. No new settings and no database changes. JSP-IT Business Suite uses the image tag `:0.7`, so `docker compose pull && docker compose up -d` there brings this version.

The image (`ghcr.io/jsp-it/business-calendar:0.7.4`, also `:0.7`) is built for `linux/amd64` and `linux/arm64`. The static site archives below work on any static host (always in local mode); check them with `sha256sum -c SHA256SUMS --ignore-missing`.
