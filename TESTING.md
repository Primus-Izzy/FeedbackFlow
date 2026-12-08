# FeedbackFlow test report

Version 1.1.0, tested on 2026-12-08.

This version starts from the owner's August 2026 remediation of FeedbackFlow (lexicon sentiment, Explain a score, theme clustering, NPS, timestamp settings, No Signal label) and adds the fixes and features of an independent January review. Section "Bugs" says which problems the owner's version had already fixed and which were still present.

## How it was tested

| Layer | Command | What it covers |
|---|---|---|
| Static checks | `npm run check` (also run by `npm test`) | Syntax, sidebar to server wiring, menu handlers, Apps Script API usage typechecked against `@types/google-apps-script`, browser-only APIs on the server, add-on structure, manifest scopes, XSS heuristics. Result: 0 errors, 0 warnings. |
| Runtime smoke tests | `npm test` (`test/smoke.test.mjs`) | The code loads in the Apps Script mock, `onOpen` works in `AuthMode.NONE` and `FULL`, `onInstall` adds the menu, every menu item runs on a sample spreadsheet. |
| Unit tests | `npm test` (`test/feedbackflow.test.mjs`, 24 tests) | Core behaviour through the mock runtime (list below). |
| Browser click-through | `npm run test:ui` (`test-ui/ui.test.mjs`, 2 tests) | Renders the sidebar in headless Chromium with `google.script.run` wired to the real server code and clicks every visible button. |
| Browser flows | `npm run test:ui` (`test-ui/feedbackflow-flows.test.mjs`, 1 test) | The sidebar at 300 px with real data: dashboard, status change and filters, manual entry, complete analysis, Explain a score, themes, NPS, settings, all four reports, injected HTML and formulas, no horizontal scrolling. |
| The owner's checkers | `tools/*.js` of the owner's repository, run on the final `src/` | See "The owner's checkers" below. |

Final results:

```
npm test         # tests 39  # pass 39  # fail 0
npm run test:ui  # tests 3   # pass 3   # fail 0
npm run check    # FeedbackFlow: 0 error(s), 0 warning(s)
```

### Unit tests (`test/feedbackflow.test.mjs`)

1. Adding feedback creates the sheet (headers, frozen header row), stores the fields including Customer ID and scores sentiment in the same write.
2. Input validation (empty text, invalid email, unknown priority); text that looks like a formula is stored as text.
3. The lexicon scorer: negation, contrast ("good but slow"), case, punctuation; text it cannot read (unknown words, non-text values, empty, Japanese) is *No Signal* with a blank score.
4. Explain a score: per-term breakdown with negation, scaling and clause weight; empty text refused; method info.
5. Analyze Sentiment fills only rows without a label, keeps blank rows aligned, writes *No Signal* with a blank score and never rescores labelled rows.
6. Scores are written column by column: reordered and extra columns survive.
7. Empty feedback sheet, a missing sheet and a broken header row give friendly errors from every reader, and no reader creates a sheet.
8. Auto categorization matches whole words ("happy" is not "app", "guide" is not "ui") and keeps existing categories.
9. Dashboard data reaches the sidebar (no `Date` objects), newest first, with category/sentiment/status and inclusive date filters in the spreadsheet's time zone; numeric category and tag cells; the neutral 0 counts in the average; *No Signal* and unscored counts; reading does not create the sheet.
10. The dashboard lists the newest 25 of 30 items.
11. Google Form import maps fields (split first/last name, email question or respondent email), keeps response times, skips responses without feedback text and does not import the same responses twice.
12. A public form link is opened by URL; form answers that look like formulas stay text; an empty URL is refused.
13. The import menu item: Cancel changes nothing; OK imports and reports the result.
14. Status updates validate the row and the status, record the response with a date and keep assignee and response text from becoming formulas.
15. The Generate Report menu item writes a report sheet (unique name each time) without turning text into formulas.
16. Sentiment Trends (weekly buckets), Category Breakdown and Detailed Analysis tables including the *No signal* column; date filters; the sidebar receives a 10-row preview.
17. Report sheets stamp dates in the chosen time zone and date format and keep them as text.
18. Complete analysis fills sentiment and categories, returns the counts and compares the last 30 days with the previous 30.
19. Metadata: predefined and custom categories, unique sorted tags (numeric cell included), sources and statuses, without creating the sheet.
20. Theme clustering counts rows (a row saying a word twice counts once), reports row numbers, writes *Feedback Themes* and keeps example text that looks like a formula as text.
21. A populated *Feedback Themes* sheet is replaced only after the user says Yes; the menu item reports the result.
22. NPS: promoters/passives/detractors from a 0-10 column, unusable rows counted by reason, a 1-5 column refused, missing column and unknown column named, menu item.
23. Settings: invalid names rejected, a chosen zone kept per document, saving the spreadsheet's own zone removes the override.
24. The menu has every feature; the sidebar opens; About shows the version.

## The owner's version: what it had already fixed

Of the 24 bugs in our January review of the original code, the owner's version had already fixed **7**:

| # (ours) | Bug | Owner's fix |
|---|---|---|
| 1 | `setTimeout` in `addFeedback` (`Code.gs:118` in the original) | Removed; the row is scored by a second call (`analyzeFeedbackSentiment(row)`). Kept in spirit, but replaced by scoring before the write (see below). |
| 6 | Neutral rows re-analyzed | Uses the sentiment label to decide. Kept. |
| 9 | Per-cell writes in sentiment and categorization | Batched. Kept, but the sentiment block assumed adjacent columns (new bug N1). |
| 20 | Unescaped HTML in the sidebar | `escapeHtml` on every `innerHTML` site. Kept. |
| 21 | Tabs relied on the global `event` | `activateTab` by name. Kept. |
| 22 | Complete analysis results panel and `info` style | Results panel with counts and coverage. Kept; our 30-day trend was added to it. |
| 24 | Manifest, `createAddonMenu`, `onInstall` | Present. Kept; the manifest time zone `Africa/Lagos` became `Etc/UTC`. |

The owner's `README.md` and manifest scopes (`spreadsheets.currentonly`, `script.container.ui`, `forms`) are kept and are the narrowest the code needs (`forms` only for the form import).

## Bugs still present in the owner's version (fixed here)

Owner's file:line refer to `/gsheet/FeedbackFlow/Code.gs` and `Sidebar.html` as received.

| # (ours) | Owner's file:line | Symptom | Fix |
|---|---|---|---|
| 2 | `Code.gs:730-823` | `getFeedbackData` returned the rows' `Date` objects; `google.script.run` delivered `null` and the dashboard crashed as soon as any feedback existed (confirmed in the mock: `callFromClient('getFeedbackData')` returned `null`). | Plain client entries with dates as text in the spreadsheet's time zone. |
| 3 | `Sidebar.html:940` | "Recent Feedback" showed the first 10 rows, the oldest. | The server returns the newest 25; the list shows them. |
| 4 | `Code.gs:771-782` | Date filters parsed as UTC midnight: the end date excluded its own day (confirmed: a one-day filter returned 0 rows) and both were shifted by the time-zone offset. | Days parsed in the spreadsheet's zone, end date inclusive, start after end reported. |
| 5 | `Code.gs:808-811` | The average sentiment filtered out every score of 0 (confirmed: 0.5 and 0 averaged to 0.5). | Average over every row that has a score. |
| 7 | `Code.gs:754` | A numeric Category cell made the category filter fail with `entry.Category.toLowerCase is not a function` (confirmed). | Cells read as text. |
| 8 | `Code.gs:874` | Keyword matching used `includes` ("happy" matched *app*; confirmed: "I am happy with the guide" became *Product*). | Whole-word and phrase matching. |
| 10 | `Code.gs:1104-1110` (status/assignee/response), `1021-1085` (report sheet), `1593-1665` (themes sheet) | `addFeedback` sanitized its row, but `updateFeedbackStatus` (assignee and response), the report sheet (categories, insights) and the theme sheet (verbatim examples) wrote text starting with `=` as live formulas (all confirmed in the mock). | One helper for every write; generated sheets store all text as text. |
| 11 | `Code.gs:151` | The form ID was taken from the URL with a regex, so public links (`/forms/d/e/...`) opened the form "e" and failed. | `FormApp.openByUrl` for URLs (IDs still accepted) and a clear message. |
| 12 | `Code.gs:167-203` | Every import added all responses again (duplicates), stamped them with the import time, called `addFeedback` (and the whole-sheet scoring) once per response and counted rows even when writing failed. | Remembers the newest imported response per form, keeps response times, one batch write, accurate counts. |
| 13 | `Code.gs:901-927` (type never read) | The report type chosen in the sidebar was ignored. | Each type builds its own table in the report sheet and preview. |
| 14 | `Code.gs:950` | With no feedback `Object.entries(undefined)` threw "Cannot convert undefined or null to object" when generating a report (confirmed). | Friendly "No feedback found yet" / "No feedback matches the selected filters". |
| 15 | `Code.gs:1023` | Report sheet names used a UTC ISO timestamp (confirmed). | Spreadsheet or chosen time zone, unique names. |
| 16 | `Code.gs:1094-1118`, `Sidebar.html` (no caller) | `updateFeedbackStatus` accepted any row (including the header row) and any status (confirmed: header cell became "Banana"); nothing in the sidebar used it. | Validated, and the dashboard has a status dropdown and filter. |
| 17 | `Code.gs:1150` | Numeric tag cells made `split` fail and the metadata came back empty (confirmed). | Values converted to text. |
| 18 | `Code.gs:109-111`, `216-300`, `827-897`, `1094-1118` | No lock around "find last row, write row" or around read-modify-write of whole columns. | `LockService` around appends, scoring, categorizing and status changes. |
| 19 | `Code.gs:40` | `setWidth(380)` has no effect on sidebars (confirmed: the mock records 380). | Removed. |
| 23 | `Sidebar.html:8, 604` | The Google Sans font is not served by Google Fonts; the `forms` Material icon does not exist. | Roboto; `assignment` icon. |

## New bugs found in the owner's version

| # | Owner's file:line | Symptom | Fix |
|---|---|---|---|
| N1 | `Code.gs:256-295` | `analyzeFeedbackSentiment` read and wrote the score and label as one two-column block starting at the lower index, assuming the two columns are adjacent: with any other column between them (or after reordering) it overwrote that column's data. | Score, label and cell colours are written one column at a time. |
| N2 | `Code.gs:1593-1665, 1820-1850` | Theme and NPS sheets (and now the reports) wrote stamps such as `2026-12-08 10:15`, percentages and month names as plain strings; Sheets converts such strings to dates or numbers, so the chosen time zone and date format were not what the sheet showed. | All text in generated sheets is stored as text (`textCell_`). |
| N3 | `Code.gs:1339-1375` | A time zone saved once could never be removed (the sidebar field is pre-filled with the spreadsheet's zone, so the first Save pinned it); a name that is not a time zone was accepted when Apps Script falls back to GMT. | Saving an empty value or the spreadsheet's own zone removes the override; names must look like `Area/City` and the panel shows an example stamp. |
| N4 | `Code.gs:732, 829, 1127, 1431, 1660, 1693` | Opening the sidebar, the Analyze tab, theme clustering or NPS silently created an empty *Feedback Data* sheet. | Readers use `getFeedbackSheetIfExists_()`; the sheet is created when feedback is added or imported. |
| N5 | `Sidebar.html` (`.date-range`) | The date filter inputs pushed the 300 px sidebar wider than the screen (26 px of sideways scrolling). | `min-width: 0` on grid items and smaller date fields. |
| N6 | `Code.gs:1700` | NPS looked the column up by its raw header while the dropdown offered trimmed names, so a header with a trailing space could not be selected. | Headers trimmed for the lookup. |
| N7 | `Sidebar.html:1232-1233` | The list of NPS columns was read once per sidebar session, so a score column added later never appeared. | Read every time the Analyze tab opens. |

## Features ported from our version

- Status dropdown on each dashboard item, a status filter, a Clear button and `updateFeedbackStatus` with validation and a lock.
- Report types (Summary, Detailed Analysis, Sentiment Trends, Category Breakdown) with a preview table in the sidebar, adapted for the *No Signal* label.
- Complete analysis as one server call with the 30-day trend (the owner's coverage figure and method note are kept in the panel).
- Google Form import: URL/ID handling, field mapping (first/last name, respondent email, customer ID, category), response times, no duplicates.
- Customer ID in manual entry, Priority and Status dropdowns and a frozen header in *Feedback Data*, friendly errors for damaged sheets, reading without creating the sheet.
- Whole-word categorization keywords.

Nothing of the owner's was removed. Their sentiment scorer replaces our keyword counter (ours had a 40-word list); the report type tables use their *No Signal* label.

## Known limitations

- Sentiment is lexicon based and English only; it cannot read sarcasm, irony or jargon. Rows it cannot read are labelled *No Signal*.
- The category list is a fixed set of English keywords; categories you type yourself are kept and appear in the filters.
- Form import maps questions by their titles. A form with no feedback-like question title uses its longest paragraph answer (or a short answer of three or more words). You need edit access to the form. A response edited after it was imported is not imported again.
- NPS needs a column of 0-10 scores that you add to the *Feedback Data* sheet; form imports do not fill it.
- The dashboard lists the newest 25 matching items.

## The owner's checkers

Run on the final `src/` (copied to a scratch layout). `node X.js <root>` for `wiring`, `smoke`, `ux`, `xss`, `honesty`, `callgraph`, `scopes`, `apisig`; `node X.js <root> FeedbackFlow` for `run`, `idtest`, `crud`, `formula`, `injection`, `undo`, `finance`, `logic`, `tz`, `locale`, `silent`, `stub`, `dead`, `addon`, `blast`, `preview`.

| Checker | Result |
|---|---|
| wiring, smoke, ux, xss, honesty, scopes, apisig | no findings |
| run | 11 functions executed, 0 errors; setup twice loses nothing (no setup step exists) |
| idtest, undo, finance, logic, locale, blast, preview | not applicable (nothing exercised) |
| crud | `addFeedback` rejected an empty text (validation); nothing reports success without writing |
| formula, injection | 4 payloads stored as text, 0 live formulas |
| tz | 0 uses of the script time zone |
| silent, stub, addon | no findings |
| callgraph | first run reported `account()` and `order()` at the form-mapping regex (`account (id|number)`): a false positive on a regular expression; the regex now reads `account\s+(?:id|number)` and the checker is clean |
| dead | `sanitizeRowValues_` was unreachable after the generated sheets moved to `textRow_`; removed |

Where our checker and theirs disagree: none on this add-on. Their scope checker agrees with the manifest (`forms` is needed only by `FormApp`; no `GmailApp`, no restricted scope).

## Mock differences worked around in the tests

- The mock's `FormApp` returns forms without responses, so the import tests put a fake form (responses with timestamps, item titles and types, respondent email) into the sandbox.
- Strings starting with `=` in a test fixture become formulas, exactly as in Sheets; fixtures for "text that looks like a formula" use a leading apostrophe.
- The mock's `Utilities.formatDate` does not throw for an unknown time zone name. Real Apps Script may fall back to GMT silently (not verified), so the add-on checks the shape of the name and shows an example stamp; the test uses a name that fails the shape check.
- The Material Icons font cannot load in the offline browser test, so the 300 px overflow check gives icons their real 24 px box.

## Manual checklist (real Google Sheets)

1. Install FeedbackFlow (test deployment) in a new spreadsheet and open **Extensions > FeedbackFlow > Open Feedback Manager**. The dashboard shows zeros and "No feedback found", and no *Feedback Data* sheet has been created yet.
2. On **Collect > Manual Entry** add "The new design is great" with a High priority: a *Feedback Data* sheet appears with the row, a Positive label, a score between -1 and 1 and a green text cell.
3. Add "=1+1 is not good": the cell shows the text `=1+1 is not good` (not 2) and the label is Negative. Add a name starting with `=` and check the cell is text.
4. Add a comment in another language or with no known words (for example "ok ok ok"): the label is *No Signal* with an empty score, not Neutral.
5. Create a Google Form with "Name", "Email" and "Feedback" questions (and a public link), submit two responses, then import it from **Collect > Google Form** using the editor URL, then the public link. Import again: "no new responses". Check the imported rows keep the response time.
6. On the **Dashboard**, set a date range covering only today and click Apply; change one item's status to Resolved and check the sheet; filter by status; click Clear. Check the date fields fit in the 300 px sidebar.
7. On **Analyze**, run **Run Complete Analysis**: categories and labels are filled and the panel shows the trend. Open **Explain this score** for a comment with "not good" and for one with "but".
8. Cluster themes: *Feedback Themes* appears; run it again and check that you are asked before it is replaced; choose No and check nothing changed.
9. Add a column "NPS Score" with values 0-10 to the right of *Response Date*, reopen the Analyze tab, pick it and calculate NPS. Then pick a column of 1-5 values: the add-on refuses and says why.
10. In **Timestamps on generated sheets** choose another time zone (for example `Asia/Tokyo`) and the `dd/MM/yyyy HH:mm` format, save, check the example stamp, then generate a report and check the *Generated* cell and the Detailed Analysis dates are text in that zone. Save an empty time zone to return to the spreadsheet's own. Try a made-up name such as `Foo/Bar` and note whether the example stamp reads GMT.
11. On **Report**, generate each report type: a new sheet opens each time with the matching table. Run **Extensions > FeedbackFlow > Generate Report** and **About FeedbackFlow**.
12. From `LIVE_TEST_FINDINGS.md` of the owner's repository (formula injection): enter `=HYPERLINK("https://example.com","x")` as the customer name, as feedback text, as a form answer and as a response; confirm no cell shows a link or formula.
