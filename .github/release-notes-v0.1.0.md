First release of Business Calendar: plan the business year on an interactive annual planning wheel, with recurring activities, responsible people, deadlines and completion tracking. There is no server, account or external service; your plan stays in your own browser.

## Highlights

- **Annual planning wheel:** months, quarters and one ring per category, with every activity at its date. Deadlines are diamonds, done activities hollow, overdue ones outlined in red, and a line shows today. Months, quarters and activities open with a click or the keyboard.
- **Year, quarter and month views** of the same plan, with previous, next and today navigation.
- **Activities and deadlines** with a category, responsible person and description, repeating every month or every year with an optional end date.
- **Completion tracking** for each occurrence and progress for each view.
- **Needs attention:** overdue activities and those due in the next 30 days (configurable).
- **Filters** by category, responsible person and status, for every view and export.
- **Categories with your own colours**, starting with financial administration, human resources, marketing, sales, maintenance, quality management and business development.
- **Templates:** a ready-made annual plan for a small business (39 activities), monthly routines, and your own templates saved from any year.
- **PDF export** of the wheel and the activities month by month, and **iCalendar export** for Outlook, Google Calendar and Apple Calendar with the repeats as recurrence rules.
- **JSON backups** of all data, validated completely before importing.
- **Finnish and English**, light and dark themes, desktop and phone layouts, and sample data to get started.

## Security

- No server, accounts, telemetry or external services; data is stored only in the browser's IndexedDB.
- Strict Content-Security-Policy in the Docker image and the example web server configuration; no raw HTML anywhere.
- Backups are validated field by field with size and count limits, and iCalendar text is escaped as RFC 5545 requires.

## Getting started

- Docker: `docker compose up -d --build`, then open http://localhost:8080.
- Static hosting: download `business-calendar-v0.1.0.zip`, verify it with `SHA256SUMS` and copy its contents to any web server. The included `nginx.conf` shows the recommended security headers.
- On the first start, apply the **Small business annual cycle** template or choose **Settings → Load sample data**.

## Assets

- `business-calendar-v0.1.0.zip` and `business-calendar-v0.1.0.tar.gz`: the built static site with the license, documentation and `nginx.conf`.
- `SHA256SUMS`: checksums of the archives.
