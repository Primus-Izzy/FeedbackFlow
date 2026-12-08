# FeedbackFlow

**Author:** [Isreal Oyarinde](https://github.com/Primus-Izzy)

A Google Sheets add-on for collecting customer feedback in a sheet, scoring its
sentiment with a lexicon, clustering it into themes by keyword frequency, and
calculating NPS from a score column you choose.

## 1. What actually exists

All of the following is implemented in `Code.gs` and driven from `Sidebar.html`
or the **FeedbackFlow** menu.

| Feature | Server function | Where it writes |
| --- | --- | --- |
| Feedback sheet + manual entry | `getOrCreateFeedbackSheet`, `addFeedback` | `Feedback Data` |
| Google Form import | `importFromGoogleForm` | `Feedback Data` |
| Sentiment scoring | `analyzeFeedbackSentiment`, `performSentimentAnalysis` | `Feedback Data` (Sentiment Score / Sentiment Label) |
| Per-comment score breakdown | `explainFeedbackSentiment` | sidebar only |
| Method description | `getSentimentMethodInfo` | sidebar, About dialog, generated sheets |
| Keyword categorization | `autoCategorizeFeedback` | `Feedback Data` (Category) |
| Theme clustering | `analyzeFeedbackThemes` | `Feedback Themes` |
| Net Promoter Score | `computeNpsReport`, `getFeedbackColumnOptions` | `NPS Summary` |
| Filtering and dashboard counts | `getFeedbackData`, `getFeedbackMetadata` | sidebar only |
| Report sheet | `generateFeedbackReport` | `Feedback Report <timestamp>` |
| Timestamp settings | `getFeedbackFlowSettings`, `saveFeedbackFlowSettings` | document properties |

## 2. How sentiment is scored — read this before trusting a label

**It is a lexicon score, not machine learning.** Every comment is matched
against a fixed English word list of roughly 350 terms, each carrying its own
polarity weight on a -4 to +4 scale. On top of the raw lookup the scorer
applies:

* **Negation** within a three-word scope, ended by a comma, full stop, or a
  contrastive conjunction. "not good" does not read as positive; "no problems"
  does not read as negative.
* **Intensifiers and downtoners** — "very", "extremely", "slightly", "barely"
  and similar scale the weight of the term that follows.
* **Contrastive conjunctions** — terms after "but" or "however" are weighted
  more heavily than terms before, which is how people actually write reviews.
* **ALL-CAPS words, repeated exclamation marks and common emoji** as intensity.

The weighted sum is normalised by comment length, so a long review is not
automatically more extreme than a short one, then squashed into a bounded
compound score between -1 and +1. Labels use an explicit neutral band:

| Compound score | Label |
| --- | --- |
| >= +0.15 | Positive |
| -0.15 to +0.15 | Neutral |
| <= -0.15 | Negative |
| nothing matched, or non-Latin script | No Signal |

### What it cannot do

* It does not understand **sarcasm, irony, or industry jargon**, and it has no
  idea what situation a customer is writing about.
* The word list is **English only**. Feedback in another language is reported as
  "no sentiment signal found" rather than being scored and passed off as a
  neutral assessment. Text written mostly in a non-Latin script is detected and
  reported the same way.
* It runs inside the spreadsheet's own script. No feedback text is sent to any
  external service or model, and there is no API key to configure.

Treat the label as a triage aid for sorting a queue, not a verdict.

### Confidence is a counted figure

Each score comes with a coverage figure: the share of a comment's words that the
word list actually matched, counted per comment. Confidence is derived from it:

* `high` — at least 4 matched terms and at least 12% coverage
* `moderate` — at least 2 matched terms
* `low` — a single matched term
* `none` — nothing matched, so the label is "No Signal"

"Explain a score" in the Analyze tab, and the Explain link on every item in the
Dashboard list, show the individual terms behind any score with their weights
and any negation or scaling that was applied.

## 3. Theme clustering

`analyzeFeedbackThemes` reads the real Feedback Text column, tokenises it, drops
a stopword list, and counts unigrams and bigrams by **document frequency** — the
number of feedback rows that contain the term, counted once per row. Terms that
appear in almost every row are ranked lower, because they describe the whole data
set rather than a theme inside it.

* A **minimum support** threshold (default 2 rows, adjustable in the sidebar and
  stored per document) stops one-off words becoming "themes". The threshold in
  effect is shown in the sidebar and written into the sheet header.
* Each theme reports the term, the true number of matching rows, the share of
  rows, the sentiment mix of exactly those rows as computed by the scorer above,
  and up to three verbatim excerpts from the actual rows.
* The whole table is written to `Feedback Themes` in one batched `setValues`
  call. Overwriting a populated sheet asks for confirmation first and names the
  row count at risk.

## 4. Net Promoter Score

`computeNpsReport` takes a column name you pick from the sheet's own headers.

* Rows are validated as whole numbers from 0 to 10. Anything empty, non-numeric,
  fractional, above 10 or below 0 is counted as unusable and the reason is
  reported alongside the result.
* Promoters are 9-10, passives 7-8, detractors 0-6.
* NPS is reported as `%promoters - %detractors`, rounded to a whole number, with
  the response count next to it.
* **If the column is not on a 0-10 scale** — for example a 1-5 star rating — the
  add-on says so and refuses. It never rescales silently, because stretching a
  1-5 answer into 0-10 changes what the respondent said.

## 5. Internationalisation

Nothing about locale or timezone is hardcoded. Timestamps written to generated
sheets use `Utilities.formatDate` with an explicit zone, resolved in this order:
the zone saved in FeedbackFlow settings, then the spreadsheet's own zone, then
the script's. The zone actually in effect and where it came from are displayed in
the sidebar. Date format can be set to `yyyy-MM-dd HH:mm`, `dd/MM/yyyy HH:mm` or
`MM/dd/yyyy HH:mm`, stored per document. Dates shown in the sidebar use the
viewer's own locale via `toLocaleDateString()`.

The sentiment lexicon itself is English only — see section 2.

## 6. Sheets and stored settings

* `Feedback Data` — the feedback rows, 15 columns, created on first use.
* `Feedback Themes` — regenerated theme table.
* `NPS Summary` — regenerated NPS summary.
* `Feedback Report <timestamp>` — a new sheet per report run.
* Document properties: `feedbackflow.timezone`, `feedbackflow.dateFormat`,
  `feedbackflow.minSupport`.

## 7. Technical notes

* **Backend:** Google Apps Script (V8). No external HTTP calls, no third-party
  sentiment API, no Cloud project required.
* **Frontend:** a single HTML Service sidebar. All server-derived values reaching
  `innerHTML` go through the file's `escapeHtml` helper.
* **Scopes:** `spreadsheets.currentonly`, `script.container.ui`, `forms` — the
  Forms scope is used only by the Google Form import.
* **Spreadsheet I/O** is batched: sentiment, categorization, themes and NPS each
  write their block in a single `setValues` call.
* Sheet rebuilds are guarded by `confirmDestructiveSetup_`, which names the
  sheets and the row counts and does nothing without a UI to ask in.

## 8. Known limits

* Sentiment quality is bounded by the word list. A domain with its own vocabulary
  will produce more "No Signal" rows until the lexicon is extended.
* Theme clustering is keyword frequency, not topic modelling: it finds what
  people mention often, not what they mean.
* Long feedback sets are limited by Apps Script's 6-minute execution ceiling.
* Feedback often contains personal data; the sheet inherits whatever sharing the
  spreadsheet has.
