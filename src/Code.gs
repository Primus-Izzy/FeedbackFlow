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

/**
 * Creates the add-on menu when the spreadsheet opens
 */
function onOpen() {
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
    .setTitle('FeedbackFlow - Feedback Manager')
    .setWidth(380);
  SpreadsheetApp.getUi().showSidebar(html);
}

function showAbout() {
  const ui = SpreadsheetApp.getUi();
  ui.alert('FeedbackFlow',
    'FeedbackFlow v1.0\n\n' +
    'Customer feedback collection and analysis tool for Google Sheets.\n\n' +
    'What it does:\n' +
    '• Imports feedback from Google Forms\n' +
    '• Scores sentiment with a fixed English word list\n' +
    '• Keyword categorization and tagging\n' +
    '• Theme clustering by term frequency\n' +
    '• NPS from a 0-10 score column you choose\n\n' +
    'How sentiment is scored:\n' +
    sentimentMethodSummary_() + '\n\n' +
    'Author: Isreal Oyarinde',
    ui.ButtonSet.OK);
}

/**
 * Gets or creates the feedback data sheet
 */
function getOrCreateFeedbackSheet() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = spreadsheet.getSheetByName('Feedback Data');
  
  if (!sheet) {
    sheet = spreadsheet.insertSheet('Feedback Data');
    
    const headers = [
      'Timestamp', 'Source', 'Customer ID', 'Customer Name', 'Email',
      'Feedback Text', 'Category', 'Tags', 'Sentiment Score', 'Sentiment Label',
      'Priority', 'Status', 'Assigned To', 'Response', 'Response Date'
    ];
    
    const headerRange = sheet.getRange(1, 1, 1, headers.length);
    headerRange.setValues([headers]);
    headerRange.setFontWeight('bold');
    headerRange.setBackground('#4285f4');
    headerRange.setFontColor('white');
    
    // Set column widths
    sheet.setColumnWidth(1, 120); // Timestamp
    sheet.setColumnWidth(2, 100); // Source
    sheet.setColumnWidth(3, 100); // Customer ID
    sheet.setColumnWidth(4, 150); // Customer Name
    sheet.setColumnWidth(5, 200); // Email
    sheet.setColumnWidth(6, 300); // Feedback Text
    sheet.setColumnWidth(7, 120); // Category
    sheet.setColumnWidth(8, 150); // Tags
    sheet.setColumnWidth(9, 100); // Sentiment Score
    sheet.setColumnWidth(10, 100); // Sentiment Label
    sheet.setColumnWidth(11, 80);  // Priority
    sheet.setColumnWidth(12, 100); // Status
    sheet.setColumnWidth(13, 120); // Assigned To
    sheet.setColumnWidth(14, 250); // Response
    sheet.setColumnWidth(15, 120); // Response Date
  }
  
  return sheet;
}

/**
 * Adds new feedback entry
 */
function addFeedback(feedbackData) {
  try {
    const sheet = getOrCreateFeedbackSheet();
    const lastRow = sheet.getLastRow();
    
    const timestamp = new Date();
    const data = [
      timestamp,
      feedbackData.source || 'Manual',
      feedbackData.customerId || '',
      feedbackData.customerName || '',
      feedbackData.email || '',
      feedbackData.feedbackText,
      feedbackData.category || '',
      feedbackData.tags || '',
      feedbackData.sentimentScore || '',
      feedbackData.sentimentLabel || '',
      feedbackData.priority || 'Medium',
      feedbackData.status || 'New',
      feedbackData.assignedTo || '',
      feedbackData.response || '',
      feedbackData.responseDate || ''
    ];
    
    sheet.getRange(lastRow + 1, 1, 1, data.length).setValues([sanitizeRowValues_(data)]);
    
    // Auto-analyze sentiment if text is provided
    if (feedbackData.feedbackText && !feedbackData.sentimentScore) {
      analyzeFeedbackSentiment(lastRow + 1);
    }
    
    return { success: true, rowAdded: lastRow + 1 };
  } catch (error) {
    console.error('Error adding feedback:', error);
    return { success: false, error: error.toString() };
  }
}

/**
 * Imports feedback from Google Form responses
 */
function importFromGoogleForm(formUrl) {
  try {
    // Extract form ID from URL
    const formIdMatch = formUrl.match(/forms\/d\/([a-zA-Z0-9-_]+)/);
    if (!formIdMatch) {
      return { success: false, error: 'Invalid Google Form URL' };
    }
    
    const formId = formIdMatch[1];
    
    try {
      const form = FormApp.openById(formId);
      const responses = form.getResponses();
      
      if (responses.length === 0) {
        return { success: false, error: 'No responses found in the form' };
      }
      
      const items = form.getItems();
      const sheet = getOrCreateFeedbackSheet();
      let imported = 0;
      
      responses.forEach(response => {
        const itemResponses = response.getItemResponses();
        let feedbackText = '';
        let customerName = '';
        let email = '';
        
        // Map form responses to feedback data
        itemResponses.forEach(itemResponse => {
          const title = itemResponse.getItem().getTitle().toLowerCase();
          const answer = itemResponse.getResponse();
          
          if (title.includes('feedback') || title.includes('comment') || title.includes('message')) {
            feedbackText = answer;
          } else if (title.includes('name')) {
            customerName = answer;
          } else if (title.includes('email')) {
            email = answer;
          }
        });
        
        if (feedbackText) {
          addFeedback({
            source: 'Google Form',
            customerName: customerName,
            email: email,
            feedbackText: feedbackText,
            status: 'New'
          });
          imported++;
        }
      });
      
      return { success: true, imported: imported };
    } catch (formError) {
      return { success: false, error: 'Could not access form. Please check permissions and URL.' };
    }
  } catch (error) {
    console.error('Error importing from Google Form:', error);
    return { success: false, error: error.toString() };
  }
}

/**
 * Scores every unscored feedback row with the lexicon scorer and writes the
 * results back in one batched write.
 */
function analyzeFeedbackSentiment(rowNumber = null) {
  try {
    const sheet = getOrCreateFeedbackSheet();
    const dataRange = sheet.getDataRange();
    const values = dataRange.getValues();

    if (values.length <= 1) {
      return { success: false, error: 'No feedback data found' };
    }

    const headers = values[0];
    const feedbackTextCol = headers.indexOf('Feedback Text');
    const sentimentScoreCol = headers.indexOf('Sentiment Score');
    const sentimentLabelCol = headers.indexOf('Sentiment Label');

    if (feedbackTextCol < 0 || sentimentScoreCol < 0 || sentimentLabelCol < 0) {
      return {
        success: false,
        error: 'The Feedback Data sheet is missing the Feedback Text, Sentiment Score or Sentiment Label column.'
      };
    }

    let processed = 0;
    const counts = { Positive: 0, Negative: 0, Neutral: 0, 'No Signal': 0 };
    let coverageTotal = 0;

    // Build the full blocks in memory and write them once, instead of three
    // per-cell API calls (two setValue plus a setBackground) for every row.
    const dataRowCount = values.length - 1;
    const sentimentBlock = [];
    // setBackgrounds overwrites every cell it covers, so start from the current
    // colours and only change the rows actually analysed.
    const textBackgrounds = sheet.getRange(2, feedbackTextCol + 1, dataRowCount, 1).getBackgrounds();

    // Sentiment Score and Sentiment Label are adjacent columns, so one write covers both.
    const sentimentStartCol = Math.min(sentimentScoreCol, sentimentLabelCol);
    const scoreOffset = sentimentScoreCol - sentimentStartCol;
    const labelOffset = sentimentLabelCol - sentimentStartCol;

    for (let i = 1; i < values.length; i++) {
      const existingPair = [values[i][sentimentStartCol], values[i][sentimentStartCol + 1]];

      const feedbackText = values[i][feedbackTextCol];
      const currentLabel = values[i][sentimentLabelCol];

      // Skip if a specific row was requested and this isn't it, already
      // labelled, or there is no text to read.
      if ((rowNumber && i + 1 !== rowNumber) || currentLabel || !feedbackText) {
        sentimentBlock.push(existingPair); // keeps this row's existing colour too
        continue;
      }

      const sentiment = performSentimentAnalysis(feedbackText);

      const pair = existingPair.slice();
      pair[scoreOffset] = sentiment.score;
      pair[labelOffset] = sentiment.label;
      sentimentBlock.push(pair);

      textBackgrounds[i - 1][0] = sentimentColour_(sentiment.label);

      if (counts[sentiment.label] === undefined) counts[sentiment.label] = 0;
      counts[sentiment.label]++;
      coverageTotal += sentiment.coverage;
      processed++;
    }

    if (processed > 0) {
      sheet.getRange(2, sentimentStartCol + 1, dataRowCount, 2).setValues(sentimentBlock);
      sheet.getRange(2, feedbackTextCol + 1, dataRowCount, 1).setBackgrounds(textBackgrounds);
    }

    return {
      success: true,
      processed: processed,
      counts: counts,
      // Share of words the lexicon actually matched, averaged over the rows
      // scored in this run. Computed, not estimated.
      averageCoverage: processed > 0 ? Math.round((coverageTotal / processed) * 1000) / 1000 : 0,
      method: sentimentMethodSummary_()
    };
  } catch (error) {
    console.error('Error analyzing sentiment:', error);
    return { success: false, error: error.toString() };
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
 * Gets feedback data with filtering
 */
function getFeedbackData(filters = {}) {
  try {
    const sheet = getOrCreateFeedbackSheet();
    const dataRange = sheet.getDataRange();
    const values = dataRange.getValues();
    
    if (values.length <= 1) {
      return { data: [], summary: {} };
    }
    
    const headers = values[0];
    const data = values.slice(1).map(row => {
      const entry = {};
      headers.forEach((header, index) => {
        entry[header] = row[index];
      });
      return entry;
    });
    
    // Apply filters
    let filteredData = data;
    
    if (filters.category) {
      filteredData = filteredData.filter(entry => 
        entry.Category && entry.Category.toLowerCase().includes(filters.category.toLowerCase())
      );
    }
    
    if (filters.sentiment) {
      filteredData = filteredData.filter(entry => 
        entry['Sentiment Label'] === filters.sentiment
      );
    }
    
    if (filters.status) {
      filteredData = filteredData.filter(entry => 
        entry.Status === filters.status
      );
    }
    
    if (filters.startDate) {
      const startDate = new Date(filters.startDate);
      filteredData = filteredData.filter(entry => 
        new Date(entry.Timestamp) >= startDate
      );
    }
    
    if (filters.endDate) {
      const endDate = new Date(filters.endDate);
      filteredData = filteredData.filter(entry => 
        new Date(entry.Timestamp) <= endDate
      );
    }
    
    // Calculate summary
    const summary = {
      total: filteredData.length,
      positive: filteredData.filter(e => e['Sentiment Label'] === 'Positive').length,
      negative: filteredData.filter(e => e['Sentiment Label'] === 'Negative').length,
      neutral: filteredData.filter(e => e['Sentiment Label'] === 'Neutral').length,
      // Rows the word list could not read at all. Kept separate from Neutral:
      // "nothing matched" is not the same finding as "measured as balanced".
      noSignal: filteredData.filter(e => e['Sentiment Label'] === 'No Signal').length,
      unscored: filteredData.filter(e => !e['Sentiment Label']).length,
      byCategory: {},
      byStatus: {},
      avgSentiment: 0
    };
    
    // Group by category
    filteredData.forEach(entry => {
      const category = entry.Category || 'Uncategorized';
      summary.byCategory[category] = (summary.byCategory[category] || 0) + 1;
      
      const status = entry.Status || 'Unknown';
      summary.byStatus[status] = (summary.byStatus[status] || 0) + 1;
    });
    
    // Calculate average sentiment
    const sentimentScores = filteredData
      .map(entry => parseFloat(entry['Sentiment Score']) || 0)
      .filter(score => score !== 0);
    
    if (sentimentScores.length > 0) {
      summary.avgSentiment = sentimentScores.reduce((sum, score) => sum + score, 0) / sentimentScores.length;
    }
    
    return { data: filteredData, summary: summary };
  } catch (error) {
    console.error('Error getting feedback data:', error);
    return { data: [], summary: {}, error: error.toString() };
  }
}

/**
 * Auto-categorizes feedback based on keywords
 */
function autoCategorizeFeedback() {
  try {
    const sheet = getOrCreateFeedbackSheet();
    const dataRange = sheet.getDataRange();
    const values = dataRange.getValues();
    
    if (values.length <= 1) {
      return { success: false, error: 'No feedback data found' };
    }
    
    const headers = values[0];
    const feedbackTextCol = headers.indexOf('Feedback Text');
    const categoryCol = headers.indexOf('Category');
    
    const categories = {
      'Product': ['product', 'feature', 'functionality', 'tool', 'software', 'app'],
      'User Experience': ['ui', 'ux', 'interface', 'design', 'usability', 'navigation', 'layout'],
      'Performance': ['slow', 'fast', 'performance', 'speed', 'loading', 'lag', 'quick'],
      'Bug Report': ['bug', 'error', 'broken', 'issue', 'problem', 'not working', 'crash'],
      'Feature Request': ['feature', 'add', 'want', 'need', 'suggestion', 'improve', 'enhancement'],
      'Support': ['help', 'support', 'question', 'how to', 'tutorial', 'guide', 'documentation'],
      'Billing': ['billing', 'payment', 'price', 'cost', 'subscription', 'refund', 'charge'],
      'General': []
    };
    
    let categorized = 0;

    // One column-wide write instead of a setValue per row.
    const categoryBlock = [];

    for (let i = 1; i < values.length; i++) {
      const feedbackText = values[i][feedbackTextCol];
      const currentCategory = values[i][categoryCol];

      // Skip if already categorized or no text
      if (currentCategory || !feedbackText) {
        categoryBlock.push([currentCategory === undefined ? '' : currentCategory]);
        continue;
      }

      const text = String(feedbackText).toLowerCase();
      let bestCategory = 'General';
      let bestScore = 0;

      Object.keys(categories).forEach(category => {
        const keywords = categories[category];
        const score = keywords.reduce((count, keyword) => {
          return count + (text.includes(keyword) ? 1 : 0);
        }, 0);

        if (score > bestScore) {
          bestScore = score;
          bestCategory = category;
        }
      });

      categoryBlock.push([bestCategory]);
      categorized++;
    }

    if (categorized > 0) {
      sheet.getRange(2, categoryCol + 1, categoryBlock.length, 1).setValues(categoryBlock);
    }

    return { success: true, categorized: categorized };
  } catch (error) {
    console.error('Error auto-categorizing feedback:', error);
    return { success: false, error: error.toString() };
  }
}

/**
 * Generates feedback report
 */
function generateFeedbackReport(config = {}) {
  try {
    const feedbackData = getFeedbackData(config.filters);
    
    if (feedbackData.error) {
      return { success: false, error: feedbackData.error };
    }
    
    const report = {
      generatedAt: new Date().toISOString(),
      filters: config.filters || {},
      summary: feedbackData.summary,
      insights: generateInsights(feedbackData.data, feedbackData.summary),
      recommendations: generateRecommendations(feedbackData.summary)
    };
    
    // Create or update report sheet
    if (config.createSheet) {
      createReportSheet(report);
    }
    
    return { success: true, report: report };
  } catch (error) {
    console.error('Error generating report:', error);
    return { success: false, error: error.toString() };
  }
}

/**
 * Generates insights from feedback data
 */
function generateInsights(data, summary) {
  const insights = [];
  
  // Sentiment insights
  if (summary.total > 0) {
    const positiveRate = (summary.positive / summary.total * 100).toFixed(1);
    const negativeRate = (summary.negative / summary.total * 100).toFixed(1);
    
    insights.push({
      type: 'sentiment',
      title: 'Overall Sentiment',
      description: `${positiveRate}% positive, ${negativeRate}% negative feedback`,
      value: positiveRate,
      trend: summary.avgSentiment > 0 ? 'positive' : 'negative'
    });
  }
  
  // Category insights
  const topCategories = Object.entries(summary.byCategory)
    .sort(([,a], [,b]) => b - a)
    .slice(0, 3);
  
  if (topCategories.length > 0) {
    insights.push({
      type: 'category',
      title: 'Top Feedback Categories',
      description: topCategories.map(([cat, count]) => `${cat}: ${count}`).join(', '),
      data: topCategories
    });
  }
  
  // Status insights
  const pendingCount = summary.byStatus['New'] || 0;
  if (pendingCount > 0) {
    insights.push({
      type: 'status',
      title: 'Pending Feedback',
      description: `${pendingCount} feedback items need attention`,
      value: pendingCount,
      priority: pendingCount > 10 ? 'high' : 'medium'
    });
  }
  
  return insights;
}

/**
 * Generates recommendations based on feedback analysis
 */
function generateRecommendations(summary) {
  const recommendations = [];
  
  if (summary.negative > summary.positive) {
    recommendations.push({
      priority: 'high',
      title: 'Address Negative Feedback',
      description: 'Negative feedback outweighs positive. Review and respond to critical issues.',
      action: 'Review negative feedback and create action plan'
    });
  }
  
  const pendingCount = summary.byStatus['New'] || 0;
  if (pendingCount > 5) {
    recommendations.push({
      priority: 'medium',
      title: 'Process Pending Feedback',
      description: `${pendingCount} feedback items are waiting for review.`,
      action: 'Assign and categorize pending feedback'
    });
  }
  
  const topCategory = Object.entries(summary.byCategory)
    .sort(([,a], [,b]) => b - a)[0];
  
  if (topCategory && topCategory[1] > summary.total * 0.3) {
    recommendations.push({
      priority: 'medium',
      title: `Focus on ${topCategory[0]}`,
      description: `${topCategory[0]} represents ${((topCategory[1] / summary.total) * 100).toFixed(1)}% of feedback.`,
      action: `Prioritize improvements in ${topCategory[0]} category`
    });
  }
  
  return recommendations;
}

/**
 * Creates a report sheet with feedback analysis
 */
function createReportSheet(report) {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const sheetName = `Feedback Report ${timestamp}`;
  
  const sheet = spreadsheet.insertSheet(sheetName);
  
  let currentRow = 1;
  
  // Title
  sheet.getRange(currentRow, 1).setValue('FEEDBACK ANALYSIS REPORT');
  sheet.getRange(currentRow, 1).setFontSize(16).setFontWeight('bold');
  currentRow += 2;
  
  // Summary
  sheet.getRange(currentRow, 1).setValue('SUMMARY');
  sheet.getRange(currentRow, 1).setFontWeight('bold').setBackground('#e8f0fe');
  currentRow++;
  
  const summaryData = [
    ['Total Feedback', report.summary.total],
    ['Positive', report.summary.positive],
    ['Negative', report.summary.negative],
    ['Neutral', report.summary.neutral],
    ['Average Sentiment', report.summary.avgSentiment.toFixed(2)]
  ];
  
  sheet.getRange(currentRow, 1, summaryData.length, 2).setValues(summaryData);
  currentRow += summaryData.length + 2;
  
  // Categories
  sheet.getRange(currentRow, 1).setValue('FEEDBACK BY CATEGORY');
  sheet.getRange(currentRow, 1).setFontWeight('bold').setBackground('#e8f0fe');
  currentRow++;
  
  const categoryData = Object.entries(report.summary.byCategory);
  if (categoryData.length > 0) {
    sheet.getRange(currentRow, 1, categoryData.length, 2).setValues(categoryData);
    currentRow += categoryData.length + 2;
  }
  
  // Insights
  sheet.getRange(currentRow, 1).setValue('KEY INSIGHTS');
  sheet.getRange(currentRow, 1).setFontWeight('bold').setBackground('#e8f0fe');
  currentRow++;
  
  report.insights.forEach(insight => {
    sheet.getRange(currentRow, 1).setValue(insight.title);
    sheet.getRange(currentRow, 2).setValue(insight.description);
    currentRow++;
  });
  
  currentRow += 2;
  
  // Recommendations
  sheet.getRange(currentRow, 1).setValue('RECOMMENDATIONS');
  sheet.getRange(currentRow, 1).setFontWeight('bold').setBackground('#e8f0fe');
  currentRow++;
  
  report.recommendations.forEach(rec => {
    sheet.getRange(currentRow, 1).setValue(rec.title);
    sheet.getRange(currentRow, 2).setValue(rec.description);
    sheet.getRange(currentRow, 3).setValue(rec.action);
    currentRow++;
  });
  
  // Format the sheet
  sheet.autoResizeColumns(1, 3);
}

/**
 * Updates feedback status
 */
function updateFeedbackStatus(rowNumber, status, assignedTo = '', response = '') {
  try {
    const sheet = getOrCreateFeedbackSheet();
    const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
    
    const statusCol = headers.indexOf('Status') + 1;
    const assignedCol = headers.indexOf('Assigned To') + 1;
    const responseCol = headers.indexOf('Response') + 1;
    const responseDateCol = headers.indexOf('Response Date') + 1;
    
    sheet.getRange(rowNumber, statusCol).setValue(status);
    
    if (assignedTo) {
      sheet.getRange(rowNumber, assignedCol).setValue(assignedTo);
    }
    
    if (response) {
      sheet.getRange(rowNumber, responseCol).setValue(response);
      sheet.getRange(rowNumber, responseDateCol).setValue(new Date());
    }
    
    return { success: true };
  } catch (error) {
    console.error('Error updating feedback status:', error);
    return { success: false, error: error.toString() };
  }
}

/**
 * Gets feedback categories and tags
 */
function getFeedbackMetadata() {
  try {
    const sheet = getOrCreateFeedbackSheet();
    const dataRange = sheet.getDataRange();
    const values = dataRange.getValues();
    
    if (values.length <= 1) {
      return { categories: [], tags: [], sources: [] };
    }
    
    const headers = values[0];
    const categoryCol = headers.indexOf('Category');
    const tagsCol = headers.indexOf('Tags');
    const sourceCol = headers.indexOf('Source');
    
    const categories = new Set();
    const tags = new Set();
    const sources = new Set();
    
    for (let i = 1; i < values.length; i++) {
      if (values[i][categoryCol]) {
        categories.add(values[i][categoryCol]);
      }
      
      if (values[i][tagsCol]) {
        values[i][tagsCol].split(',').forEach(tag => {
          tags.add(tag.trim());
        });
      }
      
      if (values[i][sourceCol]) {
        sources.add(values[i][sourceCol]);
      }
    }
    
    return {
      categories: Array.from(categories),
      tags: Array.from(tags),
      sources: Array.from(sources)
    };
  } catch (error) {
    console.error('Error getting feedback metadata:', error);
    return { categories: [], tags: [], sources: [] };
  }
}

/**
 * Quick menu functions
 */
function importFromForm() {
  const ui = SpreadsheetApp.getUi();
  const response = ui.prompt('Import from Google Form', 
    'Enter the Google Form URL:', ui.ButtonSet.OK_CANCEL);
  
  if (response.getSelectedButton() === ui.Button.OK) {
    const formUrl = response.getResponseText();
    const result = importFromGoogleForm(formUrl);
    
    if (result.success) {
      ui.alert('Success', `Imported ${result.imported} feedback entries.`, ui.ButtonSet.OK);
    } else {
      ui.alert('Error', result.error, ui.ButtonSet.OK);
    }
  }
}

function analyzeSentiment() {
  const result = analyzeFeedbackSentiment();
  const ui = SpreadsheetApp.getUi();
  
  if (result.success) {
    ui.alert('Success', `Analyzed sentiment for ${result.processed} feedback entries.`, ui.ButtonSet.OK);
  } else {
    ui.alert('Error', result.error, ui.ButtonSet.OK);
  }
}

function generateReport() {
  const result = generateFeedbackReport({ createSheet: true });
  const ui = SpreadsheetApp.getUi();
  
  if (result.success) {
    ui.alert('Success', 'Feedback report generated successfully.', ui.ButtonSet.OK);
  } else {
    ui.alert('Error', result.error, ui.ButtonSet.OK);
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

    const timezone = String(input.timezone || '').trim();
    if (timezone) {
      try {
        Utilities.formatDate(new Date(), timezone, 'yyyy');
      } catch (zoneError) {
        return { success: false, error: 'Google Sheets does not recognise the time zone "' + timezone + '". Use a name such as Europe/Paris or America/Bogota.' };
      }
      properties.setProperty(PROP_TIMEZONE, timezone);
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
    const sheet = getOrCreateFeedbackSheet();
    const values = sheet.getDataRange().getValues();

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

  sheet.getRange(1, 1, block.length, columns).setValues(block);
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
    const sheet = getOrCreateFeedbackSheet();
    const lastColumn = sheet.getLastColumn();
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
    const sheet = getOrCreateFeedbackSheet();
    const values = sheet.getDataRange().getValues();
    if (values.length <= 1) {
      return { success: false, error: 'No feedback rows found in "' + FEEDBACK_SHEET_NAME + '".' };
    }

    const headers = values[0];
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

  sheet.getRange(1, 1, block.length, columns).setValues(block);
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
 * sanitizeCellValue_ across one row.
 */
function sanitizeRowValues_(row) {
  return (row || []).map(sanitizeCellValue_);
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
