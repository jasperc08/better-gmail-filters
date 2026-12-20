# Better Filters for Gmail

![release](https://img.shields.io/badge/release-v0.1.0-blue?style=flat&logo=github&logoColor=%23ffffff)

Development version: `0.2.0-dev.0`

Previous release (0.1.0): June 8, 2026

Better Filters for Gmail is a Google Workspace Gmail add-on built with Apps Script. It helps create, review, export, import, and safely merge sender and recipient Gmail filters from inside Gmail.

## Current Functionality

- View sender and recipient filter matches grouped by Gmail label, including email addresses, domain fragments, and text specifiers.
- Use Gmail label colors as visual accents in the dashboard when available.
- Open an email and create filters from the sender or recipient addresses.
- Choose an existing Gmail label or create a new label during filter setup.
- Apply a label, choose whether to skip the Inbox, and optionally bypass Spam for future matches.
- Optionally apply a new filter to up to 100 existing matching messages.
- Export Gmail filters to a JSON file in Google Drive.
- Import version 1 JSON exports, creating missing user labels by name and skipping exact matches. Unsupported entries, including removal of unmapped user labels, stop validation before writes. A Gmail error can leave completed changes in place. Retry with the same file to skip exact matches.
- Replace a label group's simple sender or recipient filters with one verified merged filter that preserves its Spam behavior.
- Safely merge simple address filters in bulk after confirmation, with temporary undo snapshots and verification.

## Personal defaults

Open **Tools → Preferences**, choose the match type, Inbox behavior, existing-mail option and Spam option, then select **Save preferences**. Until saved, filters start with Sender and Skip Inbox selected and both optional actions off. The add-on stores these four choices in Apps Script User Properties for your account.

New and Custom filter use your saved direction. Selecting a sender or recipient on a message starts with that direction. Change any option before creating a rule. These edits apply only to that rule. Saving preferences never edits existing filters.

With existing mail selected, Skip Inbox archives up to 100 matches. Keep in Inbox adds the label without moving messages, including those already archived. Never send to Spam applies only to future mail.

## Project Files

- `AppsScript/`: Apps Script source files and manifest.
- `AppsScript/appsscript.json`: Apps Script manifest, Gmail add-on configuration, OAuth scopes, and advanced Gmail service.
- `AppsScript/Code.gs`: Add-on entrypoints and action handlers.
- `AppsScript/Cards.gs`: Gmail CardService UI.
- `AppsScript/GmailApi.gs`: Gmail API, GmailApp, Drive export, import, and merge helpers.
- `AppsScript/Helpers.gs`: Pure helper functions for parsing, grouping, summaries, and merge safety checks.
- `AppsScript/Utils.gs`: Event parsing and shared response helpers.
- `test/`: Local Node tests, mocked Gmail API sandbox, and test `package.json`.

## Apps Script Setup

1. Create a new Apps Script project.
2. Copy the `.gs` files from `AppsScript/` into Apps Script as Apps Script files.
3. Enable **Show "appsscript.json" manifest file in editor** in Apps Script project settings.
4. Replace the manifest with `AppsScript/appsscript.json`.
5. Enable the Gmail advanced service in Apps Script.
6. Enable the Drive advanced service in Apps Script.
7. Enable the Gmail API and Drive API in the linked Google Cloud project.
8. Create a test deployment as a Google Workspace add-on.
9. Install the test deployment in Gmail and authorize the requested Gmail and Drive scopes.

## Local Checks

Run:

```sh
npm test
```

The local suite prints each named test case and a per-suite pass/fail summary. It covers:

- Email address parsing and Gmail search query generation.
- Sender/recipient specifier parsing, including names, domain fragments, and email addresses.
- Dashboard summaries, label colors, and filter grouping.
- Merge query construction, compatibility grouping, idempotency, and source-filter tracking.
- Gmail filter and label creation payloads.
- JSON export/import behavior.
- Existing-message backfill behavior.
- Safe merge verification, covered source-filter removal, rollback, and preservation of complex filters.
- Current-message address extraction.
- Guards against unsupported or unintended delete API calls.

The dashboard reads current filters on every load. When saving to an existing label, the same request uses one fresh label list for validation and the updated dashboard. The dashboard and create form share a per-user cache of label IDs, names, types and colors for up to five minutes. Reload bypasses the cache. Creating a label invalidates it. Imports and saves check live labels. If a label changes in Gmail, use Reload before reopening the form.

Above 15 groups, the dashboard sorts by label name and shows 15 groups per page. Previous and Next refresh the rules. Saving a filter opens the page containing its group. Tools still operates across the mailbox.

Gmail UI behavior and real OAuth permissions still need to be verified with an Apps Script test deployment.

## Manual Verification

Use a non-primary Gmail account or a dedicated test account.

1. Note the current filters in Gmail settings.
2. Install the test deployment.
3. Open Gmail and confirm the dashboard lists filters grouped by label. Check long label names and match counts on a narrow sidebar. Compare several runs of onHomepage and createFilterFromForm in Apps Script Executions against the same mailbox and actions on the previous version.
4. Open a test email and create a sender filter.
5. Create a recipient filter with a new label.
6. Confirm new filters are added without deleting existing filters.
7. Test optional backfill with zero, one and over 100 disposable matches. Verify the cap and both Inbox choices. Save defaults, override them on one filter, then reopen the form to check the defaults.
8. Open `Tools`, export filters, and confirm a JSON file appears in Drive.
9. Import that JSON in a test account and confirm filters are recreated. Repeat and verify no duplicate rules appear.
10. Use `Merge senders` or `Merge recipients` from a label detail card and confirm the covered source filters are removed.
11. Use `Merge all` only in a test mailbox first and confirm filters with different Spam behavior remain separate.

## Safety Notes

Gmail filters cannot be updated in place through the Gmail API. Merge workflows preserve the source filters' Spam behavior, keep filters with different Spam behavior separate, and remove covered originals only after verification. A temporary user-scoped cache snapshot supports best-effort undo without automatically creating Drive files. Complex filters with other extra criteria or actions are skipped. Manual export files are created in the user's Google Drive.


## License

MIT
