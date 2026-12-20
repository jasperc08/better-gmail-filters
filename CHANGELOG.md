# Changelog

All notable changes to Better Filters for Gmail will be documented here.

## Unreleased

- Moved Reload beside the group count so New filter and Tools fit on one row. Shortened the existing mail option in both forms.

## [0.2.0]

- Added Tools → Preferences with per-user defaults for direction, Inbox, existing mail and Spam. Each new rule can override all four choices.
- Cache display labels per user for five minutes. Reload bypasses the cache, and saving still validates against Gmail.
- Paginate dashboards above 15 groups and show the matching group page after filter creation.
- Reuse the current user label list during filter creation and reject missing or system labels before saving.
- Skip label reads for dashboards without labeled address matches. Combine the label and match count in one widget per group.
- Build dashboard rows without repeatedly copying the growing list of matches.
- Batch up to 100 matching message updates and reuse the filter list while viewing a group.
- Serialize merge, undo and import per account. Verify restored rules before removing replacements.
- Validate version 1 imports before writing, skip exact matches and report interrupted imports.
- Keep success notifications when reloading the dashboard fails.
- Simplified filter creation to one prefilled editable address field and clarified archiving and the 100-message backfill cap.
- Deduplicated recipient suggestions and clarified the breadth of recipient filters.
- Removed duplicate helpers, unnecessary dashboard deep copies, and obsolete export adapters.
- Skip already-consolidated filters during merges and reject ambiguous query forms that could broaden matching.
- Escape dynamic card text and safely handle label/specifier names matching JavaScript prototype properties.
- Added regression coverage for merge eligibility, export compatibility, label import, and card structure.

## [0.1.0] - 2026-06-08

### Added

- Gmail add-on dashboard for viewing sender and recipient filters grouped by label.
- Contextual Gmail message card for creating filters from sender and recipient addresses.
- Label creation and selection flow.
- Optional backfill for existing matching messages.
- JSON filter export/import helpers.
- Safe merge workflow for simple address filters.
- Gmail-native dashboard polish with label color accents and a Tools card.
- Optional "Never send matching mail to Spam" control during filter creation.
- Temporary user-scoped undo snapshots for merge operations.

### Changed

- Moved export, import, and bulk merge actions into the Tools card.
- Simplified dashboard summaries to reduce redundant sender/recipient counts.
- Merge and import preserve Spam behavior instead of adding "Never send it to Spam".
- Automatic merge exports were removed; Drive export remains a manual action.
- Drive authorization was narrowed from full Drive access to `drive.file`.
- Dashboard grouping now tracks the correct label ID for multi-label filters.

### Security

- Safe merge verifies replacement coverage before removing source filters.
- Merge logic skips complex filters and only removes covered originals after verification.
