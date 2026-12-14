Fixes a console error on static hosts. Worth installing if you serve Business Calendar from the release archive or another static web server; nothing changes for the Docker image's server mode.

## Fixed

- A static host (the release archive, nginx) no longer answers the start-up mode check `GET /api/config` with 404, which browsers showed as an error in the console. The build now has its own `api/config` file that answers local mode; the Node server keeps answering the check itself.

## Changed

- The README screenshots now also come in Finnish (`docs/screenshots/fi/`).
- Development tools: jsdom 31.1.0 and @types/node 26.6.12.

## Update

Pull the new image and restart the container, or replace the static files with the new archive. Nothing else changes: no new settings and no database changes.

The image (`ghcr.io/jsp-it/business-calendar:0.7.3`, also `:0.7`) is built for `linux/amd64` and `linux/arm64`. The static site archives below work as before on any static host (always in local mode); check them with `sha256sum -c SHA256SUMS --ignore-missing`.
