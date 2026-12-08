# FeedbackFlow

**Collect customer feedback in a Google Sheet, analyze its sentiment, categorize it, track its status and turn it into reports.**

FeedbackFlow is a Google Sheets editor add-on for product teams, support teams and small businesses that want one place for customer feedback without a separate feedback platform.

- Repository: https://github.com/Primus-Izzy/FeedbackFlow
- Website: https://primus-izzy.github.io/FeedbackFlow/
- Author: [Isreal Oyarinde](https://github.com/Primus-Izzy)

## Features

- **One feedback sheet.** Everything lives in a *Feedback Data* sheet (created on first use) with columns for timestamp, source, customer, email, feedback text, category, tags, sentiment, priority, status, assignee and response. Priority and Status have dropdowns. You can add your own columns, for example a 0-10 score for NPS.
- **Manual entry** from the sidebar, scored as soon as the feedback is saved.
- **Import from Google Forms.** Paste a form's address; questions are mapped by title (feedback, comment, message, suggestion, review... become the feedback text; name, email, customer ID and category fill their columns; the respondent's email is used when the form collects it). Each response keeps its original time, and responses imported before are skipped, so you can import again later without duplicates.
- **Lexicon sentiment scoring.** Each comment is matched against a fixed English word list of 354 terms, each with its own polarity weight, with handling for negation within three words, intensifiers and downtoners ("very", "slightly"), extra weight after "but" or "however", ALL-CAPS, repeated exclamation marks and common emoji. It runs inside Apps Script; no text is sent anywhere. Labels are Positive, Negative, Neutral (an explicit band around zero) and **No Signal** when nothing in the text is in the word list or it is written in another script. It is **not machine learning**, it cannot read sarcasm, irony or jargon, and the list is English only: treat the label as a triage aid.
- **Explain a score.** Shows the words behind any score with their weights, negation and scaling, from the Analyze tab or the *Explain this score* link on any dashboard item.
- **Automatic categorization** (Bug Report, Feature Request, Performance, User Experience, Billing, Support, Product, General) by whole-word keyword matching. Categories you set yourself are kept.
- **Dashboard** in the sidebar: totals by sentiment, open items, average score, filters by category, sentiment, status and date range (in the spreadsheet's time zone), and the 25 newest items with a status dropdown on each.
- **Theme clustering** by term frequency: words and two-word phrases ranked by the number of rows that contain them (a row counts once), with the sentiment mix and examples of each theme, written to *Feedback Themes*. It finds what people mention often, not what they mean.
- **Net Promoter Score** from a 0-10 column you choose, written to *NPS Summary*. Rows that are empty, not numeric, not whole numbers or outside 0-10 are counted and reported; a column on another scale (for example 1-5 stars) is refused, never rescaled.
- **Complete analysis** that fills in missing sentiment and categories, then compares the last 30 days with the 30 days before (improving, stable or declining).
- **Reports** written to a new sheet: Summary, Detailed Analysis (every item, newest first), Sentiment Trends (by week or month) and Category Breakdown, each with insights and recommendations, for all feedback or a date range.
- **Time zone and date format** for the timestamps on generated sheets (default: the spreadsheet's own time zone), and the minimum number of rows for a theme, stored per spreadsheet.

## Limits

- Sentiment quality is bounded by the word list: a domain with its own vocabulary produces more *No Signal* rows. Clear a *Sentiment Label* cell and run Analyze Sentiment to score a row again after editing its text.
- Theme clustering is keyword frequency, not topic modelling.
- Large feedback sets are bounded by Apps Script's 6-minute execution limit.
- The dashboard lists the newest 25 matching items; the sheet and the Detailed Analysis report contain all of them.

## Install

**Google Workspace Marketplace:** coming soon.

### Try it from source

**a) Without tools**

1. Create a Google Sheet.
2. Choose **Extensions > Apps Script**.
3. In the Apps Script editor open **Project Settings** (gear icon) and tick **Show "appsscript.json" manifest file in editor**.
4. For each file in [`src/`](src/), create a file with the same name and paste its contents: `Code.gs` (script file), `Sidebar.html` (HTML file; enter the name without `.html`), and replace the contents of `appsscript.json`.
5. Save the project, close the tab and reload the spreadsheet. The menu appears under **Extensions** (in a copied project it is listed under the project's name).

**b) With [clasp](https://github.com/google/clasp)**

```bash
npm install
npm run deploy -- login    # sign in to Google once
npm run deploy -- setup    # create the Apps Script project
npm run deploy -- push     # upload src/
```

Then, in the Apps Script editor (`npm run deploy -- open`), choose **Deploy > Test deployments**, select **Editor Add-on**, pick a test spreadsheet and click **Install**. Turn on the Apps Script API first at https://script.google.com/home/usersettings.

## Usage

1. Choose **Extensions > FeedbackFlow > Open Feedback Manager**.
2. **Collect** tab:
   - *Manual Entry*: enter the feedback text (required) and optionally the customer's name, email, customer ID, category, priority and tags, then click **Add Feedback**.
   - *Google Form*: paste the form editor address (ending in `/edit`; you need edit access to the form) and click **Import Responses**. The same import is available from **Extensions > FeedbackFlow > Import from Google Form**.
3. **Dashboard** tab: see the totals, filter the list, and change an item's status (New, In Progress, Resolved, Closed) with the dropdown on each card.
4. **Analyze** tab:
   - **Analyze Sentiment** and **Auto Categorize** fill in items that have no sentiment or category yet; **Run Complete Analysis** does both and shows the 30-day trend. **Extensions > FeedbackFlow > Analyze Sentiment** does the same from the menu. To score an item again, clear its *Sentiment Label* cell.
   - **Explain this score** shows how a comment was scored.
   - **Cluster themes** (or **Extensions > FeedbackFlow > Cluster Themes**) writes the *Feedback Themes* sheet. If it already holds data you are asked before it is replaced.
   - **Calculate NPS** (or **Extensions > FeedbackFlow > Calculate NPS**): first add a column with 0-10 scores to the *Feedback Data* sheet (type its name in the first row, for example `NPS Score`, to the right of *Response Date*), then pick it. The result is written to *NPS Summary*.
   - **Timestamps on generated sheets**: set a time zone name (such as `Europe/Paris`; leave the spreadsheet's own zone to follow the spreadsheet's setting), the date format and the minimum rows for a theme. The panel shows an example stamp so you can check the result.
5. **Report** tab: choose a report type and, optionally, a date range, then click **Generate Report**. The report opens in a new sheet named *Feedback Report <date time>*; a preview appears in the sidebar. **Extensions > FeedbackFlow > Generate Report** creates a summary report.

You can also edit the *Feedback Data* sheet directly; FeedbackFlow reads columns by their header names.

## Permissions

| Scope | Why FeedbackFlow needs it |
|---|---|
| `https://www.googleapis.com/auth/spreadsheets.currentonly` | Create and update the *Feedback Data*, *Feedback Themes*, *NPS Summary* and report sheets in the spreadsheet where you use FeedbackFlow, and nowhere else. |
| `https://www.googleapis.com/auth/forms` | Read the responses of a Google Form you choose to import. FeedbackFlow never changes the form. |
| `https://www.googleapis.com/auth/script.container.ui` | Show the FeedbackFlow menu, sidebar and messages. |

## Privacy

FeedbackFlow runs entirely in your Google account. Feedback is stored in the spreadsheet you use it in; the only other things it stores, in the spreadsheet's document properties, are the time of the newest imported response for each imported form (so the next import skips responses it already has) and your time zone, date format and minimum theme support settings. Sentiment scoring, categorization, theme clustering and NPS run inside Apps Script; no feedback is sent to any external service or model. FeedbackFlow has no server and uses no analytics. Feedback often contains personal data: the sheets inherit whatever sharing the spreadsheet has.

The sidebar loads the Roboto font and Material Icons from Google Fonts (`fonts.googleapis.com`, `fonts.gstatic.com`). These are static files requested by your browser; no spreadsheet data is sent with them.

## Development

```bash
npm install
npm test          # static checks, runtime smoke tests and unit tests (node:test)
npm run test:ui   # renders the sidebar in headless Chromium (npx playwright install chromium)
npm run check     # readable static-check report
```

Layout:

- `src/` the add-on: `Code.gs` (server), `Sidebar.html` and `appsscript.json`.
- `test/` unit tests (`feedbackflow.test.mjs`), smoke tests and static checks.
- `test-ui/` the browser tests (`ui.test.mjs` clicks everything; `feedbackflow-flows.test.mjs` walks the main flows with data at 300 px).
- `tools/` the Apps Script mock runtime, static checker, browser harness and deploy script.
- `specs/` the original design documents.

See [TESTING.md](TESTING.md) for the test report and [CHANGELOG.md](CHANGELOG.md) for changes.

## Contributing

Issues and pull requests are welcome on [GitHub](https://github.com/Primus-Izzy/FeedbackFlow). Please run `npm test` and `npm run test:ui` before opening a pull request.

## License

[MIT](LICENSE)
