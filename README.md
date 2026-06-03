# Better Filters for Gmail

Version: `0.1.0-beta.1`

Release date: May 30, 2026

Better Filters for Gmail is a Google Workspace Gmail add-on built with Apps Script. It helps create, review, export, import, and safely merge address-based Gmail filters from inside Gmail.

## Current Functionality

- View sender and recipient filters grouped by Gmail label.
- Use Gmail label colors as visual accents in the dashboard when available.
- Open an email and create filters from the sender or recipient addresses.
- Choose an existing Gmail label or create a new label during filter setup.
- Create filters that apply a label and skip the main Inbox.
- Optionally apply a new filter to up to 100 existing matching messages.
- Export Gmail filters to a JSON file in Google Drive.
- Import filters from exported JSON, creating missing user labels by name.
- Create one merged sender or recipient filter for a label group.
- Safely merge simple address filters in bulk after confirmation, with before/after Drive exports and verification.

## Project Files

- `AppsScript/`: Apps Script source files and manifest.
- `AppsScript/appsscript.json`: Apps Script manifest, Gmail add-on configuration, OAuth scopes, and advanced Gmail service.
- `AppsScript/Code.js`: Add-on entrypoints and action handlers.
- `AppsScript/Cards.js`: Gmail CardService UI.
- `AppsScript/GmailApi.js`: Gmail API, GmailApp, Drive export, import, and merge helpers.
- `AppsScript/Helpers.js`: Pure helper functions for parsing, grouping, summaries, and merge safety checks.
- `AppsScript/Utils.js`: Event parsing and shared response helpers.
- `test/`: Local Node tests, mocked Gmail API sandbox, and test `package.json`.

## Apps Script Setup

1. Create a new Apps Script project.
2. Copy the `.js` files from `AppsScript/` into Apps Script as script files. Apps Script may show them as `.gs`; the contents can stay the same.
3. Enable **Show "appsscript.json" manifest file in editor** in Apps Script project settings.
4. Replace the manifest with `AppsScript/appsscript.json`.
5. Enable the Gmail advanced service in Apps Script.
6. Enable the Gmail API in the linked Google Cloud project.
7. Create a test deployment as a Google Workspace add-on.
8. Install the test deployment in Gmail and authorize the requested Gmail and Drive scopes.

## Local Checks

Run:

```sh
cd test
npm test
```

The local suite covers address parsing, filter grouping, JSON import/export paths, merge safety logic, and a mocked Gmail API sandbox. Gmail UI behavior and real OAuth permissions still need to be verified with an Apps Script test deployment.

## Manual Verification

Use a non-primary Gmail account or a dedicated test account.

1. Note the current filters in Gmail settings.
2. Install the test deployment.
3. Open Gmail and confirm the dashboard lists filters grouped by label.
4. Open a test email and create a sender filter.
5. Create a recipient filter with a new label.
6. Confirm new filters are added without deleting existing filters.
7. Test optional backfill on disposable messages.
8. Open `Tools`, export filters, and confirm a JSON file appears in Drive.
9. Import that JSON in a test account and confirm filters are recreated.
10. Use `Merge senders` or `Merge recipients` from a label detail card.
11. Use `Merge all` only in a test mailbox first and confirm before/after exports are created.

## Safety Notes

Gmail filters cannot be updated in place through the Gmail API. Merge workflows create new filters and remove covered originals only after verification. Complex filters with extra criteria or actions are skipped. Export files are created in the user's Google Drive.
