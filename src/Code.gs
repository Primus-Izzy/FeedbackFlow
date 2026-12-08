/**
 * FeedbackFlow - Customer Feedback Collection & Analysis for Google Sheets
 * Collect, categorize, and analyze customer feedback.
 *
 * Sentiment is scored by a lexicon: a fixed English word list where every entry
 * carries its own polarity weight, plus negation, intensifier/downtoner,
 * contrast, ALL-CAPS and exclamation handling. There is no model and no API
 * call — see sentimentMethodSummary_() for the description shown to the user.
 */

const FEEDBACK_SHEET_NAME = 'Feedback Data';
const THEMES_SHEET_NAME = 'Feedback Themes';
const NPS_SHEET_NAME = 'NPS Summary';
const PROP_TIMEZONE = 'feedbackflow.timezone';
const PROP_DATE_FORMAT = 'feedbackflow.dateFormat';
const PROP_MIN_SUPPORT = 'feedbackflow.minSupport';
const DATE_FORMAT_CHOICES = ['yyyy-MM-dd HH:mm', 'dd/MM/yyyy HH:mm', 'MM/dd/yyyy HH:mm'];
const VERSION = '1.1.0';
const HEADERS = [
  'Timestamp', 'Source', 'Customer ID', 'Customer Name', 'Email',
  'Feedback Text', 'Category', 'Tags', 'Sentiment Score', 'Sentiment Label',
  'Priority', 'Status', 'Assigned To', 'Response', 'Response Date'
];
const COLUMN_WIDTHS = [140, 100, 100, 150, 200, 300, 120, 150, 100, 100, 80, 100, 120, 250, 120];
const STATUSES = ['New', 'In Progress', 'Resolved', 'Closed'];
const PRIORITIES = ['Low', 'Medium', 'High', 'Critical'];
const OPEN_STATUSES = ['New', 'In Progress'];
const EMAIL_PATTERN = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;
const IMPORT_KEY_PREFIX = 'feedbackflow_import_';
const REPORT_TITLES = {
  summary: 'Summary Report',
  detailed: 'Detailed Analysis',
  sentiment: 'Sentiment Trends',
  categories: 'Category Breakdown'
};

/**
 * Keyword lists for automatic categorization, matched as whole words or phrases. When several
 * categories match equally, the first one listed wins.
 */
const CATEGORY_KEYWORDS = {
  'Bug Report': ['bug', 'bugs', 'error', 'errors', 'broken', 'crash', 'crashes', 'crashed', 'crashing', 'not working',
    'does not work', 'doesn\'t work', 'glitch', 'fails', 'failed', 'failing', 'issue', 'issues', 'problem', 'problems'],
  'Feature Request': ['feature request', 'feature', 'features', 'add', 'wish', 'would like', 'would love',
    'suggest', 'suggestion', 'request', 'enhancement', 'option to', 'ability to', 'improve'],
  'Performance': ['slow', 'slower', 'fast', 'faster', 'performance', 'speed', 'loading', 'load time', 'lag',
    'laggy', 'freeze', 'freezes', 'freezing', 'timeout'],
  'User Experience': ['ui', 'ux', 'interface', 'design', 'usability', 'navigation', 'layout', 'confusing',
    'intuitive', 'easy to use', 'hard to use', 'menu', 'button'],
  'Billing': ['billing', 'bill', 'payment', 'pay', 'price', 'pricing', 'cost', 'expensive', 'subscription',
    'refund', 'charge', 'charged', 'invoice'],
  'Support': ['help', 'support', 'question', 'how to', 'how do', 'tutorial', 'guide', 'documentation',
    'docs', 'contact', 'response time', 'agent'],
  'Product': ['product', 'functionality', 'tool', 'software', 'app', 'quality']
};
const DEFAULT_CATEGORY = 'General';

/**
 * Creates the add-on menu when the spreadsheet opens
 * @param {GoogleAppsScript.Events.SheetsOnOpen=} e
 */
function onOpen(e) {
  const ui = SpreadsheetApp.getUi();
  ui.createAddonMenu()
    .addItem('Open Feedback Manager', 'showSidebar')
    .addSeparator()
    .addItem('Import from Google Form', 'importFromForm')
    .addItem('Analyze Sentiment', 'analyzeSentiment')
    .addItem('Cluster Themes', 'runThemeClusteringFromMenu')
    .addItem('Calculate NPS', 'runNpsFromMenu')
    .addSeparator()
    .addItem('Generate Report', 'generateReport')
    .addItem('About FeedbackFlow', 'showAbout')
    .addToUi();
}

function showSidebar() {
  const html = HtmlService.createHtmlOutputFromFile('Sidebar')
    .setTitle('FeedbackFlow - Feedback Manager');
  SpreadsheetApp.getUi().showSidebar(html);
}

function showAbout() {
  const ui = SpreadsheetApp.getUi();
  ui.alert('FeedbackFlow',
    'FeedbackFlow v' + VERSION + '\n\n' +
    'Customer feedback collection and analysis tool for Google Sheets.\n\n' +
    'What it does:\n' +
    '• Imports feedback from Google Forms and takes it by hand\n' +
    '• Scores sentiment with a fixed English word list\n' +
    '• Keyword categorization and tagging\n' +
    '• Status tracking for every feedback item\n' +
    '• Theme clustering by term frequency\n' +
    '• NPS from a 0-10 score column you choose\n' +
    '• Summary, detailed, sentiment-trend and category reports\n\n' +
    'How sentiment is scored:\n' +
    sentimentMethodSummary_() + '\n\n' +
    'Feedback is stored in the "' + FEEDBACK_SHEET_NAME + '" sheet of this spreadsheet.\n\n' +
    'Author: Isreal Oyarinde',
    ui.ButtonSet.OK);
}

/**
 * Gets or creates the feedback data sheet
 */
function getOrCreateFeedbackSheet() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = spreadsheet.getSheetByName(FEEDBACK_SHEET_NAME);

  if (!sheet) {
    sheet = spreadsheet.insertSheet(FEEDBACK_SHEET_NAME);

    const headerRange = sheet.getRange(1, 1, 1, HEADERS.length);
    headerRange.setValues([HEADERS]);
    headerRange.setFontWeight('bold');
    headerRange.setBackground('#4285f4');
    headerRange.setFontColor('white');
    sheet.setFrozenRows(1);
    COLUMN_WIDTHS.forEach((width, index) => sheet.setColumnWidth(index + 1, width));

    // Dropdowns keep Priority and Status values consistent for filters and reports.
    const rows = sheet.getMaxRows() - 1;
    sheet.getRange(2, HEADERS.indexOf('Priority') + 1, rows, 1).setDataValidation(
      SpreadsheetApp.newDataValidation().requireValueInList(PRIORITIES, true).setAllowInvalid(true).build());
    sheet.getRange(2, HEADERS.indexOf('Status') + 1, rows, 1).setDataValidation(
      SpreadsheetApp.newDataValidation().requireValueInList(STATUSES, true).setAllowInvalid(true).build());
  }

  return sheet;
}

/**
 * The feedback sheet, or null when it does not exist yet. Reading never creates it.
 */
function getFeedbackSheetIfExists_() {
  return SpreadsheetApp.getActiveSpreadsheet().getSheetByName(FEEDBACK_SHEET_NAME);
}

/**
 * Adds new feedback entry. Sentiment is scored before the row is written, so the row is complete
 * in one write.
 * @param {Object} feedbackData - { feedbackText, customerName, customerId, email, category, tags,
 *   priority, status, source }
 * @return {Object} { success, rowAdded, sentimentLabel } or { success: false, error }
 */
function addFeedback(feedbackData) {
  try {
    const input = feedbackData || {};
    const text = cleanText_(input.feedbackText, 50000);
    if (!text) return failure_('Please enter the feedback text.');
    const email = cleanText_(input.email, 254);
    if (email && !EMAIL_PATTERN.test(email)) return failure_('"' + email + '" is not a valid email address.');

    const sentiment = performSentimentAnalysis(text);
    const entry = {
      timestamp: new Date(),
      source: cleanText_(input.source, 100) || 'Manual',
      customerId: cleanText_(input.customerId, 100),
      customerName: cleanText_(input.customerName, 200),
      email: email,
      text: text,
      category: cleanText_(input.category, 100),
      tags: cleanTags_(input.tags),
      score: sentiment.score,
      label: sentiment.label,
      priority: PRIORITIES.indexOf(input.priority) >= 0 ? input.priority : 'Medium',
      status: STATUSES.indexOf(input.status) >= 0 ? input.status : 'New'
    };
    const sheet = getOrCreateFeedbackSheet();
    let columns;
    try {
      columns = getColumns_(sheet);
    } catch (error) {
      return failure_(error.message);
    }
    const firstRow = appendEntries_(sheet, columns, [entry]);
    return { success: true, rowAdded: firstRow, sentimentLabel: sentiment.label };
  } catch (error) {
    console.error('Error adding feedback:', error);
    return failure_(error.message || String(error));
  }
}

/**
 * Imports feedback from Google Form responses. Responses imported before are skipped, so the
 * import can be repeated to pick up new responses.
 * @param {string} formUrl - the form's edit URL, public link or ID
 * @return {Object} { success, imported, skipped, alreadyImported, formTitle } or { success: false, error }
 */
function importFromGoogleForm(formUrl) {
  try {
    const address = String(formUrl || '').trim();
    if (!address) return failure_('Enter the Google Form URL (the form editor address or its public link).');
    const isUrl = /^https:\/\/docs\.google\.com\/forms\/d\//.test(address);
    if (!isUrl && !/^[\w-]{25,}$/.test(address)) {
      return failure_('That is not a Google Form URL. It should start with https://docs.google.com/forms/d/');
    }
    let form;
    try {
      form = isUrl ? FormApp.openByUrl(address) : FormApp.openById(address);
    } catch (error) {
      return failure_('Could not open that form. Use the address of the form editor (it ends in /edit) and make sure ' +
        'you have edit access to the form.');
    }

    const properties = PropertiesService.getDocumentProperties();
    const importKey = IMPORT_KEY_PREFIX + form.getId();
    const lastImported = Number(properties.getProperty(importKey) || 0);
    const allResponses = lastImported ? form.getResponses(new Date(lastImported)) : form.getResponses();
    const responses = allResponses.filter(response => response.getTimestamp().getTime() > lastImported);
    if (responses.length === 0) {
      return lastImported
        ? { success: true, imported: 0, skipped: 0, alreadyImported: true, formTitle: form.getTitle() }
        : failure_('The form "' + form.getTitle() + '" has no responses yet.');
    }

    const entries = [];
    let skipped = 0;
    let newest = lastImported;
    responses.forEach(response => {
      newest = Math.max(newest, response.getTimestamp().getTime());
      const fields = mapFormResponse_(response);
      if (!fields.text) {
        skipped++;
        return;
      }
      const sentiment = performSentimentAnalysis(fields.text);
      entries.push({
        timestamp: response.getTimestamp(),
        source: 'Google Form',
        customerId: fields.customerId,
        customerName: fields.customerName,
        email: fields.email,
        text: fields.text,
        category: fields.category,
        tags: '',
        score: sentiment.score,
        label: sentiment.label,
        priority: 'Medium',
        status: 'New'
      });
    });

    if (entries.length > 0) {
      const sheet = getOrCreateFeedbackSheet();
      let columns;
      try {
        columns = getColumns_(sheet);
      } catch (error) {
        return failure_(error.message);
      }
      appendEntries_(sheet, columns, entries);
    }
    properties.setProperty(importKey, String(newest));
    return { success: true, imported: entries.length, skipped: skipped, alreadyImported: false, formTitle: form.getTitle() };
  } catch (error) {
    console.error('Error importing from Google Form:', error);
    return failure_(error.message || String(error));
  }
}

/**
 * Maps one form response to feedback fields by question title: email, customer/account/order ID,
 * name, category/topic and feedback text (feedback, comment, message, suggestion, review...). When
 * no question looks like feedback, the longest paragraph answer (or short answer of 3+ words) is used.
 */
function mapFormResponse_(response) {
  const fields = { text: '', customerName: '', email: '', customerId: '', category: '' };
  const texts = [];
  const names = [];
  const freeText = [];
  response.getItemResponses().forEach(itemResponse => {
    const item = itemResponse.getItem();
    const title = String(item.getTitle()).toLowerCase();
    const raw = itemResponse.getResponse();
    const answer = (Array.isArray(raw) ? raw.join(', ') : String(raw === null || raw === undefined ? '' : raw)).trim();
    if (!answer) return;
    if (/e-?mail/.test(title)) {
      fields.email = fields.email || answer;
    } else if (/customer id|account\s+(?:id|number)|order\s+(?:id|number)|client id/.test(title)) {
      fields.customerId = fields.customerId || answer;
    } else if (/\bname\b/.test(title)) {
      names.push(answer);
    } else if (/categor|topic/.test(title)) {
      fields.category = fields.category || answer;
    } else if (/feedback|comment|message|suggestion|review|opinion|complaint|describe|tell us|improve/.test(title)) {
      texts.push(answer);
    } else if (item.getType() === FormApp.ItemType.PARAGRAPH_TEXT ||
        (item.getType() === FormApp.ItemType.TEXT && answer.split(/\s+/).length >= 3)) {
      freeText.push(answer); // long free-text answers can hold feedback; short ones (ratings, codes) cannot
    }
  });
  if (texts.length === 0 && freeText.length > 0) {
    texts.push(freeText.sort((a, b) => b.length - a.length)[0]);
  }
  fields.text = texts.join('\n');
  fields.customerName = names.join(' ');
  if (!fields.email) {
    try {
      fields.email = response.getRespondentEmail() || '';
    } catch (error) {
      fields.email = '';
    }
  }
  if (fields.email && !EMAIL_PATTERN.test(fields.email)) fields.email = '';
  return fields;
}

/**
 * Scores every unscored feedback row with the lexicon scorer. A row that already has a sentiment
 * label is skipped (clear the label to score it again). Scores, labels and cell colours are written
 * one column at a time, so columns the user moved or added are never overwritten.
 * @param {number=} rowNumber - score only this sheet row
 * @return {Object} { success, processed, counts, averageCoverage, method } or { success: false, error }
 */
function analyzeFeedbackSentiment(rowNumber) {
  try {
    return withDocumentLock_(() => {
      const feedback = readFeedback_();
      if (feedback.error) return failure_(feedback.error);
      if (feedback.entries.length === 0) return failure_('No feedback found yet. Add feedback or import it from a Google Form first.');

      const sheet = feedback.sheet;
      const columns = feedback.columns;
      const count = feedback.rowCount;
      const scoreRange = sheet.getRange(2, columns['Sentiment Score'] + 1, count, 1);
      const labelRange = sheet.getRange(2, columns['Sentiment Label'] + 1, count, 1);
      const textRange = sheet.getRange(2, columns['Feedback Text'] + 1, count, 1);
      const scores = scoreRange.getValues();
      const labels = labelRange.getValues();
      // setBackgrounds overwrites every cell it covers, so start from the current colours and only
      // change the rows analysed here.
      const backgrounds = textRange.getBackgrounds();
      const counts = { Positive: 0, Negative: 0, Neutral: 0, 'No Signal': 0 };
      let coverageTotal = 0;
      let processed = 0;

      feedback.entries.forEach(entry => {
        if (rowNumber && entry.row !== Number(rowNumber)) return;
        if (entry.label || !entry.text) return;
        const sentiment = performSentimentAnalysis(entry.text);
        const index = entry.row - 2;
        scores[index][0] = sentiment.score;
        labels[index][0] = sentiment.label;
        backgrounds[index][0] = sentimentColour_(sentiment.label);
        counts[sentiment.label] = (counts[sentiment.label] || 0) + 1;
        coverageTotal += sentiment.coverage;
        processed++;
      });

      if (processed > 0) {
        scoreRange.setValues(scores);
        labelRange.setValues(labels);
        textRange.setBackgrounds(backgrounds);
      }

      return {
        success: true,
        processed: processed,
        counts: counts,
        // Share of words the lexicon actually matched, averaged over the rows scored in this run.
        averageCoverage: processed > 0 ? Math.round((coverageTotal / processed) * 1000) / 1000 : 0,
        method: sentimentMethodSummary_()
      };
    });
  } catch (error) {
    console.error('Error analyzing sentiment:', error);
    return failure_(error.message || String(error));
  }
}


/**
 * Background colour used to shade a feedback cell by its label.
 */
function sentimentColour_(label) {
  if (label === 'Positive') return '#e6f4ea';
  if (label === 'Negative') return '#fce8e6';
  if (label === 'Neutral') return '#fef7e0';
  return '#f1f3f4';
}

/* ===========================================================================
 * Lexicon sentiment scorer
 * ---------------------------------------------------------------------------
 * A valence lexicon: every entry carries its own weight on a -4..+4 scale.
 * On top of the raw lookup the scorer applies negation (with a scope window
 * that a clause boundary ends), intensifiers and downtoners, extra weight to
 * the clause after a contrastive conjunction, ALL-CAPS emphasis, repeated
 * exclamation marks and a small emoji/emoticon table. The sum is normalised by
 * length, squashed into a bounded compound score and mapped to a label with an
 * explicit neutral band. Coverage — the share of tokens the lexicon matched —
 * is returned so the caller can tell a real reading from a guess.
 * =========================================================================== */

var SENTIMENT_LEXICON_CACHE_ = null;

/**
 * Word -> polarity weight. Grouped by weight purely so the table stays
 * readable; the returned object is a flat lookup.
 */
function sentimentLexicon_() {
  if (SENTIMENT_LEXICON_CACHE_) return SENTIMENT_LEXICON_CACHE_;

  const groups = [
    [4, 'perfect flawless outstanding exceptional phenomenal superb magnificent impeccable'],
    [3.5, 'excellent amazing fantastic wonderful brilliant awesome incredible delightful terrific fabulous stellar marvellous marvelous'],
    [3, 'love loved loves adore adored great impressive impressed delighted thrilled overjoyed best superior masterful favourite favorite'],
    [2.5, 'good happy pleased satisfied satisfying enjoy enjoyed enjoying enjoyable recommend recommends recommended helpful useful reliable smooth seamless intuitive polished responsive professional friendly courteous knowledgeable efficient effective attentive'],
    [2, 'like liked likes nice fine solid clear easy simple quick fast handy convenient affordable comfortable pleasant supportive patient thorough accurate consistent stable secure improved better works worked working resolved solved fixed lovely charming refreshing valuable worthwhile trustworthy honest'],
    [1.5, 'okay decent adequate acceptable reasonable fair sufficient straightforward workable manageable prompt timely neat tidy clean modern flexible sturdy durable readable organised organized informative approachable'],
    [1, 'thanks thank thankful appreciate appreciated appreciative glad grateful welcome willing hopeful positive improving promising upgrade upgraded bonus'],
    [2.5, 'painless effortless speedy delicious tasty welcoming reassuring transparent accommodating generous competent praise kudos'],
    [1.5, 'fresh cheerful confident sturdier calmer smoother clearer quicker friendlier'],

    [-4, 'terrible horrible awful atrocious appalling disgusting abysmal unusable dreadful'],
    [-3.5, 'hate hated hates worst useless garbage rubbish nightmare disaster catastrophic infuriating outrageous unacceptable insulting'],
    [-3, 'bad poor broken failing failed fails failure crash crashes crashed unreliable frustrating frustrated frustration angry furious annoyed annoying disappointed disappointing disappointment misleading deceptive scam fraud unhappy dissatisfied displeased upset regret regretted'],
    [-2.5, 'slow laggy sluggish buggy glitchy glitch clunky confusing confused complicated difficult hard painful tedious cumbersome awkward messy ugly outdated stuck freezes frozen freeze error errors bug bugs defect defective faulty fault problem problems issue issues complaint complaints wrong incorrect inaccurate unresponsive overwhelming'],
    [-2, 'expensive overpriced costly pricey rude unhelpful unfriendly unprofessional impatient dismissive ignored ignoring delay delayed delays late waiting downtime outage incomplete missing lacking limited restricted inconvenient uncomfortable noisy chargeback dispute cancelled canceled cancel refund'],
    [-1.5, 'meh mediocre bland underwhelming forgettable average lacklustre lackluster clumsy unclear vague inconsistent unstable weak shallow repetitive boring dull cheap flimsy'],
    [-1, 'concern concerned worry worried unsure hesitant doubt doubtful skeptical sceptical minor niggle nitpick struggle struggled struggling'],
    [-3, 'incompetent worthless pointless abandoned stranded overcharged overcharge unreachable unavailable'],
    [-2.5, 'hassle hassles headache mess chaos wasted waste damaged spam junk stale leaking leak rushed ambiguous']
  ];

  const lexicon = {};
  groups.forEach(function (group) {
    group[1].split(/\s+/).forEach(function (word) {
      if (word) lexicon[word] = group[0];
    });
  });

  SENTIMENT_LEXICON_CACHE_ = lexicon;
  return lexicon;
}

/**
 * Words that flip the polarity of the terms that follow them, within the
 * negation scope window.
 */
function sentimentNegators_() {
  const words = ('not no never none nothing nobody cannot cant dont doesnt didnt isnt arent wasnt werent ' +
    'wont wouldnt shouldnt couldnt havent hasnt hadnt aint without nor neither lack lacks lacking ' +
    'hardly barely scarcely rarely seldom').split(/\s+/);
  const map = {};
  words.forEach(function (w) { map[w] = true; });
  return map;
}

/**
 * Intensifiers (> 1) and downtoners (< 1) that scale the weight of the term
 * that follows them.
 */
function sentimentScalers_() {
  return {
    very: 1.3, extremely: 1.5, really: 1.3, incredibly: 1.5, absolutely: 1.4,
    completely: 1.35, totally: 1.3, utterly: 1.4, thoroughly: 1.3, highly: 1.3,
    super: 1.3, so: 1.2, too: 1.15, such: 1.15, quite: 1.15, particularly: 1.25,
    especially: 1.25, remarkably: 1.35, exceptionally: 1.35, deeply: 1.3,
    seriously: 1.25, truly: 1.3, genuinely: 1.2, amazingly: 1.35, insanely: 1.4,
    ridiculously: 1.35, unbelievably: 1.35, way: 1.2, far: 1.2, much: 1.15,
    most: 1.2, more: 1.1, always: 1.15, constantly: 1.2, consistently: 1.15,
    entirely: 1.25, perfectly: 1.25, pretty: 1.05,
    slightly: 0.6, somewhat: 0.7, marginally: 0.6, mildly: 0.65, barely: 0.4,
    hardly: 0.4, scarcely: 0.4, rather: 0.85, fairly: 0.8, kind: 0.7, sort: 0.7,
    bit: 0.65, little: 0.7, partially: 0.7, occasionally: 0.75, sometimes: 0.8,
    nearly: 0.9, almost: 0.9, mostly: 0.95, relatively: 0.85, moderately: 0.7
  };
}

/**
 * Contrastive conjunctions. They end a negation scope and mark the point after
 * which the writer's real point usually sits.
 */
function sentimentContrastMarkers_() {
  const map = {};
  'but however although though yet whereas nevertheless nonetheless except'.split(/\s+/)
    .forEach(function (w) { map[w] = true; });
  return map;
}

/**
 * Emoji and emoticons carry polarity that survives tokenisation, so they are
 * matched against the raw text before it is split into words.
 */
function sentimentEmoji_() {
  return {
    '\u{1F600}': 2, '\u{1F603}': 2, '\u{1F604}': 2.5, '\u{1F601}': 2,
    '\u{1F642}': 1.5, '\u{1F60A}': 2.5, '\u{1F60D}': 3, '\u{1F970}': 3,
    '\u{1F44D}': 2, '\u{1F44F}': 2, '\u{1F389}': 2, '\u{1F4AF}': 2.5,
    '\u{1F64F}': 1.5, '\u2764\uFE0F': 2.5, '\u2764': 2.5,
    '\u{1F61E}': -2.5, '\u{1F622}': -2.5, '\u{1F62D}': -3, '\u{1F621}': -3.5,
    '\u{1F620}': -3, '\u{1F44E}': -2.5, '\u{1F641}': -2, '\u{1F615}': -1.5,
    '\u{1F624}': -2.5, '\u{1F494}': -3, '\u{1F92C}': -4,
    ':)': 1.5, ':-)': 1.5, ':D': 2.5, ';)': 1, ':(': -2, ':-(': -2, ':/': -1
  };
}

/**
 * Counts emoji/emoticon hits in the raw text. Longer symbols are consumed
 * first so a compound emoji is not also counted as its base character.
 */
function scanEmoji_(text) {
  const table = sentimentEmoji_();
  const symbols = Object.keys(table).sort(function (a, b) { return b.length - a.length; });
  let working = String(text == null ? '' : text);
  const hits = [];
  let sum = 0;
  let count = 0;

  symbols.forEach(function (symbol) {
    const parts = working.split(symbol);
    const found = parts.length - 1;
    if (found <= 0) return;
    working = parts.join(' ');
    sum += table[symbol] * found;
    count += found;
    hits.push({ term: symbol, base: table[symbol], occurrences: found });
  });

  return { sum: sum, count: count, hits: hits };
}

/**
 * Splits text into word tokens plus explicit clause-boundary markers, so the
 * negation window can be stopped at punctuation.
 */
function tokenizeForSentiment_(text) {
  const source = String(text == null ? '' : text);
  const tokens = [];
  const segments = source.split(/([.,;:!?\n\r()\[\]{}\u2013\u2014]+)/);

  segments.forEach(function (segment) {
    if (segment === undefined || segment === '') return;
    if (/^[.,;:!?\n\r()\[\]{}\u2013\u2014]+$/.test(segment)) {
      tokens.push({ word: '', boundary: true, caps: false });
      return;
    }
    segment.split(/[^A-Za-z0-9'\u2019-]+/).forEach(function (piece) {
      if (!piece) return;
      const letters = piece.replace(/[^A-Za-z]/g, '');
      const caps = letters.length >= 3 && letters === letters.toUpperCase();
      const word = piece.toLowerCase().replace(/['\u2019]/g, '').replace(/^-+|-+$/g, '');
      if (!word) return;
      tokens.push({ word: word, boundary: false, caps: caps });
    });
  });

  return tokens;
}

/**
 * Share of letters written in a non-Latin script. The lexicon is English-only,
 * so text in another script cannot be scored honestly.
 */
function nonLatinShare_(text) {
  const source = String(text == null ? '' : text);
  const latin = (source.match(/[A-Za-z]/g) || []).length;
  const other = (source.match(/[\u0370-\u03FF\u0400-\u04FF\u0590-\u05FF\u0600-\u06FF\u0900-\u097F\u0E00-\u0E7F\u3040-\u30FF\u4E00-\u9FFF\uAC00-\uD7AF]/g) || []).length;
  const total = latin + other;
  if (total === 0) return 0;
  return other / total;
}

/**
 * Scores one piece of text. Returns the compound score, the label, the real
 * coverage figure and the individual terms that produced the score.
 */
function performSentimentAnalysis(text) {
  const source = String(text == null ? '' : text);
  const lexicon = sentimentLexicon_();
  const negators = sentimentNegators_();
  const scalers = sentimentScalers_();
  const contrast = sentimentContrastMarkers_();

  const tokens = tokenizeForSentiment_(source);
  const wordCount = tokens.filter(function (t) { return !t.boundary; }).length;
  const emoji = scanEmoji_(source);
  const tokenCount = wordCount + emoji.count;

  // Position of the last contrastive conjunction: everything after it is what
  // the writer actually wanted to say.
  let contrastIndex = -1;
  tokens.forEach(function (t, i) {
    if (!t.boundary && contrast[t.word]) contrastIndex = i;
  });

  // Whole-message shouting is not per-word emphasis, so it is applied once.
  const lettersOnly = source.replace(/[^A-Za-z]/g, '');
  const shouting = lettersOnly.length >= 3 && lettersOnly === lettersOnly.toUpperCase();
  const exclamations = Math.min((source.match(/!/g) || []).length, 4);
  const globalScale = (shouting ? 1.2 : 1) * (1 + 0.08 * exclamations);

  const terms = [];
  let sum = 0;
  let matched = 0;

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.boundary || !token.word) continue;
    if (!Object.prototype.hasOwnProperty.call(lexicon, token.word)) continue;

    const base = lexicon[token.word];
    matched++;

    // Intensifier / downtoner: the two word tokens immediately before, not
    // crossing a clause boundary.
    let scale = 1;
    const scaledBy = [];
    let looked = 0;
    for (let j = i - 1; j >= 0 && looked < 2; j--) {
      const previous = tokens[j];
      if (previous.boundary) break;
      if (!previous.word) continue;
      looked++;
      if (Object.prototype.hasOwnProperty.call(scalers, previous.word)) {
        scale *= scalers[previous.word];
        scaledBy.push(previous.word);
      }
    }

    // Negation scope: up to three word tokens back, ended by punctuation or a
    // contrastive conjunction.
    let negated = false;
    let negator = '';
    let back = 0;
    for (let k = i - 1; k >= 0 && back < 3; k--) {
      const previous = tokens[k];
      if (previous.boundary) break;
      if (!previous.word) continue;
      if (contrast[previous.word]) break;
      back++;
      if (negators[previous.word]) { negated = true; negator = previous.word; break; }
    }

    if (!shouting && token.caps) scale *= 1.3;

    // Contrastive weighting: the clause after "but"/"however" counts for more.
    let clauseWeight = 1;
    if (contrastIndex >= 0) clauseWeight = i < contrastIndex ? 0.6 : 1.4;

    let value = base * scale;
    if (negated) value = -value * 0.75;
    value *= clauseWeight;
    sum += value;

    terms.push({
      term: token.word,
      base: base,
      negatedBy: negated ? negator : '',
      scaledBy: scaledBy.join(' '),
      shouted: !shouting && token.caps,
      clauseWeight: clauseWeight,
      applied: Math.round(value * 100) / 100
    });
  }

  emoji.hits.forEach(function (hit) {
    sum += hit.base * hit.occurrences;
    matched += hit.occurrences;
    terms.push({
      term: hit.term,
      base: hit.base,
      negatedBy: '',
      scaledBy: '',
      shouted: false,
      clauseWeight: 1,
      applied: Math.round(hit.base * hit.occurrences * 100) / 100
    });
  });

  sum *= globalScale;

  // Normalise by length first, so a long review is not automatically more
  // extreme than a short one, then squash into (-1, 1).
  const lengthFactor = Math.sqrt(Math.max(1, tokenCount / 20));
  const adjusted = sum / lengthFactor;
  const compound = Math.round((adjusted / Math.sqrt(adjusted * adjusted + 15)) * 100) / 100;

  const coverage = tokenCount > 0 ? matched / tokenCount : 0;
  const foreign = nonLatinShare_(source);

  let label;
  let reason;
  if (tokenCount === 0) {
    label = 'No Signal';
    reason = 'There is no readable text in this row.';
  } else if (foreign >= 0.2) {
    label = 'No Signal';
    reason = 'Most of this text is written in a script the word list does not cover. The word list is English only, so no score is reported.';
  } else if (matched === 0) {
    label = 'No Signal';
    reason = 'None of the words in this text appear in the English word list, so there is nothing to score.';
  } else if (compound >= 0.15) {
    label = 'Positive';
    reason = 'Compound score ' + compound + ' is above the +0.15 neutral band.';
  } else if (compound <= -0.15) {
    label = 'Negative';
    reason = 'Compound score ' + compound + ' is below the -0.15 neutral band.';
  } else {
    label = 'Neutral';
    reason = 'Compound score ' + compound + ' sits inside the -0.15 to +0.15 neutral band.';
  }

  let confidence;
  if (label === 'No Signal') confidence = 'none';
  else if (matched >= 4 && coverage >= 0.12) confidence = 'high';
  else if (matched >= 2) confidence = 'moderate';
  else confidence = 'low';

  return {
    // Blank rather than 0 when there is nothing to report: a 0 would read as a
    // measured neutral.
    score: label === 'No Signal' ? '' : compound,
    label: label,
    compound: compound,
    reason: reason,
    matchedCount: matched,
    tokenCount: tokenCount,
    coverage: Math.round(coverage * 1000) / 1000,
    coveragePercent: Math.round(coverage * 100),
    confidence: confidence,
    nonLatinShare: Math.round(foreign * 100) / 100,
    terms: terms
  };
}

/**
 * The plain description of the method, used in the sidebar, the About dialog
 * and every sheet the analysis writes.
 */
function sentimentMethodSummary_() {
  return 'Lexicon-based scoring: each comment is matched against a fixed English word list of ' +
    Object.keys(sentimentLexicon_()).length + ' terms, each with its own polarity weight, ' +
    'with handling for negation, intensifiers and downtoners, contrast after "but" or "however", ' +
    'ALL-CAPS and repeated exclamation marks. It runs inside this spreadsheet; no text is sent to ' +
    'any external service or model. It is not machine learning, it cannot read sarcasm, irony or ' +
    'industry jargon, and the word list is English only. Treat the label as a triage aid, not a verdict.';
}

/**
 * Method facts for the sidebar. Every number here is counted from the tables
 * the scorer actually uses.
 */
function getSentimentMethodInfo() {
  try {
    return {
      success: true,
      lexiconSize: Object.keys(sentimentLexicon_()).length,
      negatorCount: Object.keys(sentimentNegators_()).length,
      scalerCount: Object.keys(sentimentScalers_()).length,
      emojiCount: Object.keys(sentimentEmoji_()).length,
      negationWindow: 3,
      neutralBand: 0.15,
      language: 'English',
      summary: sentimentMethodSummary_()
    };
  } catch (error) {
    return { success: false, error: error.toString() };
  }
}

/**
 * Per-term breakdown of one score, so the user can check the label themselves.
 */
function explainFeedbackSentiment(text) {
  try {
    const raw = String(text == null ? '' : text).trim();
    if (!raw) {
      return { success: false, error: 'Enter or pick some feedback text to explain.' };
    }
    const analysis = performSentimentAnalysis(raw);
    const terms = analysis.terms.slice().sort(function (a, b) {
      return Math.abs(b.applied) - Math.abs(a.applied);
    }).slice(0, 25);

    return {
      success: true,
      excerpt: raw.length > 240 ? raw.substring(0, 240) + '...' : raw,
      label: analysis.label,
      score: analysis.score,
      compound: analysis.compound,
      reason: analysis.reason,
      matchedCount: analysis.matchedCount,
      tokenCount: analysis.tokenCount,
      coveragePercent: analysis.coveragePercent,
      confidence: analysis.confidence,
      terms: terms,
      method: sentimentMethodSummary_()
    };
  } catch (error) {
    return { success: false, error: error.toString() };
  }
}

/**
 * Sidebar dashboard: summary of the feedback matching the filters and the newest 25 entries.
 * @param {Object=} filters - { category, sentiment, status, startDate, endDate } (dates 'yyyy-MM-dd'
 *   in the spreadsheet's time zone, both inclusive)
 * @return {Object} { data, summary, total } (plain data; dates as text) or with error
 */
function getFeedbackData(filters) {
  try {
    const tz = userTimeZone_();
    const feedback = readFeedback_();
    if (feedback.error) return { data: [], summary: summarize_([]), total: 0, error: feedback.error };
    const selected = filterEntries_(feedback.entries, filters || {}, tz);
    if (selected.error) return { data: [], summary: summarize_([]), total: feedback.entries.length, error: selected.error };
    const recent = sortNewestFirst_(selected.entries).slice(0, 25).map(entry => toClientEntry_(entry, tz));
    return { data: recent, summary: summarize_(selected.entries), total: feedback.entries.length };
  } catch (error) {
    console.error('Error getting feedback data:', error);
    return { data: [], summary: summarize_([]), total: 0, error: error.message || String(error) };
  }
}

/**
 * Auto-categorizes feedback based on keywords. Rows that already have a category are kept.
 * @return {Object} { success, categorized, byCategory } or { success: false, error }
 */
function autoCategorizeFeedback() {
  try {
    return withDocumentLock_(() => {
      const feedback = readFeedback_();
      if (feedback.error) return failure_(feedback.error);
      if (feedback.entries.length === 0) return failure_('No feedback found yet. Add feedback or import it from a Google Form first.');

      const categoryRange = feedback.sheet.getRange(2, feedback.columns.Category + 1, feedback.rowCount, 1);
      const categories = categoryRange.getValues();
      const byCategory = {};
      let categorized = 0;
      feedback.entries.forEach(entry => {
        if (entry.category || !entry.text) return;
        const category = categorizeText_(entry.text);
        categories[entry.row - 2][0] = category;
        byCategory[category] = (byCategory[category] || 0) + 1;
        categorized++;
      });
      if (categorized > 0) categoryRange.setValues(categories);
      return { success: true, categorized: categorized, byCategory: byCategory };
    });
  } catch (error) {
    console.error('Error auto-categorizing feedback:', error);
    return failure_(error.message || String(error));
  }
}

/** The category whose keywords (whole words or phrases) appear most often in the text. */
function categorizeText_(text) {
  const normalized = ' ' + String(text).toLowerCase().replace(/[’`]/g, '\'').replace(/[^a-z0-9']+/g, ' ') + ' ';
  let bestCategory = DEFAULT_CATEGORY;
  let bestScore = 0;
  Object.keys(CATEGORY_KEYWORDS).forEach(category => {
    const score = CATEGORY_KEYWORDS[category].filter(keyword => normalized.indexOf(' ' + keyword + ' ') >= 0).length;
    if (score > bestScore) {
      bestScore = score;
      bestCategory = category;
    }
  });
  return bestCategory;
}

/**
 * Sidebar: sentiment scoring plus categorization, and how sentiment changed over the last 30 days
 * compared with the 30 days before.
 * @return {Object}
 */
function runCompleteAnalysis() {
  const sentiment = analyzeFeedbackSentiment();
  if (!sentiment.success) return sentiment;
  const categories = autoCategorizeFeedback();
  if (!categories.success) return categories;
  const feedback = readFeedback_();
  const summary = summarize_(feedback.entries);
  const now = Date.now();
  const day = 24 * 60 * 60 * 1000;
  const period = (from, to) => {
    const entries = feedback.entries.filter(entry => entry.timestamp && entry.timestamp.getTime() > now - from * day &&
      entry.timestamp.getTime() <= now - to * day);
    return { count: entries.length, avgSentiment: averageSentiment_(entries) };
  };
  const recent = period(30, 0);
  const previous = period(60, 30);
  let direction = 'not enough data';
  if (recent.count > 0 && previous.count > 0) {
    const change = recent.avgSentiment - previous.avgSentiment;
    direction = change >= 0.1 ? 'improving' : change <= -0.1 ? 'declining' : 'stable';
  }
  return {
    success: true,
    sentimentAnalyzed: sentiment.processed,
    counts: sentiment.counts,
    averageCoverage: sentiment.averageCoverage,
    categorized: categories.categorized,
    summary: summary,
    topCategories: topEntries_(summary.byCategory, 3),
    trend: { last30Days: recent, previous30Days: previous, direction: direction },
    method: sentimentMethodSummary_()
  };
}

/**
 * Generates feedback report
 * @param {Object=} config - { type: 'summary'|'detailed'|'sentiment'|'categories', filters, createSheet }
 * @return {Object} { success, report, sheetName } or { success: false, error }
 */
function generateFeedbackReport(config) {
  try {
    const options = config || {};
    const type = Object.prototype.hasOwnProperty.call(REPORT_TITLES, options.type) ? options.type : 'summary';
    const settings = readSettings_();
    const feedback = readFeedback_();
    if (feedback.error) return failure_(feedback.error);
    const selected = filterEntries_(feedback.entries, options.filters || {}, userTimeZone_());
    if (selected.error) return failure_(selected.error);
    if (selected.entries.length === 0) {
      return failure_(feedback.entries.length === 0
        ? 'No feedback found yet. Add feedback or import it from a Google Form first.'
        : 'No feedback matches the selected filters.');
    }

    const entries = selected.entries;
    const summary = summarize_(entries);
    const report = {
      type: type,
      title: REPORT_TITLES[type],
      generatedAt: new Date().toISOString(),
      generatedLabel: formatStamp_(new Date(), settings),
      timeZoneLabel: settings.timezone + ' (' + settings.timezoneSource + ')',
      periodLabel: describePeriod_(options.filters || {}, entries, settings.timezone),
      filters: options.filters || {},
      summary: summary,
      insights: generateInsights(entries, summary),
      recommendations: generateRecommendations(summary),
      table: buildReportTable_(type, entries, settings)
    };

    let sheetName = null;
    if (options.createSheet) {
      sheetName = createReportSheet_(report, settings);
    }

    // The sidebar previews the first rows; the sheet has them all.
    report.table.totalRows = report.table.rows.length;
    report.table.rows = report.table.rows.slice(0, 10);
    return { success: true, report: report, sheetName: sheetName };
  } catch (error) {
    console.error('Error generating report:', error);
    return failure_(error.message || String(error));
  }
}

/** The type-specific table of a report: { title, headers, rows }. */
function buildReportTable_(type, entries, settings) {
  const tz = settings.timezone;
  if (type === 'detailed') {
    return {
      title: 'ALL FEEDBACK (NEWEST FIRST)',
      headers: ['Date', 'Customer', 'Email', 'Category', 'Sentiment', 'Score', 'Priority', 'Status', 'Feedback'],
      rows: sortNewestFirst_(entries).map(entry => [
        entry.timestamp ? formatStamp_(entry.timestamp, settings) : '',
        entry.customerName || 'Anonymous', entry.email, entry.category || 'Uncategorized', entry.label || 'Not scored yet',
        entry.score === '' ? '' : entry.score, entry.priority, entry.status, entry.text
      ])
    };
  }
  if (type === 'sentiment') {
    const dated = entries.filter(entry => entry.timestamp);
    const times = dated.map(entry => entry.timestamp.getTime());
    const weekly = times.length > 0 && Math.max.apply(null, times) - Math.min.apply(null, times) <= 120 * 24 * 60 * 60 * 1000;
    const buckets = {};
    dated.forEach(entry => {
      const key = weekly ? weekStart_(entry.timestamp, tz) : Utilities.formatDate(entry.timestamp, tz, 'yyyy-MM');
      if (!buckets[key]) buckets[key] = [];
      buckets[key].push(entry);
    });
    return {
      title: weekly ? 'SENTIMENT BY WEEK' : 'SENTIMENT BY MONTH',
      headers: [weekly ? 'Week starting' : 'Month', 'Total', 'Positive', 'Negative', 'Neutral', 'No signal', 'Average sentiment'],
      rows: Object.keys(buckets).sort().map(key => {
        const bucket = summarize_(buckets[key]);
        const label = weekly ? key : Utilities.formatDate(new Date(key + '-15T12:00:00Z'), 'UTC', 'MMMM yyyy');
        return [label, bucket.total, bucket.positive, bucket.negative, bucket.neutral, bucket.noSignal, bucket.avgSentiment];
      })
    };
  }
  if (type === 'categories') {
    const byCategory = {};
    entries.forEach(entry => {
      const category = entry.category || 'Uncategorized';
      if (!byCategory[category]) byCategory[category] = [];
      byCategory[category].push(entry);
    });
    return {
      title: 'FEEDBACK BY CATEGORY',
      headers: ['Category', 'Total', 'Share', 'Positive', 'Negative', 'Neutral', 'No signal', 'Average sentiment', 'Open items'],
      rows: Object.keys(byCategory)
        .sort((a, b) => byCategory[b].length - byCategory[a].length || a.localeCompare(b))
        .map(category => {
          const items = byCategory[category];
          const stats = summarize_(items);
          return [category, stats.total, Math.round((stats.total / entries.length) * 1000) / 10 + '%', stats.positive,
            stats.negative, stats.neutral, stats.noSignal, stats.avgSentiment, stats.open];
        })
    };
  }
  const summary = summarize_(entries);
  return {
    title: 'FEEDBACK BY CATEGORY',
    headers: ['Category', 'Count'],
    rows: topEntries_(summary.byCategory, 50).map(item => [item.name, item.count])
  };
}

/**
 * Generates insights from feedback data
 */
function generateInsights(data, summary) {
  const insights = [];
  if (!summary || summary.total === 0) return insights;

  // Sentiment insights
  const positiveRate = (summary.positive / summary.total * 100).toFixed(1);
  const negativeRate = (summary.negative / summary.total * 100).toFixed(1);
  const notes = [];
  if (summary.noSignal) notes.push(summary.noSignal + ' with no sentiment signal found');
  if (summary.unscored) notes.push(summary.unscored + ' not scored yet');
  insights.push({
    type: 'sentiment',
    title: 'Overall Sentiment',
    description: `${positiveRate}% positive, ${negativeRate}% negative feedback` + (notes.length ? ` (${notes.join(', ')})` : ''),
    value: positiveRate,
    trend: summary.avgSentiment > 0 ? 'positive' : summary.avgSentiment < 0 ? 'negative' : 'neutral'
  });

  // Category insights
  const topCategories = topEntries_(summary.byCategory, 3);
  if (topCategories.length > 0) {
    insights.push({
      type: 'category',
      title: 'Top Feedback Categories',
      description: topCategories.map(item => `${item.name}: ${item.count}`).join(', '),
      data: topCategories.map(item => [item.name, item.count])
    });
  }

  // Status insights
  if (summary.open > 0) {
    insights.push({
      type: 'status',
      title: 'Open Feedback',
      description: `${summary.open} feedback item(s) are New or In Progress`,
      value: summary.open,
      priority: summary.open > 10 ? 'high' : 'medium'
    });
  }

  const urgent = data.filter(entry => entry.label === 'Negative' && OPEN_STATUSES.indexOf(entry.status) >= 0 &&
    (entry.priority === 'High' || entry.priority === 'Critical')).length;
  if (urgent > 0) {
    insights.push({
      type: 'urgent',
      title: 'Urgent Negative Feedback',
      description: `${urgent} open negative item(s) have High or Critical priority`,
      value: urgent,
      priority: 'high'
    });
  }

  return insights;
}

/**
 * Generates recommendations based on feedback analysis
 */
function generateRecommendations(summary) {
  const recommendations = [];
  if (!summary || summary.total === 0) return recommendations;

  if (summary.negative > summary.positive) {
    recommendations.push({
      priority: 'high',
      title: 'Address Negative Feedback',
      description: 'Negative feedback outweighs positive. Review and respond to critical issues.',
      action: 'Review negative feedback and create action plan'
    });
  }

  const newCount = summary.byStatus['New'] || 0;
  if (newCount > 5) {
    recommendations.push({
      priority: 'medium',
      title: 'Process Pending Feedback',
      description: `${newCount} feedback items are waiting for review.`,
      action: 'Assign and categorize pending feedback'
    });
  }

  if (summary.unscored > 0) {
    recommendations.push({
      priority: 'low',
      title: 'Score Remaining Feedback',
      description: `${summary.unscored} item(s) have no sentiment yet.`,
      action: 'Run Analyze Sentiment'
    });
  }

  const topCategory = topEntries_(summary.byCategory, 1)[0];
  if (topCategory && topCategory.count > summary.total * 0.3 && summary.total >= 3) {
    recommendations.push({
      priority: 'medium',
      title: `Focus on ${topCategory.name}`,
      description: `${topCategory.name} represents ${((topCategory.count / summary.total) * 100).toFixed(1)}% of feedback.`,
      action: `Prioritize improvements in ${topCategory.name} category`
    });
  }

  return recommendations;
}

/**
 * Creates a report sheet with feedback analysis. Every report gets a new sheet with a unique name.
 * @return {string} the new sheet's name
 */
function createReportSheet_(report, settings) {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  const baseName = 'Feedback Report ' + Utilities.formatDate(new Date(), settings.timezone, 'yyyy-MM-dd HH.mm');
  let sheetName = baseName;
  for (let n = 2; spreadsheet.getSheetByName(sheetName); n++) sheetName = baseName + ' (' + n + ')';
  const sheet = spreadsheet.insertSheet(sheetName);

  let currentRow = 1;
  sheet.getRange(currentRow, 1).setValue('FEEDBACK ANALYSIS REPORT: ' + report.title.toUpperCase())
    .setFontSize(16).setFontWeight('bold');
  currentRow++;
  sheet.getRange(currentRow, 1, 4, 2).setValues([
    ['Generated', report.generatedLabel],
    ['Time zone', report.timeZoneLabel],
    ['Period', report.periodLabel],
    ['Sentiment method', sentimentMethodSummary_()]
  ].map(textRow_));
  currentRow += 5;

  const summary = report.summary;
  currentRow = writeReportBlock_(sheet, currentRow, 'SUMMARY', null, [
    ['Total Feedback', summary.total],
    ['Positive', summary.positive],
    ['Negative', summary.negative],
    ['Neutral', summary.neutral],
    ['No sentiment signal found', summary.noSignal],
    ['Not scored yet', summary.unscored],
    ['Average Sentiment', summary.avgSentiment],
    ['Open (New or In Progress)', summary.open]
  ]);
  currentRow = writeReportBlock_(sheet, currentRow, report.table.title, report.table.headers, report.table.rows);
  currentRow = writeReportBlock_(sheet, currentRow, 'KEY INSIGHTS', null,
    report.insights.map(insight => [insight.title, insight.description]));
  writeReportBlock_(sheet, currentRow, 'RECOMMENDATIONS', ['Priority', 'Recommendation', 'Details', 'Action'],
    report.recommendations.map(rec => [rec.priority, rec.title, rec.description, rec.action]));

  sheet.autoResizeColumns(1, Math.max(4, report.table.headers.length));
  spreadsheet.setActiveSheet(sheet);
  return sheetName;
}

/** Writes a titled block of rows in one call; text that looks like a formula stays text. */
function writeReportBlock_(sheet, startRow, title, headers, rows) {
  sheet.getRange(startRow, 1).setValue(title).setFontWeight('bold').setBackground('#e8f0fe');
  const row = startRow + 1;
  const body = (headers ? [headers] : []).concat(rows.length ? rows : [['None']]);
  const width = Math.max.apply(null, body.map(cells => cells.length));
  const grid = body.map(cells => {
    const padded = cells.slice();
    while (padded.length < width) padded.push('');
    return textRow_(padded);
  });
  sheet.getRange(row, 1, grid.length, width).setValues(grid);
  if (headers) sheet.getRange(row, 1, 1, width).setFontWeight('bold');
  return row + grid.length + 1;
}

/**
 * Updates feedback status
 * @param {number} rowNumber - sheet row of the feedback (2 or more)
 * @param {string} status - New | In Progress | Resolved | Closed
 * @param {string=} assignedTo
 * @param {string=} response - stored with today's date as Response Date
 * @return {Object} { success } or { success: false, error }
 */
function updateFeedbackStatus(rowNumber, status, assignedTo, response) {
  try {
    if (STATUSES.indexOf(status) === -1) return failure_('Status must be one of: ' + STATUSES.join(', ') + '.');
    return withDocumentLock_(() => {
      const feedback = readFeedback_();
      if (feedback.error) return failure_(feedback.error);
      const row = Number(rowNumber);
      const entry = feedback.entries.filter(item => item.row === row)[0];
      if (!entry) return failure_('Feedback row ' + rowNumber + ' was not found. Refresh the dashboard and try again.');

      const sheet = feedback.sheet;
      const columns = feedback.columns;
      sheet.getRange(row, columns.Status + 1).setValue(status);
      if (assignedTo && columns['Assigned To'] !== undefined) {
        sheet.getRange(row, columns['Assigned To'] + 1).setValue(sanitizeCellValue_(cleanText_(assignedTo, 200)));
      }
      if (response && columns.Response !== undefined) {
        sheet.getRange(row, columns.Response + 1).setValue(sanitizeCellValue_(cleanText_(response, 50000)));
        if (columns['Response Date'] !== undefined) sheet.getRange(row, columns['Response Date'] + 1).setValue(new Date());
      }
      return { success: true, row: row, status: status };
    });
  } catch (error) {
    console.error('Error updating feedback status:', error);
    return failure_(error.message || String(error));
  }
}

/**
 * Gets feedback categories and tags
 * @return {Object} { categories, tags, sources, statuses, priorities }
 */
function getFeedbackMetadata() {
  try {
    const feedback = readFeedback_();
    const categories = Object.keys(CATEGORY_KEYWORDS).concat([DEFAULT_CATEGORY]);
    const tags = [];
    const sources = [];
    (feedback.entries || []).forEach(entry => {
      if (entry.category && categories.indexOf(entry.category) === -1) categories.push(entry.category);
      String(entry.tags).split(',').map(tag => tag.trim()).forEach(tag => {
        if (tag && tags.indexOf(tag) === -1) tags.push(tag);
      });
      if (entry.source && sources.indexOf(entry.source) === -1) sources.push(entry.source);
    });
    return { categories: categories, tags: tags.sort(), sources: sources, statuses: STATUSES, priorities: PRIORITIES };
  } catch (error) {
    console.error('Error getting feedback metadata:', error);
    return { categories: [], tags: [], sources: [], statuses: STATUSES, priorities: PRIORITIES };
  }
}

/**
 * Quick menu functions
 */
function importFromForm() {
  const ui = SpreadsheetApp.getUi();
  const response = ui.prompt('Import from Google Form',
    'Enter the Google Form URL (the form editor address, ending in /edit):', ui.ButtonSet.OK_CANCEL);

  if (response.getSelectedButton() === ui.Button.OK) {
    const result = importFromGoogleForm(response.getResponseText());

    if (result.success) {
      ui.alert('Import finished', describeImport_(result), ui.ButtonSet.OK);
    } else {
      ui.alert('Import failed', result.error, ui.ButtonSet.OK);
    }
  }
}

function analyzeSentiment() {
  const result = analyzeFeedbackSentiment();
  const ui = SpreadsheetApp.getUi();

  if (result.success) {
    ui.alert('Sentiment analysis', result.processed > 0
      ? `Scored sentiment for ${result.processed} feedback entries.`
      : 'Every feedback entry already has a sentiment. Clear a Sentiment Label cell to score that row again.', ui.ButtonSet.OK);
  } else {
    ui.alert('Sentiment analysis', result.error, ui.ButtonSet.OK);
  }
}

function generateReport() {
  const result = generateFeedbackReport({ type: 'summary', createSheet: true });
  const ui = SpreadsheetApp.getUi();

  if (result.success) {
    ui.alert('Report created', `The summary report is in the sheet "${result.sheetName}". ` +
      'Open the Feedback Manager for detailed, sentiment-trend and category reports.', ui.ButtonSet.OK);
  } else {
    ui.alert('Report', result.error, ui.ButtonSet.OK);
  }
}

function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

/* ===========================================================================
 * Shared helpers: UI access, destructive guard, per-document settings
 * =========================================================================== */

/**
 * Returns the spreadsheet UI, or null when there is no UI context
 * (installable triggers, API executions). Callers must treat null as
 * "cannot ask the user".
 */
function getUiSafe_() {
  try {
    return SpreadsheetApp.getUi();
  } catch (e) {
    return null;
  }
}

/**
 * Guards routines that rebuild a sheet from scratch.
 * Returns { proceed: boolean, message: string }. Silent when there is nothing
 * to lose. When the sheets already hold data the user must confirm, and
 * without a UI context nothing is destroyed.
 */
function confirmDestructiveSetup_(spreadsheet, sheetNames, replacementDescription) {
  const populated = [];

  sheetNames.forEach(function (name) {
    const sheet = spreadsheet.getSheetByName(name);
    if (!sheet) return;
    const rows = sheet.getLastRow() - 1;
    if (rows > 0) {
      populated.push('• ' + name + ' — ' + rows + ' row' + (rows === 1 ? '' : 's'));
    }
  });

  if (populated.length === 0) {
    return { proceed: true, message: '' };
  }

  const ui = getUiSafe_();
  if (!ui) {
    return {
      proceed: false,
      message: 'Nothing was written: ' + sheetNames.join(', ') + ' already holds data and ' +
        'there is no UI available to confirm replacing it. Run this from the FeedbackFlow menu.'
    };
  }

  const response = ui.alert('Existing data will be erased',
    'This rebuilds the following sheets from scratch. The rows below will be ' +
    'permanently erased and replaced with ' + (replacementDescription || 'newly generated output') + ':\n\n' +
    populated.join('\n') +
    '\n\nThis cannot be undone. Continue?',
    ui.ButtonSet.YES_NO);

  if (response !== ui.Button.YES) {
    return { proceed: false, message: 'Cancelled. No sheet was changed.' };
  }

  return { proceed: true, message: '' };
}

/**
 * Reads the per-document settings. The time zone falls back to the
 * spreadsheet's own zone, then the script's — never a hardcoded one.
 */
function readSettings_() {
  const properties = PropertiesService.getDocumentProperties();

  let timezone = properties.getProperty(PROP_TIMEZONE);
  let timezoneSource = 'chosen in FeedbackFlow settings';
  if (!timezone) {
    timezone = SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone();
    timezoneSource = 'this spreadsheet file setting';
  }
  if (!timezone) {
    timezone = userTimeZone_();
    timezoneSource = 'the script time zone';
  }

  let dateFormat = properties.getProperty(PROP_DATE_FORMAT);
  if (DATE_FORMAT_CHOICES.indexOf(dateFormat) === -1) dateFormat = DATE_FORMAT_CHOICES[0];

  let minSupport = parseInt(properties.getProperty(PROP_MIN_SUPPORT), 10);
  if (!(minSupport >= 1)) minSupport = 2;

  return {
    timezone: timezone,
    timezoneSource: timezoneSource,
    dateFormat: dateFormat,
    minSupport: minSupport
  };
}

/**
 * Formats a date in the document's chosen zone and pattern.
 */
function formatStamp_(date, settings) {
  return Utilities.formatDate(date, settings.timezone, settings.dateFormat);
}

/**
 * Settings for the sidebar, including the zone actually in effect and where
 * it came from.
 */
function getFeedbackFlowSettings() {
  try {
    const settings = readSettings_();
    return {
      success: true,
      settings: settings,
      dateFormats: DATE_FORMAT_CHOICES,
      sampleStamp: formatStamp_(new Date(), settings)
    };
  } catch (error) {
    return { success: false, error: error.toString() };
  }
}

/**
 * Saves the time zone, date format and minimum theme support for this document.
 */
function saveFeedbackFlowSettings(settings) {
  try {
    const input = settings || {};
    const properties = PropertiesService.getDocumentProperties();

    // An empty value, or the spreadsheet's own zone, removes the override so the add-on keeps
    // following the spreadsheet's time zone setting.
    const timezone = String(input.timezone || '').trim();
    if (input.timezone !== undefined) {
      if (!timezone || timezone === SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone()) {
        properties.deleteProperty(PROP_TIMEZONE);
      } else {
        // Apps Script may treat an unknown zone name as GMT without complaining, so the name must
        // at least have the Area/City shape; the sidebar then shows an example stamp to check.
        let recognised = /^(UTC|GMT|Etc\/[A-Za-z0-9+\-]+|[A-Za-z_]+(\/[A-Za-z0-9_+\-]+){1,2})$/.test(timezone);
        if (recognised) {
          try {
            Utilities.formatDate(new Date(), timezone, 'yyyy');
          } catch (zoneError) {
            recognised = false;
          }
        }
        if (!recognised) {
          return { success: false, error: 'Google Sheets does not recognise the time zone "' + timezone + '". Use a name such as Europe/Paris or America/Bogota.' };
        }
        properties.setProperty(PROP_TIMEZONE, timezone);
      }
    }

    const dateFormat = String(input.dateFormat || '').trim();
    if (dateFormat) {
      if (DATE_FORMAT_CHOICES.indexOf(dateFormat) === -1) {
        return { success: false, error: 'Pick one of the offered date formats.' };
      }
      properties.setProperty(PROP_DATE_FORMAT, dateFormat);
    }

    if (input.minSupport !== undefined && input.minSupport !== '') {
      const minSupport = parseInt(input.minSupport, 10);
      if (!(minSupport >= 1)) {
        return { success: false, error: 'Minimum support must be a whole number of rows, 1 or more.' };
      }
      properties.setProperty(PROP_MIN_SUPPORT, String(minSupport));
    }

    const saved = readSettings_();
    return { success: true, settings: saved, sampleStamp: formatStamp_(new Date(), saved) };
  } catch (error) {
    return { success: false, error: error.toString() };
  }
}

/* ===========================================================================
 * Theme clustering by term frequency
 * =========================================================================== */

/**
 * Words dropped before counting: they say nothing about what a comment is
 * about.
 */
function themeStopwords_() {
  const words = ('a about above after again against all also am an and any are as at be because been before being ' +
    'below between both but by can cant cannot could couldnt did didnt do does doesnt doing dont down during each ' +
    'few for from further had hadnt has hasnt have havent having he her here hers herself him himself his how i if ' +
    'in into is isnt it its itself just me more most my myself no nor not now of off on once only or other ought ' +
    'our ours ourselves out over own same she should shouldnt so some such than that thats the their theirs them ' +
    'themselves then there these they this those through to too under until up very was wasnt we were werent what ' +
    'when where which while who whom why will with wont would wouldnt you your yours yourself yourselves ' +
    'im ive youre theyre weve get got getting go going one two three lot lots really quite thing things stuff ' +
    'much many make makes made need needs needed want wants take takes come comes said say says know knows think ' +
    'still even ever never always else yet still able way ways time times day days able let put keep still ' +
    'thank thanks please hi hello dear regards sincerely').split(/\s+/);
  const map = {};
  words.forEach(function (w) { if (w) map[w] = true; });
  return map;
}

/**
 * Content tokens with their position, so bigrams only join words that really
 * were next to each other.
 */
function themeTokens_(text) {
  const stopwords = themeStopwords_();
  const raw = String(text == null ? '' : text).toLowerCase().split(/[^a-z0-9'\u2019]+/);
  const tokens = [];

  raw.forEach(function (piece, position) {
    const word = piece.replace(/['\u2019]/g, '');
    if (!word) return;
    if (word.length < 3) return;
    if (/^\d+$/.test(word)) return;
    if (stopwords[word]) return;
    tokens.push({ word: word, position: position });
  });

  return tokens;
}

/**
 * Groups feedback rows into themes by how often a term appears across rows.
 * Every count is the true number of rows containing that term.
 */
function analyzeFeedbackThemes(options) {
  try {
    const opts = options || {};
    const settings = readSettings_();
    const sheet = getFeedbackSheetIfExists_();
    const values = sheet ? sheet.getDataRange().getValues() : [];

    if (values.length <= 1) {
      return { success: false, error: 'No feedback rows found in "' + FEEDBACK_SHEET_NAME + '".' };
    }

    const headers = values[0];
    const textCol = headers.indexOf('Feedback Text');
    if (textCol < 0) {
      return { success: false, error: 'The "Feedback Text" column is missing from "' + FEEDBACK_SHEET_NAME + '".' };
    }

    const rows = [];
    for (let i = 1; i < values.length; i++) {
      const text = values[i][textCol];
      if (text === '' || text == null) continue;
      rows.push({ rowNumber: i + 1, text: String(text) });
    }

    if (!rows.length) {
      return { success: false, error: 'Every row in "' + FEEDBACK_SHEET_NAME + '" has an empty Feedback Text cell.' };
    }

    let minSupport = parseInt(opts.minSupport, 10);
    if (!(minSupport >= 1)) minSupport = settings.minSupport;
    let maxThemes = parseInt(opts.maxThemes, 10);
    if (!(maxThemes >= 1)) maxThemes = 12;
    if (maxThemes > 30) maxThemes = 30;

    // Rows that contain each term. Document frequency, so one row shouting the
    // same word ten times still counts once.
    const unigramRows = {};
    const bigramRows = {};

    rows.forEach(function (row, index) {
      const tokens = themeTokens_(row.text);
      const seenUnigram = {};
      const seenBigram = {};

      tokens.forEach(function (token, position) {
        if (!seenUnigram[token.word]) {
          seenUnigram[token.word] = true;
          (unigramRows[token.word] = unigramRows[token.word] || []).push(index);
        }
        const next = tokens[position + 1];
        if (next && next.position === token.position + 1) {
          const phrase = token.word + ' ' + next.word;
          if (!seenBigram[phrase]) {
            seenBigram[phrase] = true;
            (bigramRows[phrase] = bigramRows[phrase] || []).push(index);
          }
        }
      });
    });

    // Score each row once and reuse it for every theme it belongs to.
    const analyses = rows.map(function (row) { return performSentimentAnalysis(row.text); });

    const total = rows.length;
    const candidates = [];

    const collect = function (map, kind) {
      Object.keys(map).forEach(function (term) {
        const matchingRows = map[term];
        if (matchingRows.length < minSupport) return;
        // Frequency, damped for terms that appear in nearly every row: those
        // describe the whole data set rather than a theme within it.
        const weight = matchingRows.length * Math.log((total + 1) / matchingRows.length);
        candidates.push({ term: term, kind: kind, rows: matchingRows, weight: weight });
      });
    };
    collect(unigramRows, 'word');
    collect(bigramRows, 'phrase');

    candidates.sort(function (a, b) {
      if (b.weight !== a.weight) return b.weight - a.weight;
      if (b.rows.length !== a.rows.length) return b.rows.length - a.rows.length;
      return a.term.localeCompare(b.term);
    });

    const themes = [];
    const acceptedPhrases = [];

    for (let c = 0; c < candidates.length && themes.length < maxThemes; c++) {
      const candidate = candidates[c];

      // A single word that only ever appears inside an already-accepted phrase
      // is the same theme said twice.
      if (candidate.kind === 'word') {
        let covered = false;
        acceptedPhrases.forEach(function (phrase) {
          if (phrase.rows.length !== candidate.rows.length) return;
          if (phrase.term.split(' ').indexOf(candidate.term) === -1) return;
          covered = true;
        });
        if (covered) continue;
      } else {
        acceptedPhrases.push(candidate);
      }

      const mix = { Positive: 0, Neutral: 0, Negative: 0, 'No Signal': 0 };
      const examples = [];
      candidate.rows.forEach(function (rowIndex) {
        const label = analyses[rowIndex].label;
        if (mix[label] === undefined) mix[label] = 0;
        mix[label]++;
        if (examples.length < 3) examples.push(excerpt_(rows[rowIndex].text));
      });

      themes.push({
        term: candidate.term,
        kind: candidate.kind,
        count: candidate.rows.length,
        sharePercent: Math.round((candidate.rows.length / total) * 1000) / 10,
        positive: mix.Positive,
        neutral: mix.Neutral,
        negative: mix.Negative,
        noSignal: mix['No Signal'],
        rowNumbers: candidate.rows.slice(0, 25).map(function (i) { return rows[i].rowNumber; }),
        examples: examples
      });
    }

    let sheetResult = { written: false, message: 'The theme sheet was not written because you did not ask for it.' };
    if (opts.writeSheet !== false) {
      sheetResult = writeThemesSheet_(themes, {
        total: total,
        minSupport: minSupport,
        settings: settings
      });
    }

    return {
      success: true,
      themes: themes,
      analysedRows: total,
      minSupport: minSupport,
      maxThemes: maxThemes,
      candidateTerms: candidates.length,
      sheetWritten: sheetResult.written,
      sheetName: THEMES_SHEET_NAME,
      sheetMessage: sheetResult.message,
      method: sentimentMethodSummary_()
    };
  } catch (error) {
    console.error('Error clustering themes:', error);
    return { success: false, error: error.toString() };
  }
}

/**
 * Single-line excerpt of a real feedback row.
 */
function excerpt_(text) {
  const flat = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
  return flat.length > 160 ? flat.substring(0, 160) + '...' : flat;
}

/**
 * Writes the theme table in one setValues call.
 */
function writeThemesSheet_(themes, meta) {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  const confirmation = confirmDestructiveSetup_(spreadsheet, [THEMES_SHEET_NAME],
    'the theme table generated from the current feedback rows');
  if (!confirmation.proceed) {
    return { written: false, message: confirmation.message };
  }

  let sheet = spreadsheet.getSheetByName(THEMES_SHEET_NAME);
  if (!sheet) {
    sheet = spreadsheet.insertSheet(THEMES_SHEET_NAME);
  } else {
    sheet.clear();
  }

  const columns = 11;
  const pad = function (row) {
    const out = row.slice();
    while (out.length < columns) out.push('');
    return out.slice(0, columns);
  };

  const block = [];
  block.push(pad(['FEEDBACK THEMES']));
  block.push(pad(['Generated', formatStamp_(new Date(), meta.settings), 'Time zone: ' + meta.settings.timezone + ' (' + meta.settings.timezoneSource + ')']));
  block.push(pad(['Feedback rows analysed', meta.total]));
  block.push(pad(['Minimum support', meta.minSupport + ' row' + (meta.minSupport === 1 ? '' : 's') + ' — terms below this are not listed']));
  block.push(pad(['Ranking', 'How many rows contain the term, damped for terms that appear in nearly every row']));
  block.push(pad(['Sentiment method', sentimentMethodSummary_()]));
  block.push(pad([]));
  block.push(pad(['Theme', 'Type', 'Rows', 'Share of rows %', 'Positive', 'Neutral', 'Negative', 'No signal', 'Example 1', 'Example 2', 'Example 3']));

  const headerRowIndex = block.length;

  if (!themes.length) {
    block.push(pad(['No term reached the minimum support of ' + meta.minSupport + ' rows.']));
  } else {
    themes.forEach(function (theme) {
      block.push(pad([
        theme.term, theme.kind, theme.count, theme.sharePercent,
        theme.positive, theme.neutral, theme.negative, theme.noSignal,
        theme.examples[0] || '', theme.examples[1] || '', theme.examples[2] || ''
      ]));
    });
  }

  sheet.getRange(1, 1, block.length, columns).setValues(block.map(textRow_));
  sheet.getRange(1, 1, 1, columns).setFontWeight('bold');
  sheet.getRange(headerRowIndex, 1, 1, columns).setFontWeight('bold');
  sheet.getRange(headerRowIndex, 1, 1, columns).setBackground('#e8f0fe');
  sheet.setFrozenRows(headerRowIndex);

  return {
    written: true,
    message: 'Wrote ' + themes.length + ' theme' + (themes.length === 1 ? '' : 's') + ' to "' + THEMES_SHEET_NAME + '".'
  };
}

/* ===========================================================================
 * Net Promoter Score
 * =========================================================================== */

/**
 * Column names the user can pick as the NPS score column.
 */
function getFeedbackColumnOptions() {
  try {
    const sheet = getFeedbackSheetIfExists_();
    const lastColumn = sheet ? sheet.getLastColumn() : 0;
    if (lastColumn < 1) {
      return { success: false, error: 'The "' + FEEDBACK_SHEET_NAME + '" sheet has no header row yet.' };
    }
    const headers = sheet.getRange(1, 1, 1, lastColumn).getValues()[0];
    const columns = [];
    headers.forEach(function (header) {
      const name = String(header == null ? '' : header).trim();
      if (name && columns.indexOf(name) === -1) columns.push(name);
    });
    const likely = columns.filter(function (name) {
      return /score|rating|rate|nps|recommend/i.test(name) && !/sentiment/i.test(name);
    });
    return { success: true, columns: columns, likely: likely };
  } catch (error) {
    return { success: false, error: error.toString() };
  }
}

/**
 * Net Promoter Score from a column the user picks. Refuses rather than
 * rescaling when the column is not on the 0-10 scale NPS is defined on.
 */
function computeNpsReport(config) {
  try {
    const cfg = config || {};
    const columnName = String(cfg.scoreColumn || '').trim();
    if (!columnName) {
      return { success: false, error: 'Choose the column that holds the 0-10 "how likely are you to recommend us" score.' };
    }

    const settings = readSettings_();
    const sheet = getFeedbackSheetIfExists_();
    const values = sheet ? sheet.getDataRange().getValues() : [];
    if (values.length <= 1) {
      return { success: false, error: 'No feedback rows found in "' + FEEDBACK_SHEET_NAME + '".' };
    }

    const headers = values[0].map(function (header) { return String(header == null ? '' : header).trim(); });
    const column = headers.indexOf(columnName);
    if (column < 0) {
      return { success: false, error: 'There is no column named "' + columnName + '" in "' + FEEDBACK_SHEET_NAME + '".' };
    }

    const unusable = { blank: 0, notNumeric: 0, notWhole: 0, aboveTen: 0, belowZero: 0 };
    const scores = [];

    for (let i = 1; i < values.length; i++) {
      const cell = values[i][column];
      if (cell === '' || cell == null) { unusable.blank++; continue; }

      let value;
      if (typeof cell === 'number') {
        value = cell;
      } else {
        const text = String(cell).trim();
        value = text === '' ? NaN : Number(text);
      }

      if (!isFinite(value)) { unusable.notNumeric++; continue; }
      if (Math.round(value) !== value) { unusable.notWhole++; continue; }
      if (value < 0) { unusable.belowZero++; continue; }
      if (value > 10) { unusable.aboveTen++; continue; }
      scores.push(value);
    }

    const unusableTotal = unusable.blank + unusable.notNumeric + unusable.notWhole +
      unusable.aboveTen + unusable.belowZero;

    const unusableReasons = [];
    if (unusable.blank) unusableReasons.push(unusable.blank + ' empty');
    if (unusable.notNumeric) unusableReasons.push(unusable.notNumeric + ' not a number');
    if (unusable.notWhole) unusableReasons.push(unusable.notWhole + ' not a whole number');
    if (unusable.aboveTen) unusableReasons.push(unusable.aboveTen + ' above 10');
    if (unusable.belowZero) unusableReasons.push(unusable.belowZero + ' below 0');

    if (!scores.length) {
      return {
        success: false,
        error: 'No usable 0-10 values in "' + columnName + '". Rows skipped: ' +
          (unusableReasons.join(', ') || 'none') + '.',
        unusable: unusable,
        unusableTotal: unusableTotal,
        unusableReasons: unusableReasons
      };
    }

    const highest = Math.max.apply(null, scores);
    const lowest = Math.min.apply(null, scores);

    // NPS is defined on 0-10. A column that never leaves 1-5 is a different
    // scale, and stretching it would change what respondents said.
    if (scores.length >= 3 && highest <= 5) {
      return {
        success: false,
        scaleMismatch: true,
        error: 'Column "' + columnName + '" only holds values from ' + lowest + ' to ' + highest +
          '. NPS is defined on a 0-10 scale, and this does not look like one. Rescaling would change ' +
          'what respondents actually said, so nothing was calculated. Pick a 0-10 column, or convert the ' +
          'scale yourself and store it in its own column first.',
        observedRange: { lowest: lowest, highest: highest },
        responseCount: scores.length,
        unusable: unusable,
        unusableTotal: unusableTotal,
        unusableReasons: unusableReasons
      };
    }

    let promoters = 0;
    let passives = 0;
    let detractors = 0;
    scores.forEach(function (value) {
      if (value >= 9) promoters++;
      else if (value >= 7) passives++;
      else detractors++;
    });

    const responseCount = scores.length;
    const promoterPercent = (promoters / responseCount) * 100;
    const passivePercent = (passives / responseCount) * 100;
    const detractorPercent = (detractors / responseCount) * 100;
    const nps = Math.round(promoterPercent - detractorPercent);

    const report = {
      success: true,
      scoreColumn: columnName,
      nps: nps,
      responseCount: responseCount,
      promoters: promoters,
      passives: passives,
      detractors: detractors,
      promoterPercent: Math.round(promoterPercent * 10) / 10,
      passivePercent: Math.round(passivePercent * 10) / 10,
      detractorPercent: Math.round(detractorPercent * 10) / 10,
      observedRange: { lowest: lowest, highest: highest },
      unusable: unusable,
      unusableTotal: unusableTotal,
      unusableReasons: unusableReasons,
      rowsRead: values.length - 1
    };

    let sheetResult = { written: false, message: 'The NPS sheet was not written because you did not ask for it.' };
    if (cfg.writeSheet !== false) {
      sheetResult = writeNpsSheet_(report, settings);
    }
    report.sheetWritten = sheetResult.written;
    report.sheetName = NPS_SHEET_NAME;
    report.sheetMessage = sheetResult.message;

    return report;
  } catch (error) {
    console.error('Error computing NPS:', error);
    return { success: false, error: error.toString() };
  }
}

/**
 * Writes the NPS summary in one setValues call.
 */
function writeNpsSheet_(report, settings) {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  const confirmation = confirmDestructiveSetup_(spreadsheet, [NPS_SHEET_NAME],
    'the NPS summary generated from the current feedback rows');
  if (!confirmation.proceed) {
    return { written: false, message: confirmation.message };
  }

  let sheet = spreadsheet.getSheetByName(NPS_SHEET_NAME);
  if (!sheet) {
    sheet = spreadsheet.insertSheet(NPS_SHEET_NAME);
  } else {
    sheet.clear();
  }

  const columns = 3;
  const pad = function (row) {
    const out = row.slice();
    while (out.length < columns) out.push('');
    return out.slice(0, columns);
  };

  const block = [
    pad(['NET PROMOTER SCORE']),
    pad(['Generated', formatStamp_(new Date(), settings), 'Time zone: ' + settings.timezone + ' (' + settings.timezoneSource + ')']),
    pad(['Score column', report.scoreColumn]),
    pad([]),
    pad(['NPS', report.nps, 'promoters % minus detractors %, rounded to a whole number']),
    pad(['Responses used', report.responseCount, 'rows holding a whole number from 0 to 10']),
    pad([]),
    pad(['Group', 'Rows', 'Share %']),
    pad(['Promoters (9-10)', report.promoters, report.promoterPercent]),
    pad(['Passives (7-8)', report.passives, report.passivePercent]),
    pad(['Detractors (0-6)', report.detractors, report.detractorPercent]),
    pad([]),
    pad(['Rows read', report.rowsRead]),
    pad(['Rows unusable', report.unusableTotal, report.unusableReasons.join(', ') || 'none']),
    pad(['Observed range', report.observedRange.lowest + ' to ' + report.observedRange.highest])
  ];

  sheet.getRange(1, 1, block.length, columns).setValues(block.map(textRow_));
  sheet.getRange(1, 1, 1, columns).setFontWeight('bold');
  sheet.getRange(8, 1, 1, columns).setFontWeight('bold');
  sheet.getRange(8, 1, 1, columns).setBackground('#e8f0fe');

  return { written: true, message: 'Wrote the NPS summary to "' + NPS_SHEET_NAME + '".' };
}

/* ===========================================================================
 * Menu entry points
 * =========================================================================== */

function runThemeClusteringFromMenu() {
  const result = analyzeFeedbackThemes({});
  const ui = getUiSafe_();
  if (!ui) return;

  if (!result.success) {
    ui.alert('Theme clustering', result.error, ui.ButtonSet.OK);
    return;
  }

  const lines = result.themes.slice(0, 8).map(function (theme) {
    return '• ' + theme.term + ' — ' + theme.count + ' row' + (theme.count === 1 ? '' : 's') +
      ' (' + theme.positive + ' positive, ' + theme.neutral + ' neutral, ' +
      theme.negative + ' negative, ' + theme.noSignal + ' no signal)';
  });

  ui.alert('Theme clustering',
    result.analysedRows + ' feedback rows read. Minimum support: ' + result.minSupport + ' rows.\n\n' +
    (lines.length ? lines.join('\n') : 'No term reached the minimum support.') +
    '\n\n' + result.sheetMessage,
    ui.ButtonSet.OK);
}

function runNpsFromMenu() {
  const ui = getUiSafe_();
  if (!ui) return;

  const options = getFeedbackColumnOptions();
  const hint = options.success ? '\n\nColumns available: ' + options.columns.join(', ') : '';

  const response = ui.prompt('Calculate NPS',
    'Type the name of the column holding the 0-10 recommendation score:' + hint,
    ui.ButtonSet.OK_CANCEL);

  if (response.getSelectedButton() !== ui.Button.OK) return;

  const result = computeNpsReport({ scoreColumn: response.getResponseText() });

  if (!result.success) {
    ui.alert('NPS', result.error, ui.ButtonSet.OK);
    return;
  }

  ui.alert('NPS',
    'NPS ' + result.nps + ' from ' + result.responseCount + ' responses.\n\n' +
    'Promoters (9-10): ' + result.promoters + '\n' +
    'Passives (7-8): ' + result.passives + '\n' +
    'Detractors (0-6): ' + result.detractors + '\n\n' +
    'Rows unusable: ' + result.unusableTotal +
    (result.unusableReasons.length ? ' (' + result.unusableReasons.join(', ') + ')' : '') +
    '\n\n' + result.sheetMessage,
    ui.ButtonSet.OK);
}
/**
 * Neutralises spreadsheet formula injection on the way into a cell.
 *
 * A cell whose value starts with = + - or @ is a formula, not text. Anything
 * that reached this add-on from outside — something typed into a form, pasted
 * from a spreadsheet, imported from a file — would otherwise be written as a
 * LIVE formula: =IMPORTXML(...) can post a neighbouring cell to another site,
 * and =HYPERLINK(...) puts a link in the sheet that its owner never wrote.
 *
 * A leading apostrophe tells Sheets to store the value as literal text. The
 * apostrophe is a formatting marker, not part of the value, so what the user
 * typed is what they read back.
 */
function sanitizeCellValue_(value) {
  if (typeof value !== 'string') {
    return value;
  }
  // A plain number, signed or not, cannot be a formula. Left alone so "-2"
  // stays a number rather than becoming text.
  if (/^[+-]?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(value.trim())) {
    return value;
  }
  // The formula parser ignores leading whitespace, so look past it.
  if (/^\s*[=+\-@]/.test(value)) {
    return "'" + value;
  }
  return value;
}

/**
 * Text that must stay text in a generated sheet: a date such as "2026-11-02", a time stamp, a
 * month name or a percentage would otherwise be converted to a date or number by Sheets and shown
 * in the spreadsheet's format instead of the one chosen. A leading apostrophe stores the value as
 * literal text (and also neutralises anything that looks like a formula).
 */
function textCell_(value) {
  return typeof value === 'string' && value !== '' ? "'" + value : value;
}

/**
 * textCell_ across one row.
 */
function textRow_(row) {
  return (row || []).map(textCell_);
}



/**
 * The timezone the user is actually looking at.
 *
 * Session.getScriptTimeZone() returns whatever the manifest pins, which is one
 * fixed zone for everyone. Rendering a date with it shows the wrong time to
 * every user outside that zone, and near midnight the wrong DAY — a wrong
 * invoice date, a wrong due date. The spreadsheet's own timezone is the one the
 * user set and the one the sheet displays, so dates are rendered in that.
 *
 * The script zone is used only where there is no active spreadsheet at all (an
 * installable trigger, an API execution), because nothing better exists there.
 */
function userTimeZone_() {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    if (ss) return ss.getSpreadsheetTimeZone();
  } catch (error) {
    // no active spreadsheet; fall back below
  }
  return Session.getScriptTimeZone();
}


/**
 * Runs once, the moment the add-on is installed.
 *
 * Without this the menu only appears the next time the file is opened, so a
 * new user installs the add-on, looks at an unchanged spreadsheet, and
 * reasonably concludes it is broken. onOpen builds the same menu, so this
 * simply runs it now.
 */
function onInstall(e) {
  onOpen(e);
}

/* ===========================================================================
 * Feedback sheet reading and writing helpers
 * =========================================================================== */

/**
 * Reads the feedback sheet into entries ({ row, timestamp, text, label, ... }). Does not create the
 * sheet: when it is missing, entries is empty.
 * @return {{sheet: ?Sheet, columns: Object, entries: Object[], rowCount: number, error: ?string}}
 */
function readFeedback_() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(FEEDBACK_SHEET_NAME);
  if (!sheet) return { sheet: null, columns: {}, entries: [], rowCount: 0, error: null };
  let columns;
  try {
    columns = getColumns_(sheet);
  } catch (error) {
    return { sheet: sheet, columns: {}, entries: [], rowCount: 0, error: error.message };
  }
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return { sheet: sheet, columns: columns, entries: [], rowCount: 0, error: null };
  const values = sheet.getRange(2, 1, lastRow - 1, sheet.getLastColumn()).getValues();
  const read = (row, header) => (columns[header] === undefined ? '' : row[columns[header]]);
  const text = (row, header) => String(read(row, header)).trim();
  const entries = [];
  values.forEach((row, index) => {
    if (row.every(value => value === '' || value === null)) return;
    const timestamp = read(row, 'Timestamp');
    const score = read(row, 'Sentiment Score');
    entries.push({
      row: index + 2,
      timestamp: isDate_(timestamp) ? timestamp : null,
      source: text(row, 'Source'),
      customerId: text(row, 'Customer ID'),
      customerName: text(row, 'Customer Name'),
      email: text(row, 'Email'),
      text: text(row, 'Feedback Text'),
      category: text(row, 'Category'),
      tags: text(row, 'Tags'),
      score: score === '' || score === null || isNaN(Number(score)) ? '' : Number(score),
      label: text(row, 'Sentiment Label'),
      priority: text(row, 'Priority'),
      status: text(row, 'Status'),
      assignedTo: text(row, 'Assigned To')
    });
  });
  return { sheet: sheet, columns: columns, entries: entries, rowCount: lastRow - 1, error: null };
}

/** Column index (0-based) of every header; throws a readable error when a required one is missing. */
function getColumns_(sheet) {
  const lastColumn = Math.max(1, sheet.getLastColumn());
  const headers = sheet.getRange(1, 1, 1, lastColumn).getValues()[0].map(header => String(header).trim());
  const columns = {};
  headers.forEach((header, index) => {
    if (header && columns[header] === undefined) columns[header] = index;
  });
  const required = ['Timestamp', 'Feedback Text', 'Category', 'Sentiment Score', 'Sentiment Label', 'Status'];
  const missing = required.filter(header => columns[header] === undefined);
  if (missing.length > 0) {
    throw new Error('The "' + FEEDBACK_SHEET_NAME + '" sheet is missing the column(s) ' + missing.join(', ') +
      '. Restore the header row (row 1) or rename the sheet so FeedbackFlow can create a new one.');
  }
  return columns;
}

/** Appends entries below the last row (under a lock) and colours the text by sentiment. */
function appendEntries_(sheet, columns, entries) {
  const width = sheet.getLastColumn();
  const rows = entries.map(entry => {
    const row = new Array(width).fill('');
    const set = (header, value) => {
      if (columns[header] !== undefined) row[columns[header]] = sanitizeCellValue_(value);
    };
    set('Timestamp', entry.timestamp);
    set('Source', entry.source);
    set('Customer ID', entry.customerId);
    set('Customer Name', entry.customerName);
    set('Email', entry.email);
    set('Feedback Text', entry.text);
    set('Category', entry.category);
    set('Tags', entry.tags);
    set('Sentiment Score', entry.score);
    set('Sentiment Label', entry.label);
    set('Priority', entry.priority);
    set('Status', entry.status);
    return row;
  });
  return withDocumentLock_(() => {
    const firstRow = sheet.getLastRow() + 1;
    sheet.getRange(firstRow, 1, rows.length, width).setValues(rows);
    sheet.getRange(firstRow, columns['Feedback Text'] + 1, rows.length, 1)
      .setBackgrounds(entries.map(entry => [sentimentColour_(entry.label)]));
    return firstRow;
  });
}

/** Runs callback while holding the document lock, so simultaneous runs do not overwrite each other. */
function withDocumentLock_(callback) {
  const lock = LockService.getDocumentLock();
  if (!lock) return callback();
  lock.waitLock(30000);
  try {
    return callback();
  } finally {
    lock.releaseLock();
  }
}

/** Entries matching the dashboard/report filters, or { error } for invalid dates. */
function filterEntries_(entries, filters, tz) {
  const start = filters.startDate ? parseDay_(filters.startDate, tz, false) : null;
  const end = filters.endDate ? parseDay_(filters.endDate, tz, true) : null;
  if (filters.startDate && !start) return { error: 'The start date is not valid.' };
  if (filters.endDate && !end) return { error: 'The end date is not valid.' };
  if (start && end && start.getTime() > end.getTime()) return { error: 'The start date is after the end date.' };
  const category = String(filters.category || '').toLowerCase();
  return {
    entries: entries.filter(entry => {
      if (category && entry.category.toLowerCase() !== category) return false;
      if (filters.sentiment && entry.label !== filters.sentiment) return false;
      if (filters.status && entry.status !== filters.status) return false;
      if ((start || end) && !entry.timestamp) return false;
      if (start && entry.timestamp.getTime() < start.getTime()) return false;
      if (end && entry.timestamp.getTime() > end.getTime()) return false;
      return true;
    })
  };
}

/** Start (00:00:00) or end (23:59:59.999) of a 'yyyy-MM-dd' day in the time zone; null if invalid. */
function parseDay_(text, tz, endOfDay) {
  const value = String(text).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  try {
    const date = Utilities.parseDate(value + (endOfDay ? ' 23:59:59' : ' 00:00:00'), tz, 'yyyy-MM-dd HH:mm:ss');
    return endOfDay ? new Date(date.getTime() + 999) : date;
  } catch (error) {
    return null;
  }
}

function summarize_(entries) {
  const summary = {
    total: entries.length,
    positive: 0,
    negative: 0,
    neutral: 0,
    // Rows the word list could not read at all. Kept apart from Neutral: "nothing matched" is not
    // the same finding as "measured as balanced".
    noSignal: 0,
    unscored: 0,
    open: 0,
    byCategory: {},
    byStatus: {},
    byPriority: {},
    avgSentiment: averageSentiment_(entries)
  };
  entries.forEach(entry => {
    if (entry.label === 'Positive') summary.positive++;
    else if (entry.label === 'Negative') summary.negative++;
    else if (entry.label === 'Neutral') summary.neutral++;
    else if (entry.label === 'No Signal') summary.noSignal++;
    else summary.unscored++;
    const category = entry.category || 'Uncategorized';
    summary.byCategory[category] = (summary.byCategory[category] || 0) + 1;
    const status = entry.status || 'Unknown';
    summary.byStatus[status] = (summary.byStatus[status] || 0) + 1;
    const priority = entry.priority || 'Unknown';
    summary.byPriority[priority] = (summary.byPriority[priority] || 0) + 1;
    if (OPEN_STATUSES.indexOf(entry.status) >= 0) summary.open++;
  });
  return summary;
}

/** Average score of the rows that have one (neutral scores near 0 included), 2 decimals. */
function averageSentiment_(entries) {
  const scores = entries.filter(entry => entry.label && entry.score !== '').map(entry => entry.score);
  if (scores.length === 0) return 0;
  return Math.round((scores.reduce((sum, score) => sum + score, 0) / scores.length) * 100) / 100;
}

function topEntries_(counts, limit) {
  return Object.keys(counts)
    .map(name => ({ name: name, count: counts[name] }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, limit);
}

function sortNewestFirst_(entries) {
  return entries.slice().sort((a, b) => {
    const timeA = a.timestamp ? a.timestamp.getTime() : 0;
    const timeB = b.timestamp ? b.timestamp.getTime() : 0;
    return timeB - timeA || b.row - a.row;
  });
}

/** Plain entry for the sidebar (no Date objects). */
function toClientEntry_(entry, tz) {
  return {
    row: entry.row,
    dateLabel: entry.timestamp ? Utilities.formatDate(entry.timestamp, tz, 'MMM d, yyyy') : '',
    timestamp: entry.timestamp ? entry.timestamp.toISOString() : '',
    source: entry.source,
    customerName: entry.customerName,
    email: entry.email,
    text: entry.text,
    category: entry.category,
    tags: entry.tags,
    score: entry.score,
    label: entry.label,
    priority: entry.priority,
    status: entry.status,
    assignedTo: entry.assignedTo
  };
}

/** Monday of the timestamp's week, as 'yyyy-MM-dd' in the time zone. */
function weekStart_(date, tz) {
  const parts = Utilities.formatDate(date, tz, 'yyyy-MM-dd').split('-').map(Number);
  const weekday = Number(Utilities.formatDate(date, tz, 'u'));
  const monday = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] - (weekday - 1), 12));
  return Utilities.formatDate(monday, 'UTC', 'yyyy-MM-dd');
}

function describePeriod_(filters, entries, tz) {
  const parts = [];
  if (filters.startDate || filters.endDate) {
    parts.push((filters.startDate || 'the first feedback') + ' to ' + (filters.endDate || 'today'));
  } else {
    const times = entries.filter(entry => entry.timestamp).map(entry => entry.timestamp.getTime());
    if (times.length === 0) {
      parts.push('All feedback');
    } else {
      const format = time => Utilities.formatDate(new Date(time), tz, 'yyyy-MM-dd');
      parts.push('All feedback (' + format(Math.min.apply(null, times)) + ' to ' + format(Math.max.apply(null, times)) + ')');
    }
  }
  ['category', 'sentiment', 'status'].forEach(key => {
    if (filters[key]) parts.push(key + ': ' + filters[key]);
  });
  return parts.join('; ');
}

function describeImport_(result) {
  if (result.alreadyImported) return 'There are no new responses in "' + result.formTitle + '" since the last import.';
  let message = 'Imported ' + result.imported + ' feedback entries from "' + result.formTitle + '".';
  if (result.skipped > 0) message += ' ' + result.skipped + ' response(s) had no feedback text and were skipped.';
  return message;
}

function cleanText_(value, maxLength) {
  return String(value === null || value === undefined ? '' : value).trim().slice(0, maxLength);
}

function cleanTags_(value) {
  return String(value === null || value === undefined ? '' : value)
    .split(',')
    .map(tag => tag.trim())
    .filter(tag => tag)
    .join(', ')
    .slice(0, 500);
}

function isDate_(value) {
  return Object.prototype.toString.call(value) === '[object Date]' && !isNaN(value.getTime());
}

function failure_(message) {
  return { success: false, error: message };
}
