// Unit tests for FeedbackFlow's core behaviour, run against the gas-mock Apps Script runtime.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createAddonRuntime } from '../tools/gas-mock/index.mjs';

const SRC = fileURLToPath(new URL('../src/', import.meta.url));
const SHEET = 'Feedback Data';
const HEADERS = [
  'Timestamp', 'Source', 'Customer ID', 'Customer Name', 'Email', 'Feedback Text', 'Category', 'Tags',
  'Sentiment Score', 'Sentiment Label', 'Priority', 'Status', 'Assigned To', 'Response', 'Response Date',
];
const DAY = 24 * 60 * 60 * 1000;
const col = name => HEADERS.indexOf(name);

/** A feedback row with the given fields (others blank). */
function row(fields) {
  const cells = HEADERS.map(() => '');
  for (const [name, value] of Object.entries(fields)) cells[col(name)] = value;
  return cells;
}

function newRuntime({ rows = null, ...options } = {}) {
  const sheets = rows ? { [SHEET]: [HEADERS, ...rows], Sheet1: [['x']] } : { Sheet1: [['x']] };
  const rt = createAddonRuntime(SRC, { spreadsheet: { name: 'Feedback', sheets }, ...options });
  assert.equal(rt.loadError, null);
  return rt;
}

/** Puts a fake Google Form into the sandbox (the mock's FormApp has no responses). */
function linkForm(rt, responses, { title = 'Customer survey', id = 'form-123' } = {}) {
  const itemType = name => rt.eval(`FormApp.ItemType.${name}`);
  const fakeResponses = responses.map(({ at, answers, respondent = '' }) => ({
    getTimestamp: () => new Date(at),
    getRespondentEmail: () => respondent,
    getItemResponses: () => answers.map(([question, answer, type = 'TEXT']) => ({
      getItem: () => ({ getTitle: () => question, getType: () => itemType(type) }),
      getResponse: () => answer,
    })),
  }));
  const form = {
    getId: () => id,
    getTitle: () => title,
    getResponses: since => fakeResponses.filter(r => !since || r.getTimestamp().getTime() >= since.getTime()),
  };
  const realFormApp = rt.context.FormApp;
  rt.context.FormApp = new Proxy(realFormApp, {
    get: (target, key) => (key === 'openByUrl' || key === 'openById' ? () => form : target[key]),
  });
  return { form, responses: fakeResponses };
}

const data = rt => rt.values(SHEET).slice(1);
const lastAlert = rt => rt.state.alerts.at(-1);

test('adding feedback creates the sheet and scores sentiment in the same write', () => {
  const rt = newRuntime();
  const result = rt.callFromClient('addFeedback', {
    feedbackText: 'I love this tool, it is excellent', customerName: 'Ann', email: 'ann@example.com',
    category: 'Product', tags: ' ui,  mobile ', priority: 'High', customerId: 'C-9',
  });
  assert.deepEqual(result, { success: true, rowAdded: 2, sentimentLabel: 'Positive' });
  assert.deepEqual(rt.values(SHEET)[0], HEADERS);
  const [entry] = data(rt);
  assert.equal(entry[col('Customer Name')], 'Ann');
  assert.equal(entry[col('Customer ID')], 'C-9');
  assert.equal(entry[col('Tags')], 'ui, mobile');
  assert.ok(entry[col('Sentiment Score')] > 0.5);
  assert.equal(entry[col('Sentiment Label')], 'Positive');
  assert.equal(entry[col('Priority')], 'High');
  assert.equal(entry[col('Status')], 'New');
  assert.equal(Object.prototype.toString.call(entry[col('Timestamp')]), '[object Date]');
  assert.equal(rt.sheet(SHEET).getFrozenRows(), 1);
});

test('feedback input is validated, and text that looks like a formula is stored as text', () => {
  const rt = newRuntime();
  assert.match(rt.call('addFeedback', { feedbackText: '   ' }).error, /enter the feedback text/);
  assert.match(rt.call('addFeedback', { feedbackText: 'ok', email: 'not-an-email' }).error, /not a valid email/);
  assert.equal(rt.call('addFeedback', { feedbackText: '=IMPORTXML("http://evil.example","//a")', customerName: '+cmd' }).success, true);
  assert.deepEqual(rt.formulas(SHEET), [], 'no formula was created');
  assert.equal(data(rt)[0][col('Feedback Text')], '=IMPORTXML("http://evil.example","//a")');
  assert.equal(data(rt)[0][col('Customer Name')], '+cmd');
  assert.equal(data(rt)[0][col('Priority')], 'Medium', 'unknown priorities fall back to Medium');
});

test('the lexicon scorer handles negation, contrast, case, punctuation, other scripts and non-text values', () => {
  const rt = newRuntime();
  const analyze = text => rt.call('performSentimentAnalysis', text);
  assert.equal(analyze('GREAT support, very helpful!').label, 'Positive');
  assert.equal(analyze('This is terrible and broken.').label, 'Negative');
  assert.equal(analyze('It is not good').label, 'Negative');
  assert.equal(analyze("Don't like the colour but there were no problems").label, 'Positive');
  assert.equal(analyze('Good but slow').label, 'Negative', 'the clause after "but" weighs more');
  // Nothing the word list knows: reported as "No Signal", not as a measured neutral.
  for (const text of ['The meeting is on Tuesday.', 42, '', null, 'これはテストです。とても良い']) {
    const result = analyze(text);
    assert.equal(result.label, 'No Signal', String(text));
    assert.equal(result.score, '');
  }
});

test('Explain a score lists the words behind a result and refuses empty text', () => {
  const rt = newRuntime();
  const result = rt.callFromClient('explainFeedbackSentiment', 'The checkout is not good and extremely slow, but support was excellent');
  assert.equal(result.success, true);
  assert.equal(result.label, 'Positive');
  const byTerm = Object.fromEntries(result.terms.map(t => [t.term, t]));
  assert.equal(byTerm.good.negatedBy, 'not');
  assert.equal(byTerm.slow.scaledBy, 'extremely');
  assert.equal(byTerm.excellent.clauseWeight, 1.4);
  assert.match(rt.call('explainFeedbackSentiment', '   ').error, /Enter or pick some feedback text/);
  const info = rt.callFromClient('getSentimentMethodInfo');
  assert.equal(info.success, true);
  assert.ok(info.lexiconSize > 300);
});

test('Analyze Sentiment fills only rows without a label, keeps blank rows aligned and never rescored rows', () => {
  const rt = newRuntime({
    rows: [
      row({ 'Feedback Text': 'Awful experience', Status: 'New' }),
      row({}),
      row({ 'Feedback Text': 'Just a question about invoices', 'Sentiment Score': 0, 'Sentiment Label': 'Neutral' }),
      row({ 'Feedback Text': 'Brilliant and easy', Status: 'New' }),
      row({ 'Feedback Text': 'Please call me', Status: 'New' }),
    ],
  });
  rt.call('analyzeSentiment');
  assert.match(lastAlert(rt).prompt, /Scored sentiment for 3 feedback entries/);
  const rows = data(rt);
  assert.equal(rows[0][col('Sentiment Label')], 'Negative');
  assert.equal(rows[1][col('Sentiment Label')], '', 'the blank row stays blank');
  assert.equal(rows[2][col('Sentiment Label')], 'Neutral');
  assert.equal(rows[3][col('Sentiment Label')], 'Positive');
  assert.equal(rows[4][col('Sentiment Label')], 'No Signal');
  assert.equal(rows[4][col('Sentiment Score')], '', 'no score is invented for a row nothing matched');

  rt.call('analyzeSentiment');
  assert.match(lastAlert(rt).prompt, /already has a sentiment/, 'labelled rows (neutral and no-signal too) are not scored again');
});

test('scores are written column by column, so reordered or extra columns are not overwritten', () => {
  const headers = ['Feedback Text', 'Notes', 'Sentiment Label', 'Category', 'Sentiment Score', 'Status', 'Timestamp'];
  const rt = createAddonRuntime(SRC, {
    spreadsheet: { name: 'F', sheets: { [SHEET]: [headers, ['Great product', 'keep me', '', '', '', 'New', new Date()]] } },
  });
  assert.equal(rt.callFromClient('analyzeFeedbackSentiment').processed, 1);
  const [cells] = rt.values(SHEET).slice(1);
  assert.equal(cells[1], 'keep me');
  assert.equal(cells[2], 'Positive');
  assert.equal(cells[3], '');
  assert.ok(cells[4] > 0);
});

test('analysis and categorization explain an empty or broken feedback sheet', () => {
  const empty = newRuntime({ rows: [] });
  assert.match(empty.call('analyzeFeedbackSentiment').error, /No feedback found yet/);
  assert.match(empty.call('autoCategorizeFeedback').error, /No feedback found yet/);
  assert.match(empty.call('generateFeedbackReport', { createSheet: true }).error, /No feedback found yet/);
  assert.match(empty.call('analyzeFeedbackThemes', {}).error, /No feedback rows found/);
  assert.match(empty.call('computeNpsReport', { scoreColumn: 'Sentiment Score' }).error, /No feedback rows found/);

  const broken = createAddonRuntime(SRC, { spreadsheet: { name: 'F', sheets: { [SHEET]: [['Date', 'Text'], ['x', 'y']] } } });
  assert.match(broken.call('analyzeFeedbackSentiment').error, /missing the column\(s\) Timestamp, Feedback Text/);
  assert.match(broken.call('addFeedback', { feedbackText: 'Hello' }).error, /missing the column/);

  const noSheet = newRuntime();
  assert.match(noSheet.call('analyzeFeedbackThemes', {}).error, /No feedback rows found/);
  assert.match(noSheet.call('computeNpsReport', { scoreColumn: 'X' }).error, /No feedback rows found/);
  assert.equal(noSheet.callFromClient('getFeedbackColumnOptions').success, false);
  assert.deepEqual(noSheet.sheetNames(), ['Sheet1'], 'none of the readers creates a sheet');
});

test('auto categorization matches whole words and keeps existing categories', () => {
  const rt = newRuntime({
    rows: [
      row({ 'Feedback Text': 'I am happy with the guide' }),
      row({ 'Feedback Text': 'The export crashes with an error every time' }),
      row({ 'Feedback Text': 'Please add a dark mode option, I would like that' }),
      row({ 'Feedback Text': 'I was charged twice and need a refund' }),
      row({ 'Feedback Text': 'Lovely weather today' }),
      row({ 'Feedback Text': 'Pages take ages, loading is slow', Category: 'Mine' }),
    ],
  });
  const result = rt.callFromClient('autoCategorizeFeedback');
  assert.equal(result.categorized, 5);
  assert.deepEqual(data(rt).map(r => r[col('Category')]), ['Support', 'Bug Report', 'Feature Request', 'Billing', 'General', 'Mine']);
});

test('dashboard data reaches the sidebar: newest first, filters in the spreadsheet time zone', () => {
  const at = iso => new Date(iso);
  const rt = newRuntime({
    timeZone: 'America/New_York',
    rows: [
      row({ Timestamp: at('2026-11-01T15:00:00Z'), 'Feedback Text': 'Great', 'Sentiment Score': 0.5, 'Sentiment Label': 'Positive', Category: 'Product', Status: 'New', 'Response Date': at('2026-11-02T00:00:00Z') }),
      row({ Timestamp: at('2026-11-10T03:30:00Z'), 'Feedback Text': 'Meh', 'Sentiment Score': 0, 'Sentiment Label': 'Neutral', Category: 'Support', Status: 'Resolved' }),
      row({ Timestamp: at('2026-11-12T15:00:00Z'), 'Feedback Text': 'Bad', 'Sentiment Score': -0.5, 'Sentiment Label': 'Negative', Category: 'Product', Status: 'New' }),
      row({ Timestamp: at('2026-11-13T15:00:00Z'), 'Feedback Text': 'Zzz', 'Sentiment Score': '', 'Sentiment Label': 'No Signal', Category: 42, Tags: 7, Status: 'New' }),
      row({ Timestamp: at('2026-11-14T15:00:00Z'), 'Feedback Text': 'Unscored', Status: 'New' }),
    ],
  });
  const all = rt.callFromClient('getFeedbackData', {});
  assert.ok(all, 'no Date objects in the result (the sidebar would receive null)');
  assert.deepEqual(all.data.map(e => e.text), ['Unscored', 'Zzz', 'Bad', 'Meh', 'Great']);
  assert.equal(all.data[2].dateLabel, 'Nov 12, 2026');
  assert.equal(all.summary.avgSentiment, 0, 'the neutral 0 counts towards the average, rows without a score do not');
  assert.equal(all.summary.noSignal, 1);
  assert.equal(all.summary.unscored, 1);
  assert.equal(all.summary.open, 4);
  assert.equal(all.data[1].category, '42', 'numeric cells are read as text');

  // 03:30 UTC on Nov 10 is still Nov 9 in New York, and the end date is inclusive.
  const nov9 = rt.callFromClient('getFeedbackData', { startDate: '2026-11-09', endDate: '2026-11-09' });
  assert.deepEqual(nov9.data.map(e => e.text), ['Meh']);
  assert.deepEqual(rt.callFromClient('getFeedbackData', { category: 'product', status: 'New', sentiment: 'Negative' }).data.map(e => e.text), ['Bad']);
  assert.deepEqual(rt.callFromClient('getFeedbackData', { category: '42' }).data.map(e => e.text), ['Zzz']);
  assert.match(rt.callFromClient('getFeedbackData', { startDate: '2026-11-12', endDate: '2026-11-01' }).error, /start date is after the end date/);

  const fresh = newRuntime();
  assert.equal(fresh.callFromClient('getFeedbackData', {}).summary.total, 0);
  assert.deepEqual(fresh.sheetNames(), ['Sheet1'], 'reading does not create the feedback sheet');
});

test('the dashboard lists the newest 25 items even when the sheet is longer', () => {
  const rows = Array.from({ length: 30 }, (_, i) => row({ Timestamp: new Date(Date.UTC(2026, 10, 1 + i, 12)), 'Feedback Text': `Item ${i + 1}`, Status: 'New' }));
  const rt = newRuntime({ rows });
  const result = rt.callFromClient('getFeedbackData', {});
  assert.equal(result.data.length, 25);
  assert.equal(result.data[0].text, 'Item 30');
  assert.equal(result.summary.total, 30);
});

test('Google Form import maps fields, uses response times and skips responses already imported', () => {
  const rt = newRuntime();
  const now = Date.now();
  const { responses } = linkForm(rt, [
    { at: now - 3 * DAY, answers: [['First name', 'Zed'], ['Last name', 'Ray'], ['Feedback', 'Billing was wrong, I want a refund', 'PARAGRAPH_TEXT']], respondent: 'zed@example.com' },
    { at: now - 2 * DAY, answers: [['Email address', 'amy@example.com'], ['What could we do better?', 'More templates for teams please', 'PARAGRAPH_TEXT']] },
    { at: now - 1 * DAY, answers: [['Rating', '5']] },
  ]);
  assert.match(rt.call('importFromGoogleForm', 'not a url').error, /not a Google Form URL/);
  const result = rt.callFromClient('importFromGoogleForm', 'https://docs.google.com/forms/d/form-123/edit');
  assert.equal(result.success, true, result.error);
  assert.equal(result.imported, 2);
  assert.equal(result.skipped, 1);
  const rows = data(rt);
  assert.deepEqual(rows.map(r => [r[col('Customer Name')], r[col('Email')], r[col('Source')], r[col('Sentiment Label')]]), [
    ['Zed Ray', 'zed@example.com', 'Google Form', 'Negative'],
    ['', 'amy@example.com', 'Google Form', 'No Signal'],
  ]);
  assert.equal(rows[0][col('Timestamp')].getTime(), responses[0].getTimestamp().getTime(), 'the response time is kept');

  const again = rt.callFromClient('importFromGoogleForm', 'https://docs.google.com/forms/d/form-123/edit');
  assert.equal(again.alreadyImported, true);
  assert.equal(data(rt).length, 2, 'no duplicates on a second import');
});

test('a Google Form public link is opened by URL, and a form answer that looks like a formula stays text', () => {
  const rt = newRuntime();
  linkForm(rt, [{ at: Date.now(), answers: [['Comments', '=HYPERLINK("http://evil.example","click")', 'PARAGRAPH_TEXT'], ['Your name', '@admin']] }]);
  const result = rt.callFromClient('importFromGoogleForm', 'https://docs.google.com/forms/d/e/1FAIpQLSdXyz/viewform');
  assert.equal(result.success, true, result.error);
  assert.deepEqual(rt.formulas(SHEET), []);
  assert.equal(data(rt)[0][col('Feedback Text')], '=HYPERLINK("http://evil.example","click")');
  assert.equal(data(rt)[0][col('Customer Name')], '@admin');
  assert.match(rt.call('importFromGoogleForm', '').error, /Enter the Google Form URL/);
});

test('the import menu item prompts for the URL and reports the result', () => {
  const cancelled = newRuntime({ uiResponses: { promptButton: 'CANCEL' } });
  linkForm(cancelled, [{ at: Date.now(), answers: [['Comments', 'Nice work']] }]);
  cancelled.call('importFromForm');
  assert.deepEqual(cancelled.sheetNames(), ['Sheet1']);

  const rt = newRuntime({ uiResponses: { promptText: 'https://docs.google.com/forms/d/form-123/edit' } });
  linkForm(rt, [{ at: Date.now(), answers: [['Comments', 'Nice work']] }]);
  rt.call('importFromForm');
  assert.match(lastAlert(rt).prompt, /Imported 1 feedback entries from "Customer survey"/);
});

test('status updates validate the row and status, and record responses with a date', () => {
  const rt = newRuntime({ rows: [row({ 'Feedback Text': 'Please call me', Status: 'New' })] });
  assert.match(rt.call('updateFeedbackStatus', 1, 'Resolved').error, /row 1 was not found/);
  assert.match(rt.call('updateFeedbackStatus', 5, 'Resolved').error, /row 5 was not found/);
  assert.match(rt.call('updateFeedbackStatus', 2, 'Done').error, /Status must be one of/);
  assert.equal(rt.callFromClient('updateFeedbackStatus', 2, 'Resolved', 'Sam', 'Called back').success, true);
  const [entry] = data(rt);
  assert.equal(entry[col('Status')], 'Resolved');
  assert.equal(entry[col('Assigned To')], 'Sam');
  assert.equal(entry[col('Response')], 'Called back');
  assert.equal(Object.prototype.toString.call(entry[col('Response Date')]), '[object Date]');

  rt.call('updateFeedbackStatus', 2, 'Closed', '=cmd()', '+SUM(A1)');
  assert.deepEqual(rt.formulas(SHEET), [], 'assignee and response text cannot become formulas');
  assert.equal(data(rt)[0][col('Response')], '+SUM(A1)');
});

test('the summary report menu item writes a report sheet without turning text into formulas', () => {
  const rt = newRuntime({
    rows: [
      row({ Timestamp: new Date(Date.now() - DAY), 'Feedback Text': 'Great app', 'Sentiment Score': 0.6, 'Sentiment Label': 'Positive', Category: "'=Evil()", Status: 'New' }), // stored as text
      row({ Timestamp: new Date(), 'Feedback Text': 'Broken export', 'Sentiment Score': -0.6, 'Sentiment Label': 'Negative', Category: 'Bug Report', Status: 'New' }),
    ],
  });
  rt.call('generateReport');
  const reportName = rt.sheetNames().find(name => name.startsWith('Feedback Report '));
  assert.ok(reportName);
  assert.match(lastAlert(rt).prompt, new RegExp(`"${reportName}"`));
  const cells = rt.values(reportName).flat();
  assert.ok(cells.includes('SUMMARY'));
  assert.ok(cells.includes('=Evil()'), 'category text is kept as text');
  assert.deepEqual(rt.formulas(reportName), []);
  rt.call('generateReport');
  assert.equal(rt.sheetNames().filter(name => name.startsWith('Feedback Report ')).length, 2, 'a second report gets its own sheet');
});

test('report types build their own tables and the sidebar gets a preview', () => {
  const at = iso => new Date(iso);
  const rows = [
    row({ Timestamp: at('2026-11-02T15:00:00Z'), 'Customer Name': 'A', 'Feedback Text': 'Love it', 'Sentiment Score': 0.6, 'Sentiment Label': 'Positive', Category: 'Product', Status: 'New' }),
    row({ Timestamp: at('2026-11-03T15:00:00Z'), 'Customer Name': 'B', 'Feedback Text': 'Hate it', 'Sentiment Score': -0.6, 'Sentiment Label': 'Negative', Category: 'Product', Status: 'Resolved' }),
    row({ Timestamp: at('2026-11-11T15:00:00Z'), 'Customer Name': 'C', 'Feedback Text': 'Fine', 'Sentiment Score': 0, 'Sentiment Label': 'Neutral', Category: 'Billing', Status: 'New' }),
    row({ Timestamp: at('2026-11-11T16:00:00Z'), 'Customer Name': 'D', 'Feedback Text': 'Zzz', 'Sentiment Score': '', 'Sentiment Label': 'No Signal', Category: 'Billing', Status: 'New' }),
  ];
  const rt = newRuntime({ rows, timeZone: 'America/New_York' });
  const report = type => rt.callFromClient('generateFeedbackReport', { type, filters: {}, createSheet: false }).report.table;

  assert.deepEqual(report('sentiment').rows, [['2026-11-02', 2, 1, 1, 0, 0, 0], ['2026-11-09', 2, 0, 0, 1, 1, 0]]);
  assert.deepEqual(report('categories').rows[0], ['Billing', 2, '50%', 0, 0, 1, 1, 0, 2]);
  const detailed = report('detailed');
  assert.deepEqual(detailed.rows.map(r => r[1]), ['D', 'C', 'B', 'A'], 'newest first');
  assert.equal(detailed.totalRows, 4);
  assert.equal(detailed.rows[0][0], '2026-11-11 11:00', 'dates use the spreadsheet time zone and the chosen format');

  const filtered = rt.callFromClient('generateFeedbackReport', { type: 'summary', filters: { startDate: '2026-11-10' } });
  assert.equal(filtered.report.summary.total, 2);
  assert.match(rt.call('generateFeedbackReport', { filters: { startDate: '2027-01-01' } }).error, /No feedback matches/);
});

test('report sheets stamp dates in the chosen time zone and date format', () => {
  const rt = newRuntime({
    timeZone: 'America/New_York',
    rows: [row({ Timestamp: new Date('2026-11-11T16:00:00Z'), 'Feedback Text': 'Fine', 'Sentiment Score': 0, 'Sentiment Label': 'Neutral', Status: 'New' })],
  });
  assert.equal(rt.callFromClient('saveFeedbackFlowSettings', { timezone: 'Asia/Tokyo', dateFormat: 'dd/MM/yyyy HH:mm' }).success, true);
  const result = rt.callFromClient('generateFeedbackReport', { type: 'detailed', createSheet: true });
  const cells = rt.values(result.sheetName);
  const stamp = cells.find(r => r[0] === 'Generated')[1];
  assert.match(stamp, /^\d\d\/\d\d\/\d{4} \d\d:\d\d$/);
  assert.match(cells.find(r => r[0] === 'Time zone')[1], /^Asia\/Tokyo \(chosen in FeedbackFlow settings\)$/);
  assert.ok(cells.some(r => r[0] === '12/11/2026 01:00'), 'the response time is shown in Tokyo time');
});

test('complete analysis fills sentiment and categories and compares the last two 30-day periods', () => {
  const now = Date.now();
  const rt = newRuntime({
    rows: [
      row({ Timestamp: new Date(now - 45 * DAY), 'Feedback Text': 'Terrible billing, I want a refund', Status: 'New' }),
      row({ Timestamp: new Date(now - 5 * DAY), 'Feedback Text': 'Excellent support, very helpful', Status: 'New' }),
      row({ Timestamp: new Date(now - 2 * DAY), 'Feedback Text': 'Great new design', Status: 'New' }),
    ],
  });
  const result = rt.callFromClient('runCompleteAnalysis');
  assert.equal(result.success, true);
  assert.equal(result.sentimentAnalyzed, 3);
  assert.deepEqual(result.counts, { Positive: 2, Negative: 1, Neutral: 0, 'No Signal': 0 });
  assert.equal(result.categorized, 3);
  assert.equal(result.trend.direction, 'improving');
  assert.equal(result.trend.last30Days.count, 2);
  assert.ok(result.trend.last30Days.avgSentiment > 0.6);
  assert.deepEqual(result.trend.previous30Days, { count: 1, avgSentiment: -0.84 });
  assert.match(result.method, /not machine learning/);
});

test('metadata lists categories, unique tags and sources without creating the sheet', () => {
  const fresh = newRuntime();
  assert.ok(fresh.callFromClient('getFeedbackMetadata').categories.includes('Bug Report'));
  assert.deepEqual(fresh.sheetNames(), ['Sheet1']);

  const rt = newRuntime({
    rows: [
      row({ 'Feedback Text': 'a', Category: 'Onboarding', Tags: 'mobile, ui', Source: 'Email' }),
      row({ 'Feedback Text': 'b', Tags: 'ui ,  billing', Source: 'Google Form' }),
      row({ 'Feedback Text': 'c', Tags: 2024 }),
    ],
  });
  const metadata = rt.callFromClient('getFeedbackMetadata');
  assert.ok(metadata.categories.includes('Onboarding'));
  assert.deepEqual(metadata.tags, ['2024', 'billing', 'mobile', 'ui']);
  assert.deepEqual(metadata.sources, ['Email', 'Google Form']);
  assert.deepEqual(metadata.statuses, ['New', 'In Progress', 'Resolved', 'Closed']);
});

test('theme clustering counts the rows containing each term and writes a sanitized Feedback Themes sheet', () => {
  const rt = newRuntime({
    rows: [
      row({ 'Feedback Text': 'The checkout page is slow and the checkout crashes' }),
      row({ 'Feedback Text': 'Checkout is slow on mobile' }),
      row({ 'Feedback Text': "'=HYPERLINK(\"http://evil.example\",\"x\") mobile app is great" }),
      row({ 'Feedback Text': 'Great mobile app' }),
      row({ 'Feedback Text': '' }),
    ],
  });
  const result = rt.callFromClient('analyzeFeedbackThemes', { minSupport: 2, maxThemes: 12 });
  assert.equal(result.success, true, result.error);
  assert.equal(result.analysedRows, 4, 'the empty row is not counted');
  const checkout = result.themes.find(t => t.term === 'checkout');
  assert.equal(checkout.count, 2, 'one row saying it twice still counts once');
  assert.deepEqual(checkout.rowNumbers, [2, 3]);
  assert.equal(result.themes.find(t => t.term === 'mobile').count, 3);
  assert.equal(result.sheetWritten, true);
  const cells = rt.values('Feedback Themes');
  assert.equal(cells[0][0], 'FEEDBACK THEMES');
  assert.ok(cells.some(r => r[0] === 'mobile' && r[2] === 3));
  assert.deepEqual(rt.formulas('Feedback Themes'), [], 'example text that looks like a formula stays text');
  assert.ok(cells.flat().some(v => typeof v === 'string' && v.startsWith('=HYPERLINK')));
});

test('theme clustering asks before replacing an existing Feedback Themes sheet', () => {
  const rows = [row({ 'Feedback Text': 'Slow checkout' }), row({ 'Feedback Text': 'Slow search' })];
  const declined = createAddonRuntime(SRC, {
    uiResponses: { alert: 'NO' },
    spreadsheet: { name: 'F', sheets: { [SHEET]: [HEADERS, ...rows], 'Feedback Themes': [['mine'], ['keep me']] } },
  });
  const result = declined.callFromClient('analyzeFeedbackThemes', { minSupport: 1 });
  assert.equal(result.sheetWritten, false);
  assert.match(result.sheetMessage, /Cancelled/);
  assert.deepEqual(declined.values('Feedback Themes'), [['mine'], ['keep me']]);

  const accepted = createAddonRuntime(SRC, {
    uiResponses: { alert: 'YES' },
    spreadsheet: { name: 'F', sheets: { [SHEET]: [HEADERS, ...rows], 'Feedback Themes': [['mine'], ['keep me']] } },
  });
  assert.equal(accepted.callFromClient('analyzeFeedbackThemes', { minSupport: 1 }).sheetWritten, true);
  assert.equal(accepted.values('Feedback Themes')[0][0], 'FEEDBACK THEMES');

  const menu = newRuntime({ rows });
  menu.call('runThemeClusteringFromMenu');
  assert.match(lastAlert(menu).prompt, /feedback rows read/);
});

test('NPS is calculated from a 0-10 column, reports unusable rows and refuses other scales', () => {
  const headers = [...HEADERS, 'NPS Score'];
  const make = scores => createAddonRuntime(SRC, {
    spreadsheet: { name: 'F', sheets: { [SHEET]: [headers, ...scores.map(score => [...HEADERS.map(() => ''), score])] } },
  });
  const rt = make([10, 9, 9, 8, 7, 6, 0, '', 'n/a', 11, 7.5, '10']);
  const columns = rt.callFromClient('getFeedbackColumnOptions');
  assert.deepEqual(columns.likely, ['NPS Score']);
  const result = rt.callFromClient('computeNpsReport', { scoreColumn: 'NPS Score' });
  assert.equal(result.success, true, result.error);
  assert.deepEqual([result.promoters, result.passives, result.detractors, result.responseCount], [4, 2, 2, 8]);
  assert.equal(result.nps, 25);
  assert.equal(result.unusableTotal, 4);
  assert.match(result.unusableReasons.join(), /1 empty.*1 not a number.*1 not a whole number.*1 above 10/);
  assert.equal(rt.values('NPS Summary')[4][1], 25);

  const fiveStar = make([5, 4, 5, 3]).callFromClient('computeNpsReport', { scoreColumn: 'NPS Score', writeSheet: false });
  assert.equal(fiveStar.success, false);
  assert.equal(fiveStar.scaleMismatch, true);
  assert.match(make([10]).call('computeNpsReport', {}).error, /Choose the column/);
  assert.match(make([10]).call('computeNpsReport', { scoreColumn: 'Nope' }).error, /no column named "Nope"/);

  const menu = createAddonRuntime(SRC, {
    uiResponses: { promptText: 'NPS Score' },
    spreadsheet: { name: 'F', sheets: { [SHEET]: [headers, ...[10, 9, 6].map(score => [...HEADERS.map(() => ''), score])] } },
  });
  menu.call('runNpsFromMenu');
  assert.match(lastAlert(menu).prompt, /NPS 33 from 3 responses/);
});

test('settings: a chosen time zone is validated, kept per document and can be reset to the spreadsheet zone', () => {
  const rt = newRuntime({ timeZone: 'Europe/Paris' });
  assert.equal(rt.callFromClient('getFeedbackFlowSettings').settings.timezone, 'Europe/Paris');
  assert.match(rt.call('saveFeedbackFlowSettings', { timezone: 'Mars standard time' }).error, /does not recognise the time zone/);
  assert.match(rt.call('saveFeedbackFlowSettings', { dateFormat: 'dd.MM.yy' }).error, /offered date formats/);
  assert.match(rt.call('saveFeedbackFlowSettings', { minSupport: 0 }).error, /whole number/);
  const saved = rt.callFromClient('saveFeedbackFlowSettings', { timezone: 'America/Bogota', minSupport: 3 });
  assert.equal(saved.settings.timezone, 'America/Bogota');
  assert.equal(saved.settings.minSupport, 3);
  assert.equal(rt.state.properties.document.get('feedbackflow.timezone'), 'America/Bogota');
  // Saving the spreadsheet's own zone (what the sidebar field shows by default) removes the override.
  rt.call('saveFeedbackFlowSettings', { timezone: 'Europe/Paris' });
  assert.equal(rt.state.properties.document.has('feedbackflow.timezone'), false);
  assert.equal(rt.callFromClient('getFeedbackFlowSettings').settings.timezoneSource, 'this spreadsheet file setting');
});

test('onOpen builds the menu with every feature and onInstall does the same', () => {
  const rt = newRuntime();
  const captions = rt.open('FULL').map(item => item.caption);
  assert.deepEqual(captions, ['Open Feedback Manager', 'Import from Google Form', 'Analyze Sentiment', 'Cluster Themes',
    'Calculate NPS', 'Generate Report', 'About FeedbackFlow']);
  rt.call('showSidebar');
  assert.equal(rt.lastUi().type, 'sidebar');
  rt.call('showAbout');
  assert.match(lastAlert(rt).prompt, /FeedbackFlow v1\.1\.0/);
});
