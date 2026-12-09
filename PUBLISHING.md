# Publishing FeedbackFlow on the Google Workspace Marketplace

This guide takes FeedbackFlow from this repository to a public listing on the
[Google Workspace Marketplace](https://workspace.google.com/marketplace). Steps 1 to 3 are done once
per Google account; the rest once per add-on. Google's reference:
[Publish an add-on](https://developers.google.com/workspace/add-ons/how-tos/publish-add-on-overview),
[Configure the Marketplace SDK](https://developers.google.com/workspace/marketplace/enable-configure-sdk),
[Create a store listing](https://developers.google.com/workspace/marketplace/create-listing).

**OAuth verification needed:** yes, sensitive-scope verification (free; Google asks for a demo video and it typically takes up to about 10 days).
Check the classification Google shows for each scope on the consent screen's Data Access page; it is authoritative.

## 1. Prepare your computer (once)

1. Install [Node.js](https://nodejs.org) 22 or later and [Git](https://git-scm.com).
2. Turn on the Apps Script API for your Google account: <https://script.google.com/home/usersettings>.
3. In this folder: `npm install`, then `npm run deploy -- login` (opens a browser to sign in).

## 2. Website and domain (once for all add-ons)

The listing needs a homepage, privacy policy, terms of service and support URL. They are already
written for FeedbackFlow and served by GitHub Pages:

| Page | URL |
|---|---|
| Homepage | https://primus-izzy.github.io/FeedbackFlow/ |
| Privacy policy | https://primus-izzy.github.io/FeedbackFlow/privacy.html |
| Terms of service | https://primus-izzy.github.io/FeedbackFlow/terms.html |
| Support | https://github.com/Primus-Izzy/FeedbackFlow/issues |

They are published from the `Primus-Izzy.github.io` repository (Settings > Pages > Deploy from
branch `main`, folder `/`). For the OAuth consent screen, Google must see that you own the domain:
in [Google Search Console](https://search.google.com/search-console) add the URL-prefix property
`https://primus-izzy.github.io/`, choose *HTML file* verification, and put the downloaded file in `publish/site-extra/` of
the GSheet-Addons repository (the website is rebuilt from that repository each time it is published,
so a file committed straight to `Primus-Izzy.github.io` would be removed). Once the website has been
published again with the file, press Verify. One verification covers all add-ons.

## 3. Create the Apps Script project

```bash
npm run deploy -- setup
npm run deploy -- push
```

`setup` creates a standalone Apps Script project called "FeedbackFlow" and writes `.clasp.json`
(keep it; it is ignored by git). To try the add-on before publishing: `npm run deploy -- open`, then
in the Apps Script editor **Deploy > Test deployments > Install**, open any spreadsheet and use
**Extensions > FeedbackFlow**.

## 4. Google Cloud project

1. In the [Google Cloud console](https://console.cloud.google.com/projectcreate) create a project
   named `feedbackflow`. Note its **project number** (Dashboard).
   Publishing needs this *standard* project; the default one Apps Script creates cannot be used.
2. In the Apps Script editor: **Project Settings > Google Cloud Platform (GCP) Project > Change
   project**, paste the project number, and confirm.

## 5. OAuth consent screen (Google Auth Platform)

In the Cloud console open **Google Auth Platform** (formerly *OAuth consent screen*):

- **Branding**: App name `FeedbackFlow` (50 characters max, must not contain "Google"); user support
  email; app logo `docs/assets/logo-120.png`; app homepage, privacy policy and terms links from the
  table above; authorized domain `primus-izzy.github.io`; developer contact email.
- **Audience**: User type **External**, then **Publish app** so the status is *In production* (an app
  left in *Testing* or set to *Internal* is a common rejection reason).
- **Data access**: add exactly these scopes (the same list as `src/appsscript.json`):

| Scope | What users see | Justification to paste |
|---|---|---|
| `https://www.googleapis.com/auth/forms` | See, edit, create, and delete your Google Forms forms | Read the responses of a Google Form the user chooses to import. FeedbackFlow does not change the form. |
| `https://www.googleapis.com/auth/script.container.ui` | Display and run third-party web content in prompts and sidebars inside Google applications | Show the FeedbackFlow menu, sidebar and messages in Google Sheets. |
| `https://www.googleapis.com/auth/spreadsheets.currentonly` | View and manage the spreadsheet you use the add-on in | Create and update the Feedback Data sheet and report sheets in the spreadsheet where FeedbackFlow is used, and nowhere else. |

- **Verification**: submit the app for verification. Record a short screen video (unlisted YouTube
  link) that shows installing FeedbackFlow, the consent screen with the scopes above, and each feature
  that uses them.
  You can configure the Marketplace listing while verification is pending, but cannot publish until
  it is approved.

## 6. Google Workspace Marketplace SDK

1. **APIs & Services > Library**: enable **Google Workspace Marketplace SDK**.
2. Create a version to publish:
   ```bash
   npm run deploy -- release "FeedbackFlow 1.1.0"
   ```
   It prints the **Script ID** and **version number**.
3. Marketplace SDK > **App Configuration**:
   - App visibility: **Public**. This choice is permanent.
   - Installation settings: Individual + Admin install.
   - App integration: **Google Workspace add-on > Editor add-on > Sheets add-on**: enter the Script
     ID and the version number.
   - OAuth scopes: the same scopes as in step 5.
   - Developer information: name, website `https://primus-izzy.github.io/FeedbackFlow/`, email.
4. Marketplace SDK > **Store Listing**:

| Field | Value |
|---|---|
| App name | FeedbackFlow |
| Short description (200 characters max) | Keep customer feedback in one sheet: add it or import it from Google Forms, then score sentiment, find themes, calculate NPS, track status and report. |
| Detailed description | the `description` text in `marketplace.json` (copy below) |
| Category | Marketing & analytics |
| Application icon 128x128 | `docs/assets/icon-128.png` |
| Application icon 32x32 | `docs/assets/icon-32.png` |
| Card banner 220x140 | `docs/assets/banner-220x140.png` |
| Screenshots (1280x800) | `docs/assets/screenshot-1.png`; add real screenshots from your own spreadsheets too |
| Terms of service URL | https://primus-izzy.github.io/FeedbackFlow/terms.html |
| Privacy policy URL | https://primus-izzy.github.io/FeedbackFlow/privacy.html |
| Support URL | https://github.com/Primus-Izzy/FeedbackFlow/issues |

Detailed description to paste:

```text
FeedbackFlow turns a Google Sheet into a customer feedback hub. Add feedback by hand or import it from a Google Form, and everything lands in one Feedback Data sheet with columns for customer, text, category, sentiment, priority, status and response.

Every item is scored with a fixed English word list (a lexicon) that carries a weight for each word and handles negation, intensifiers, "but" clauses, capital letters, exclamation marks and emoji. It runs inside your spreadsheet and sends nothing anywhere. It is not machine learning and cannot read sarcasm: text it cannot read, including feedback in other languages, is labelled "No Signal" instead of being passed off as neutral, and "Explain a score" shows the words behind any result.

The sidebar dashboard shows totals by sentiment, open items and the newest feedback, with filters by category, sentiment, status and date and a status dropdown on each item. Form imports skip responses that were already imported, so you can import again whenever new responses arrive.

Theme clustering counts the words and two-word phrases that appear in the most feedback rows. NPS is calculated from a 0-10 score column you choose and refuses columns on another scale. Reports (summary, detailed, sentiment trends, category breakdown) and the theme and NPS tables are written to new sheets, with timestamps in the time zone and format you choose. All data stays in your spreadsheet.

Features:
- Feedback Data sheet with customer, category, tags, sentiment, priority, status and response columns
- Manual entry with instant sentiment scoring
- Import from Google Forms with automatic field mapping and no duplicate imports
- Lexicon sentiment scoring (negation, intensifiers, contrast, emoji) with an Explain a score view; text it cannot read is labelled No Signal
- Automatic categorization by whole-word keywords
- Dashboard with filters by category, sentiment, status and date, and a status dropdown on each item
- Theme clustering by keyword frequency with the sentiment mix of each theme
- Net Promoter Score from a 0-10 column you choose
- Complete analysis with a 30-day sentiment trend
- Summary, detailed, sentiment-trend and category reports in new sheets, stamped in your chosen time zone

How to use:
1. Open the spreadsheet and choose Extensions > FeedbackFlow > Open Feedback Manager.
2. On the Collect tab, add feedback by hand or paste a Google Form editor address and click Import Responses.
3. On the Dashboard tab, filter the feedback and set each item's status.
4. On the Analyze tab, run Analyze Sentiment, Auto Categorize or Run Complete Analysis, check any score with Explain this score, cluster themes, and calculate NPS from a 0-10 column you add to the Feedback Data sheet.
5. On the Report tab, pick a report type and optional dates and click Generate Report; the report opens in a new sheet.

FeedbackFlow is free and open source: https://github.com/Primus-Izzy/FeedbackFlow
```

5. Press **Publish**. Google reviews the listing (and the OAuth verification if needed) and emails
   you the result.

## 7. Releasing updates

```bash
npm test && npm run test:ui
npm run deploy -- release "What changed"
```

Then change the version number on the Marketplace SDK **App Configuration** page and save. Do not
create a new *deployment* for updates; editor add-ons are published by version number.
