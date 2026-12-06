# Security policy

## Reporting a vulnerability

Please **do not open a public issue** for security problems. Report them privately through GitHub's
[private vulnerability reporting](https://github.com/JSP-IT/business-calendar/security/advisories/new) for this
repository. Include the affected version, a description and, if possible, steps to reproduce.

We aim to acknowledge reports within 5 business days and will agree on a fix and disclosure timeline with you.

## Supported versions

| Version | Supported |
| --- | --- |
| 0.1.x | Yes |

## Scope

Of particular interest: cross-site scripting through activity, category, person or template text or backups;
injection into exported iCalendar files; files that make the application hang or crash the browser tab; and
anything that sends data off the device.

## How the application handles your data

- **No server, no accounts, no external services.** The application is a static web page. Activities, categories,
  people, templates and settings are stored only in the browser's IndexedDB on the user's device. The application
  makes no network requests apart from loading its own files.
- **Output:** all text is rendered through Vue templates, which escape it, and the PDF is drawn with pdf-lib as plain
  text. ESLint refuses raw HTML (`v-html`, `innerHTML`) in the source. A strict Content-Security-Policy (in
  [nginx.conf](nginx.conf) and the Docker image) allows scripts, styles, images and fonts only from the site itself,
  no plugins, no framing and no form submissions.
- **iCalendar export:** text values are escaped as RFC 5545 requires (backslashes, commas, semicolons and line
  breaks), so activity text cannot add properties or events to the file. Lines are folded without splitting
  characters.
- **Backups:** a backup is validated completely before it replaces anything: size (at most 20 MB), types, lengths,
  identifiers, colours, dates, enumerations, control characters, and every reference between activities,
  categories, people and templates. Unknown fields are dropped. The data is then written in one IndexedDB
  transaction, so a failed import changes nothing.
- **Limits:** text fields, the numbers of categories, people, activities, templates and completions are limited, so
  a crafted backup cannot make the application unusable.

## Deployment recommendations

- Serve the application over HTTPS with the headers from [nginx.conf](nginx.conf), in particular the
  Content-Security-Policy.
- Do not add analytics or other third-party scripts: they would be able to read the plan in the browser.
- Browser data is not encrypted by the application. On shared computers, use a separate browser profile, and
  remember that anyone who can use the browser profile can read the plan.

## Known limitations

- Data lives in one browser on one device. Clearing site data deletes it; users should export backups regularly.
- Backups and exports are plain files and are not encrypted.
- The standard PDF fonts cover Western European characters only; other characters are printed as “?”.
- PDFs are not tagged for accessibility.
