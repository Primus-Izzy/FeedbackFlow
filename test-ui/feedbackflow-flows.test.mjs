// Browser test of FeedbackFlow's main flows with real data: dashboard with filters and status
// changes, manual entry, Explain a score, complete analysis, themes, NPS, settings and reports.
// The generic ui.test.mjs only clicks through an empty spreadsheet. HTML and formulas in the data
// must stay inert, and nothing may need more than the 300 px width Google gives a sidebar.
//
// Requires Playwright with Chromium: npx playwright install chromium
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createAddonRuntime } from '../tools/gas-mock/index.mjs';
import { loadPlaywright, bridgeScript } from '../tools/ui-harness.mjs';

const SRC = fileURLToPath(new URL('../src/', import.meta.url));
const pw = loadPlaywright();
const SHEET = 'Feedback Data';
const HEADERS = [
  'Timestamp', 'Source', 'Customer ID', 'Customer Name', 'Email', 'Feedback Text', 'Category', 'Tags',
  'Sentiment Score', 'Sentiment Label', 'Priority', 'Status', 'Assigned To', 'Response', 'Response Date', 'NPS Score',
];
const DAY = 24 * 60 * 60 * 1000;
const XSS = '<img src=x onerror="window.__xss=1">';

function row(fields) {
  const cells = HEADERS.map(() => '');
  for (const [name, value] of Object.entries(fields)) cells[HEADERS.indexOf(name)] = value;
  return cells;
}

async function openUi(browser, rt, ui) {
  const page = await browser.newPage({ viewport: { width: 300, height: 900 } });
  const errors = [];
  page.on('pageerror', e => errors.push(`page error: ${e.message}`));
  page.on('console', m => m.type() === 'error' && !/Failed to load resource|net::ERR/.test(m.text()) && errors.push(`console.error: ${m.text()}`));
  page.on('dialog', d => d.accept().catch(() => {}));
  await page.route('**/*', route => (/^(data|blob|about):/.test(route.request().url()) ? route.continue() : route.abort()));
  await page.exposeBinding('__gasCall', async (_source, name, argsJson) => {
    try {
      const value = rt.callFromClient(name, ...JSON.parse(argsJson));
      for (const p of rt.state.clientProblems.splice(0)) errors.push(`unsendable: ${p.problems.join('; ')}`);
      return JSON.stringify({ ok: true, value: value === undefined ? null : value });
    } catch (e) {
      return JSON.stringify({ ok: false, error: e.message });
    }
  });
  await page.exposeBinding('__gasHost', async () => {});
  const bridge = `<script>${bridgeScript(rt.functionNames().filter(n => !n.endsWith('_')))}</script>`;
  await page.setContent(ui.html.replace(/<head[^>]*>/i, m => m + bridge), { waitUntil: 'load' });
  return { page, errors };
}

test('dashboard, entry, analysis, themes, NPS, settings and reports work end to end at 300 px', { skip: !pw && 'playwright is not installed', timeout: 180000 }, async () => {
  const now = Date.now();
  const rt = createAddonRuntime(SRC, {
    timeZone: 'Europe/Berlin',
    spreadsheet: {
      name: 'Feedback',
      sheets: {
        Sheet1: [['x']],
        [SHEET]: [HEADERS,
          row({ Timestamp: new Date(now - 3 * DAY), 'Customer Name': `Mallory ${XSS}`, 'Feedback Text': `The checkout is slow ${XSS}`, Status: 'New', 'NPS Score': 3 }),
          row({ Timestamp: new Date(now - 2 * DAY), 'Customer Name': 'Ann', 'Feedback Text': 'Checkout was slow again but support was excellent', Status: 'New', 'NPS Score': 9 }),
          row({ Timestamp: new Date(now - 1 * DAY), 'Customer Name': 'Bo', 'Feedback Text': 'Great mobile app, love it', Status: 'New', 'NPS Score': 10 }),
        ],
      },
    },
  });
  rt.open('FULL');
  rt.call('showSidebar');
  const browser = await pw.chromium.launch();
  try {
    const { page, errors } = await openUi(browser, rt, rt.lastUi());
    const message = () => page.textContent('#status-message');
    const cell = (rowIndex, name) => rt.values(SHEET)[rowIndex][HEADERS.indexOf(name)];

    // Dashboard shows the newest items first; markup in the data stays text.
    await page.waitForFunction(() => document.querySelectorAll('#feedback-list .feedback-item').length === 3);
    assert.equal(await page.textContent('#total-feedback'), '3');
    assert.match(await page.textContent('#feedback-list .feedback-item:first-child'), /Bo/);
    assert.match(await page.textContent('#feedback-list'), /Mallory <img src=x/);
    assert.equal(await page.evaluate(() => window.__xss), undefined, 'injected markup did not run');
    assert.match(await page.textContent('#stats-detail'), /3 not scored yet/);

    // Scoring and categorizing from the Analyze tab; the results panel opens.
    await page.click('.tab:nth-child(3)');
    await page.click('.btn:visible:has-text("Run Complete Analysis")');
    await page.waitForSelector('#analysis-results:not(.hidden)');
    assert.match(await page.textContent('#analysis-content'), /Sentiment scored for 3 row\(s\)/);
    assert.match(await page.textContent('#analysis-content'), /Trend: not enough data/);
    assert.equal(cell(3, 'Sentiment Label'), 'Positive');
    assert.equal(cell(1, 'Category'), 'Performance');

    // Explain a score for text typed into the page.
    await page.fill('#explain-text', 'The checkout is not good and extremely slow, but support was excellent');
    await page.click('.btn:has-text("Explain this score")');
    await page.waitForSelector('#explain-result .term-row');
    assert.match(await page.textContent('#explain-result'), /negated by "not"/);

    // Themes and NPS write their own sheets.
    await page.fill('#theme-min-support', '2');
    await page.click('.btn:visible:has-text("Cluster themes")');
    await page.waitForSelector('#themes-result .theme-card');
    assert.match(await page.textContent('#themes-result'), /checkout/);
    assert.equal(rt.values('Feedback Themes')[0][0], 'FEEDBACK THEMES');
    await page.waitForFunction(() => [...document.querySelectorAll('#nps-column option')].some(o => o.value === 'NPS Score'));
    assert.equal(await page.inputValue('#nps-column'), 'NPS Score', 'the score column is preselected');
    await page.click('.btn:visible:has-text("Calculate NPS")');
    await page.waitForSelector('#nps-result .nps-value');
    assert.equal(await page.textContent('#nps-result .nps-value'), '33');

    // Settings: a time zone is kept, and stamps use it.
    await page.fill('#setting-timezone', 'Asia/Tokyo');
    await page.click('.btn:visible:has-text("Save timestamp settings")');
    await page.waitForFunction(() => /Asia\/Tokyo/.test(document.querySelector('#timezone-in-effect').textContent));

    // Manual entry: HTML and formulas are kept as text, the new row is scored and listed first.
    await page.click('.tab:nth-child(2)');
    await page.click('.quick-action:has-text("Manual Entry")');
    await page.fill('#customer-name', '=SUM(1,1)');
    await page.fill('#customer-id', 'C-77');
    await page.fill('#feedback-text', `Billing was wrong, I want a refund ${XSS}`);
    await page.selectOption('#feedback-priority', 'High');
    await page.click('.btn:visible:has-text("Add Feedback")');
    await page.waitForFunction(() => /Feedback added successfully/.test(document.querySelector('#status-message').textContent));
    assert.equal(cell(4, 'Customer Name'), '=SUM(1,1)');
    assert.equal(cell(4, 'Sentiment Label'), 'Negative');
    assert.deepEqual(rt.formulas(SHEET), []);

    // Dashboard: change a status from the list, then filter on it.
    await page.click('.tab:nth-child(1)');
    await page.waitForFunction(() => document.querySelectorAll('#feedback-list .feedback-item').length === 4);
    await page.selectOption('#feedback-list .feedback-item:first-child .status-select', 'Resolved');
    await page.waitForFunction(() => /is now Resolved/.test(document.querySelector('#status-message').textContent));
    assert.equal(cell(4, 'Status'), 'Resolved');
    await page.selectOption('#filter-status', 'Resolved');
    await page.click('.btn:visible:has-text("Apply Filters")');
    await page.waitForFunction(() => document.querySelectorAll('#feedback-list .feedback-item').length === 1);
    await page.click('.btn:visible:has-text("Clear")');
    await page.waitForFunction(() => document.querySelectorAll('#feedback-list .feedback-item').length === 4);
    assert.equal(await page.evaluate(() => window.__xss), undefined);

    // Reports: every type writes its own sheet and previews it.
    await page.click('.tab:nth-child(4)');
    for (const type of ['summary', 'detailed', 'sentiment', 'categories']) {
      await page.selectOption('#report-type', type);
      await page.click('.btn:visible:has-text("Generate Report")');
      await page.waitForFunction(t => document.querySelector('#report-content').textContent.includes(t), { summary: 'Summary Report', detailed: 'Detailed Analysis', sentiment: 'Sentiment Trends', categories: 'Category Breakdown' }[type]);
    }
    assert.equal(rt.sheetNames().filter(name => name.startsWith('Feedback Report ')).length, 4);
    assert.match(await message(), /Report created in the sheet/);

    // A 300 px sidebar never scrolls sideways. The test runs offline, so the Material Icons font
    // is missing and icon names would show as long words; give the icons their real 24 px box.
    await page.addStyleTag({ content: '.material-icons { display: inline-block; width: 24px; height: 24px; overflow: hidden; }' });
    for (const tab of [1, 2, 3, 4]) {
      await page.click(`.tab:nth-child(${tab})`);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      const wide = overflow > 0 ? await page.evaluate(() => [...document.querySelectorAll('body *')].filter(el => el.getBoundingClientRect().right > document.documentElement.clientWidth + 0.5 && el.getBoundingClientRect().width > 0 && getComputedStyle(el).display !== 'none').slice(0, 6).map(el => `${el.tagName}.${el.className}#${el.id} ${Math.round(el.getBoundingClientRect().right)}`)) : [];
      assert.ok(overflow <= 0, `tab ${tab} overflows by ${overflow}px: ${wide.join(' | ')}`);
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
