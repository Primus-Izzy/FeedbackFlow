# Changelog

## 1.1.0 - 2026-12-08

Compared with the original 1.0.0 release.

### Fixed

- Adding feedback used `setTimeout`, which does not exist in Apps Script: the row was written but the sidebar reported an error and sentiment was never set. Sentiment is now scored before the row is written, in the same write.
- The dashboard crashed as soon as feedback existed, because dates were sent to the sidebar as `Date` objects (which arrive as `null`). Dates now arrive as text in the spreadsheet's time zone.
- "Recent Feedback" listed the oldest items instead of the newest.
- Date filters were read in UTC and the end date excluded its own day.
- The average sentiment ignored neutral items.
- Numeric cells stopped categorization, filters and tag listing.
- Keyword categorization matched parts of words ("happy" counted as *app*).
- Text starting with `=`, `+`, `-` or `@` (typed, imported from a form, or copied into theme examples, reports, responses and assignees) could become a formula; it is now always stored as text.
- Google Form import: public links failed, every import duplicated all responses, imported items got the import time instead of the response time, and each response was written and re-analyzed separately.
- The report type selector was ignored, and generating a report with no feedback failed with a technical error.
- Status updates accepted the header row and any status.
- Unescaped names, feedback text, categories and messages in the sidebar; tabs relied on the global `event` object; a font and an icon that do not exist.
- Simultaneous entries, scoring runs and status changes could overwrite each other (now protected with `LockService`).
- Sentiment scores and labels were written as one block that assumed the two columns sit next to each other, which overwrote any column placed between them; they are now written one column at a time.
- Report, theme and NPS sheets let Sheets turn dates, percentages and month names into dates or numbers, so the chosen time zone and date format were lost; they are stored as text.
- Date inputs pushed the 300 px sidebar wider than the screen.
- The chosen time zone could not be reset to the spreadsheet's own, and a name that is not a time zone at all was accepted.
- Reading (opening the sidebar, the Analyze tab, theme and NPS column lists) created an empty *Feedback Data* sheet as a side effect.

### Added

- Lexicon sentiment scoring with a weight for each of 354 English terms, negation, intensifiers and downtoners, contrast after "but", ALL-CAPS, exclamation marks and emoji. Text it cannot read (nothing matched, or written in another script) is labelled *No Signal*, never Neutral, and the sidebar, About dialog and generated sheets describe the method honestly.
- Explain a score: the words behind any result, with their weights, negation and scaling, from the Analyze tab and from every item in the dashboard list.
- Theme clustering by keyword frequency (menu item and Analyze tab), written to *Feedback Themes*, with the sentiment mix and examples of each theme.
- Net Promoter Score from a 0-10 column you choose (menu item and Analyze tab), written to *NPS Summary*; columns on another scale are refused rather than rescaled.
- Time zone, date format and minimum theme support settings for the timestamps on generated sheets, stored per spreadsheet.
- Confirmation before a theme or NPS sheet that already holds data is replaced.
- Status dropdown on each dashboard item and a status filter.
- Sentiment Trends (weekly or monthly), Category Breakdown and Detailed Analysis reports, each written to a new sheet with insights and recommendations, plus a preview in the sidebar.
- Complete analysis results: counts, sentiment, coverage, 30-day trend (improving, stable, declining) and top categories.
- Customer ID field in manual entry; respondent email and first/last name questions in form imports.
- Priority and Status dropdowns and a frozen header row in the *Feedback Data* sheet.
- Friendly messages for an empty or damaged feedback sheet, invalid emails and invalid dates.
- `onInstall`, a V8 manifest with the narrowest scopes, unit tests, a browser flow test, README, TESTING.md and Marketplace listing data.

### Changed

- Sentiment, categories and imports are written in batches instead of cell by cell.
- Reading the dashboard no longer creates the *Feedback Data* sheet; it is created when the first feedback is added or imported.
- Report sheets are named with the local date and time and open automatically; the Generate Report menu item reports the name of the new sheet.
- The manifest time zone is `Etc/UTC`; every date shown or written uses the spreadsheet's time zone (or the zone chosen in settings).

### Removed

- The unused `setWidth` call on the sidebar.

## 1.0.0

- Original release.
