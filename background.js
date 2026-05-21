// Background Service Worker for AI Chat Summarizer Pro

// Listen for messages from the popup script
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'summarizeChat') {
    handleSummarization(request)
      .then(result => sendResponse({ success: true, summary: result }))
      .catch(err => sendResponse({ success: false, error: err.message }));
    return true; // Asynchronous response handler
  }
  
  if (request.action === 'fetchLink') {
    fetchExternalLink(request.url)
      .then(result => sendResponse({ success: true, data: result }))
      .catch(err => sendResponse({ success: false, error: err.message }));
    return true; // Asynchronous response handler
  }
});

/**
 * Handles fetching an external URL's HTML contents
 */
async function fetchExternalLink(url) {
  try {
    // Add protocol if missing
    let targetUrl = url.trim();
    if (!/^https?:\/\//i.test(targetUrl)) {
      targetUrl = 'https://' + targetUrl;
    }

    const response = await fetch(targetUrl, {
      method: 'GET',
      headers: {
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
        'Upgrade-Insecure-Requests': '1'
      }
    });

    if (!response.ok) {
      throw new Error(`HTTP Error ${response.status}: ${response.statusText}`);
    }

    const htmlText = await response.text();
    return {
      html: htmlText,
      url: targetUrl
    };
  } catch (error) {
    console.error('Fetch link error:', error);
    throw new Error(`Failed to fetch page contents: ${error.message}`);
  }
}

/**
 * Calls the Google Gemini API to generate the summary
 */
async function handleSummarization(params) {
  const { transcript, format, customPrompt, apiKey, model = 'gemini-3.5-flash' } = params;

  if (!apiKey) {
    throw new Error('API Key is missing. Please configure it in Settings.');
  }

  // Construct the appropriate instructions prompt
  let systemInstructions = '';
  switch (format) {
    case 'all':
      systemInstructions = 'Analyze the following conversation transcript and provide a comprehensive, multi-part summary containing all of the following sections:\n\n' +
                           '1. **EXECUTIVE SUMMARY**: A detailed, professional paragraph-based overview explaining the background, major topics discussed, and final outcomes.\n' +
                           '2. **KEY TAKEAWAYS**: A structured, bulleted list of the core points, queries, and answers resolved during the chat.\n' +
                           '3. **ACTION ITEMS & DECISIONS**: A clean markdown checklist (`- [ ]`) listing all tasks, next steps, owners, and decisions. If code scripts or technical solutions were shared, extract the most critical code block and explain its context.';
      break;
    case 'bullet':
      systemInstructions = 'Analyze the following conversation transcript. Provide a concise, structured bulleted summary listing the key points, core questions asked, and answers provided. Organize it with clear headings for major topics discussed.';
      break;
    case 'executive':
      systemInstructions = 'Analyze the following conversation transcript. Provide a professional, structured executive summary in readable paragraphs. Detail the background context, major topics discussed, conclusions, and key insights.';
      break;
    case 'actions':
      systemInstructions = 'Analyze the following conversation transcript. Focus on extracting all tasks, assignments, action items, next steps, and any key decisions made. Format this as a clean, actionable markdown checklist. If code snippets, APIs, or technical solutions were shared, extract the most critical code block and summarize its usage.';
      break;
    case 'custom':
      systemInstructions = customPrompt || 'Summarize the following chat conversation transcript.';
      break;
    default:
      systemInstructions = 'Analyze and summarize the following chat transcript.';
  }

  // Format the full prompt
  const fullPrompt = `${systemInstructions}

--- TRANSCRIPT START ---
${transcript}
--- TRANSCRIPT END ---

Write the summary in professional, clean Markdown. Ensure proper headings, bold text, lists, and code blocks (where relevant) are used to make the summary extremely easy to read.`;

  // Gemini API URL
  const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

  const payload = {
    contents: [
      {
        parts: [
          {
            text: fullPrompt
          }
        ]
      }
    ],
    generationConfig: {
      temperature: 0.2, // Low temperature for high factual consistency
      topP: 0.95,
      topK: 40
    }
  };

  const response = await fetch(apiUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(payload)
  });

  const responseData = await response.json();

  if (!response.ok) {
    const errorMsg = responseData.error?.message || `API error ${response.status}`;
    throw new Error(`Gemini API Error: ${errorMsg}`);
  }

  // Extract the text content from Gemini's response structure
  const summaryText = responseData.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!summaryText) {
    throw new Error('Gemini API returned an empty response or unexpected structure.');
  }

  return summaryText;
}
