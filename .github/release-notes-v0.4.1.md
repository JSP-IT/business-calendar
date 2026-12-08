Clearer Finnish: the JSP-IT Business Suite dashboard's number says "Erääntyy 7 päivän sisällä", as in the other apps, and the screen reader text of the other apps' markers on the planning wheel reads "Muista sovelluksista 10.6.2027, kohteita 2" (before, one item was read as "1 kohdetta").

Nothing else changes: no new settings and no database changes. Pull the new image and restart the container.

Use `ghcr.io/jsp-it/business-calendar:0.4.1` (or `:0.4`), built for `linux/amd64` and `linux/arm64`. Check the downloads with `sha256sum -c SHA256SUMS --ignore-missing`.
