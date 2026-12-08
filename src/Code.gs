/**
 * FeedbackFlow - Customer Feedback Collection & Analysis for Google Sheets
 * Collect, categorize, and analyze customer feedback with sentiment analysis
 */

/**
 * Creates the add-on menu when the spreadsheet opens
 */
function onOpen() {
  const ui = SpreadsheetApp.getUi();
  ui.createMenu('FeedbackFlow')
    .addItem('Open Feedback Manager', 'showSidebar')
    .addSeparator()
    .addItem('Import from Google Form', 'importFromForm')
    .addItem('Analyze Sentiment', 'analyzeSentiment')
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
    'Features:\n' +
    '• Import feedback from Google Forms\n' +
    '• Automated sentiment analysis\n' +
    '• Smart categorization and tagging\n' +
    '• Feedback reporting and insights\n' +
    '• Trend analysis and dashboards\n\n' +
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
    
    sheet.getRange(lastRow + 1, 1, 1, data.length).setValues([data]);
    
    // Auto-analyze sentiment if text is provided
    if (feedbackData.feedbackText && !feedbackData.sentimentScore) {
      setTimeout(() => analyzeFeedbackSentiment(lastRow + 1), 100);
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
 * Analyzes sentiment of feedback text using basic sentiment analysis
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
    
    let processed = 0;
    
    for (let i = 1; i < values.length; i++) {
      // Skip if specific row requested and this isn't it
      if (rowNumber && i + 1 !== rowNumber) continue;
      
      const feedbackText = values[i][feedbackTextCol];
      const currentScore = values[i][sentimentScoreCol];
      
      // Skip if already analyzed or no text
      if (currentScore || !feedbackText) continue;
      
      const sentiment = performSentimentAnalysis(feedbackText);
      
      // Update the sheet
      sheet.getRange(i + 1, sentimentScoreCol + 1).setValue(sentiment.score);
      sheet.getRange(i + 1, sentimentLabelCol + 1).setValue(sentiment.label);
      
      // Color code based on sentiment
      const textRange = sheet.getRange(i + 1, feedbackTextCol + 1);
      if (sentiment.label === 'Positive') {
        textRange.setBackground('#e6f4ea');
      } else if (sentiment.label === 'Negative') {
        textRange.setBackground('#fce8e6');
      } else {
        textRange.setBackground('#f8f9fa');
      }
      
      processed++;
    }
    
    return { success: true, processed: processed };
  } catch (error) {
    console.error('Error analyzing sentiment:', error);
    return { success: false, error: error.toString() };
  }
}

/**
 * Basic sentiment analysis function
 */
function performSentimentAnalysis(text) {
  const positiveWords = [
    'love', 'great', 'excellent', 'amazing', 'wonderful', 'fantastic', 'good', 'best', 'perfect',
    'awesome', 'brilliant', 'outstanding', 'superb', 'impressive', 'satisfied', 'happy',
    'pleased', 'delighted', 'enjoy', 'recommend', 'helpful', 'useful', 'easy', 'smooth'
  ];
  
  const negativeWords = [
    'hate', 'terrible', 'awful', 'horrible', 'bad', 'worst', 'poor', 'disappointing',
    'frustrated', 'angry', 'annoyed', 'difficult', 'confusing', 'slow', 'broken',
    'problem', 'issue', 'bug', 'error', 'fail', 'wrong', 'disappointed', 'unhappy'
  ];
  
  const words = text.toLowerCase().split(/\W+/);
  let positiveCount = 0;
  let negativeCount = 0;
  
  words.forEach(word => {
    if (positiveWords.includes(word)) {
      positiveCount++;
    } else if (negativeWords.includes(word)) {
      negativeCount++;
    }
  });
  
  const totalSentimentWords = positiveCount + negativeCount;
  
  if (totalSentimentWords === 0) {
    return { score: 0, label: 'Neutral' };
  }
  
  const score = (positiveCount - negativeCount) / totalSentimentWords;
  let label;
  
  if (score > 0.2) {
    label = 'Positive';
  } else if (score < -0.2) {
    label = 'Negative';
  } else {
    label = 'Neutral';
  }
  
  return { score: Math.round(score * 100) / 100, label: label };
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
    
    for (let i = 1; i < values.length; i++) {
      const feedbackText = values[i][feedbackTextCol];
      const currentCategory = values[i][categoryCol];
      
      // Skip if already categorized or no text
      if (currentCategory || !feedbackText) continue;
      
      const text = feedbackText.toLowerCase();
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
      
      sheet.getRange(i + 1, categoryCol + 1).setValue(bestCategory);
      categorized++;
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