Updates libraries; no visible changes. Worth installing to stay current, but not urgent.

## Changed

- Web client: @lucide/vue 1.89.0 (icons).
- Server: jose 6.3.1 (signed sign-in tokens; key resolver inputs are now isolated).
- Development tools: Vite 8.4.2.

## Update

Pull the new image and restart the container. Nothing else changes: no new settings and no database changes.

The image (`ghcr.io/jsp-it/business-calendar:0.7.2`, also `:0.7`) is built for `linux/amd64` and `linux/arm64`. The static site archives below work as before on any static host (always in local mode); check them with `sha256sum -c SHA256SUMS --ignore-missing`.
