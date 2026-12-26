Business Calendar 0.7.5 brings the example data of JSP-IT Business Suite in step with the other apps. If you do not use the example data, you do not need this version.

## Changed

- The example data that JSP-IT Business Suite adds is now about one example company in every app, with the same people, rooms and customers.

## Upgrading

Pull the new image and restart the container, or replace the application. No new settings and no database changes. JSP-IT Business Suite uses the image tag `:0.7`, so `docker compose pull && docker compose up -d` there brings this version.

The image (`ghcr.io/jsp-it/business-calendar:0.7.5`, also `:0.7`) is built for `linux/amd64` and `linux/arm64`. The static site archives below work on any static host (always in local mode); check them with `sha256sum -c SHA256SUMS --ignore-missing`.
