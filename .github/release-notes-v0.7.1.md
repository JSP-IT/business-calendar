A small fix for the suite layer.

## Fixed

- The deadlines of Equipment Checkout, Handover Log and Cashflow Planner in the suite layer show the app's name instead of its id, or its address when the app does not answer.

## Update

Pull the new image and restart the container. Nothing else changes.

The image (`ghcr.io/jsp-it/business-calendar:0.7.1`, also `:0.7`) is built for `linux/amd64` and `linux/arm64`. The static site archives below work as before on any static host (always in local mode); check them with `sha256sum -c SHA256SUMS --ignore-missing`.
