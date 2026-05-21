// Popup script for AI Chat Summarizer Pro

// State variables
let currentApiKey = '';
let currentModel = 'gemini-3.5-flash';
let customPromptText = '';
let currentSummaryText = '';
let currentSummaryTitle = 'AI Chat Summary';

const DEFAULT_CUSTOM_PROMPT = `Summarize densely. Omit fluff, greetings, and boilerplate. Use high-information-density Markdown.
- CONTEXT: 1-2 sentence core topic.
- DECISIONS & SOLUTIONS: Dense bullet points summarizing technical resolutions. Bold key concepts.
- ACTIONS: Checklist (- [ ]) of tasks, owners, and choices.
- TECHNICAL BLOCKS: Extract only key functional code lines (no boilerplate).
Minimize output token size while preserving all technical details.`;

document.addEventListener('DOMContentLoaded', async () => {
  // Load configuration and initialize UI
  await loadSettings();
  initTabs();
  initSettingsPanel();
  initSummarizer();
  loadHistory();
});

/**
 * Load Settings from Local Storage
 */
async function loadSettings() {
  return new Promise((resolve) => {
    chrome.storage.local.get(['apiKey', 'model', 'customPrompt'], (result) => {
      currentApiKey = result.apiKey || '';
      currentModel = result.model || 'gemini-3.5-flash';
      customPromptText = result.customPrompt !== undefined ? result.customPrompt : DEFAULT_CUSTOM_PROMPT;
      
      // Update UI Warnings
      const apiWarning = document.getElementById('api-warning');
      if (!currentApiKey) {
        apiWarning.style.display = 'flex';
      } else {
        apiWarning.style.display = 'none';
      }
      resolve();
    });
  });
}

/**
 * Tab Navigation Logic
 */
function initTabs() {
  const tabs = document.querySelectorAll('.tab-btn');
  tabs.forEach(tab => {
    tab.addEventListener('click', () => {
      // Remove active class from all tabs
      tabs.forEach(t => t.classList.remove('active'));
      document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
      
      // Add active to clicked tab
      tab.classList.add('active');
      const targetContent = document.getElementById(`tab-${tab.dataset.tab}`);
      if (targetContent) {
        targetContent.classList.add('active');
      }

      // If switching to history, reload it
      if (tab.dataset.tab === 'history') {
        loadHistory();
      }
    });
  });

  // Setup warning redirect to settings
  document.getElementById('go-to-settings').addEventListener('click', (e) => {
    e.preventDefault();
    const settingsTab = document.querySelector('[data-tab="settings"]');
    if (settingsTab) settingsTab.click();
  });
}

/**
 * Settings Form Logic
 */
function initSettingsPanel() {
  const keyInput = document.getElementById('input-api-key');
  const modelSelect = document.getElementById('select-model');
  const customPromptInput = document.getElementById('textarea-custom-prompt');
  const saveBtn = document.getElementById('btn-save-settings');
  const toggleKeyBtn = document.getElementById('btn-toggle-key');
  const clearHistoryBtn = document.getElementById('btn-clear-history');

  // Populate inputs
  keyInput.value = currentApiKey;
  modelSelect.value = currentModel;
  customPromptInput.value = customPromptText;

  // Toggle key visibility
  toggleKeyBtn.addEventListener('click', () => {
    const isPassword = keyInput.type === 'password';
    keyInput.type = isPassword ? 'text' : 'password';
    
    // Change eye icon structure
    const eyeIcon = document.getElementById('eye-icon');
    if (isPassword) {
      // Open eye / slash eye path
      eyeIcon.innerHTML = `<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/>`;
    } else {
      // Regular eye
      eyeIcon.innerHTML = `<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>`;
    }
  });

  // Save Settings handler
  saveBtn.addEventListener('click', () => {
    const key = keyInput.value.trim();
    const model = modelSelect.value;
    const prompt = customPromptInput.value.trim();

    chrome.storage.local.set({ apiKey: key, model: model, customPrompt: prompt }, async () => {
      saveBtn.innerText = 'Saved!';
      saveBtn.style.background = 'var(--indigo)';
      
      await loadSettings();

      setTimeout(() => {
        saveBtn.innerText = 'Save Settings';
        saveBtn.style.background = 'var(--grad-primary)';
      }, 1500);
    });
  });

  // Clear History handler
  clearHistoryBtn.addEventListener('click', () => {
    if (confirm('Are you sure you want to permanently clear your summaries history?')) {
      chrome.storage.local.set({ summaries: [] }, () => {
        loadHistory();
        alert('History cleared successfully!');
      });
    }
  });
}

/**
 * Summarizer Control Panel Logic
 */
function initSummarizer() {
  const activeBtn = document.getElementById('btn-summarize-active');
  const linkBtn = document.getElementById('btn-summarize-link');
  const linkInput = document.getElementById('input-link');
  
  // Summary outputs states
  const viewEmpty = document.getElementById('summary-status-empty');
  const viewLoading = document.getElementById('summary-status-loading');
  const viewError = document.getElementById('summary-status-error');
  const viewResult = document.getElementById('summary-result-view');
  const actionsBar = document.getElementById('summary-actions-bar');
  
  const loadingText = document.getElementById('loading-status-text');
  const loadingSub = document.getElementById('loading-status-subtext');
  const errText = document.getElementById('error-status-text');
  const errSub = document.getElementById('error-status-subtext');
  
  const copyBtn = document.getElementById('btn-copy');
  const downloadBtn = document.getElementById('btn-download');

  const showState = (state) => {
    viewEmpty.style.display = state === 'empty' ? 'flex' : 'none';
    viewLoading.style.display = state === 'loading' ? 'flex' : 'none';
    viewError.style.display = state === 'error' ? 'flex' : 'none';
    viewResult.style.display = state === 'result' ? 'block' : 'none';
    actionsBar.style.display = state === 'result' ? 'flex' : 'none';
  };

  const getFormat = () => {
    const radios = document.getElementsByName('summary-format');
    for (let r of radios) {
      if (r.checked) return r.value;
    }
    return 'bullet';
  };

  // Click handler for Summarizing active browser tab
  activeBtn.addEventListener('click', async () => {
    if (!currentApiKey) {
      alert('Please enter your Gemini API Key in the Settings tab first!');
      return;
    }

    showState('loading');
    loadingText.innerText = 'Connecting to page...';
    loadingSub.innerText = 'Acquiring active chat contents.';

    try {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tabs.length === 0) {
        throw new Error('No active browser tab found.');
      }
      const activeTab = tabs[0];

      // Inject the script if not already injected (robust retry logic)
      let data = null;
      try {
        data = await sendScrapeRequest(activeTab.id);
      } catch (err) {
        // Script injection fallback for fresh page load context
        loadingText.innerText = 'Injecting scraper script...';
        await chrome.scripting.executeScript({
          target: { tabId: activeTab.id },
          files: ['content.js']
        });
        // Try scraping again
        data = await sendScrapeRequest(activeTab.id);
      }

      await generateSummary(data, getFormat());

    } catch (err) {
      showState('error');
      errText.innerText = 'Summarization Failed';
      errSub.innerText = err.message || 'Make sure you are on a supported AI chat website (ChatGPT, Claude, Gemini, DeepSeek).';
      console.error(err);
    }
  });

  // Click handler for Pasted Link Summarization
  linkBtn.addEventListener('click', async () => {
    const url = linkInput.value.trim();
    if (!url) {
      alert('Please enter a valid link first.');
      return;
    }
    if (!currentApiKey) {
      alert('Please enter your Gemini API Key in the Settings tab first!');
      return;
    }

    showState('loading');
    loadingText.innerText = 'Fetching page contents...';
    loadingSub.innerText = 'Bypassing security filters in background.';

    try {
      chrome.runtime.sendMessage({ action: 'fetchLink', url: url }, async (response) => {
        if (!response) {
          showState('error');
          errText.innerText = 'Connection Error';
          errSub.innerText = 'Failed to communicate with background service worker.';
          return;
        }

        if (!response.success) {
          showState('error');
          errText.innerText = 'Fetch Failed';
          errSub.innerText = response.error;
          return;
        }

        // Parse HTML returned by background script in the popup context
        loadingText.innerText = 'Extracting content...';
        loadingSub.innerText = 'Parsing HTML layout.';
        const parsedData = parseHTMLString(response.data.html, response.data.url);
        
        if (!parsedData.messages || parsedData.messages.length === 0) {
          showState('error');
          errText.innerText = 'Extraction Empty';
          errSub.innerText = 'No readable text content could be extracted from this page.';
          return;
        }

        await generateSummary(parsedData, getFormat());
        linkInput.value = ''; // Clear input on success
      });
    } catch (err) {
      showState('error');
      errText.innerText = 'Process Error';
      errSub.innerText = err.message;
    }
  });

  // Request script scraping Helper
  function sendScrapeRequest(tabId) {
    return new Promise((resolve, reject) => {
      chrome.tabs.sendMessage(tabId, { action: 'scrapeChat' }, (response) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        if (!response || !response.success) {
          reject(new Error(response?.error || 'Scraping failed with no response data.'));
          return;
        }
        resolve(response.data);
      });
    });
  }

  // Summary generation orchestrator
  async function generateSummary(scrapeData, format) {
    loadingText.innerText = 'Analyzing content...';
    loadingSub.innerText = `Token size: ~${Math.round(compileTranscript(scrapeData.messages).length / 4)} tokens. Summarizing.`;

    const transcript = compileTranscript(scrapeData.messages);
    currentSummaryTitle = scrapeData.title.split(' | ')[0].split(' - ')[0];

    chrome.runtime.sendMessage({
      action: 'summarizeChat',
      transcript: transcript,
      format: format,
      customPrompt: customPromptText,
      apiKey: currentApiKey,
      model: currentModel
    }, (response) => {
      if (chrome.runtime.lastError) {
        showState('error');
        errText.innerText = 'API Error';
        errSub.innerText = chrome.runtime.lastError.message;
        return;
      }

      if (!response.success) {
        showState('error');
        errText.innerText = 'AI Summarization Failed';
        errSub.innerText = response.error;
        return;
      }

      currentSummaryText = response.summary;
      
      // Render summary output
      viewResult.innerHTML = renderMarkdown(currentSummaryText);
      
      // Update header details
      document.getElementById('summary-header-text').innerText = `${scrapeData.sourceType.toUpperCase()} - ${getFormatName(format)}`;
      const tokenBadge = document.getElementById('token-badge');
      tokenBadge.innerText = `~${Math.round(transcript.length / 4)} Tokens`;
      tokenBadge.style.display = 'inline';

      showState('result');

      // Save summary in Local History
      saveToHistory({
        title: currentSummaryTitle,
        url: scrapeData.url,
        summary: currentSummaryText,
        sourceType: scrapeData.sourceType,
        format: format,
        timestamp: new Date().toLocaleString()
      });
    });
  }

  // Compile dialogue messages into flat transcript string
  function compileTranscript(messages) {
    let text = '';
    messages.forEach(msg => {
      text += `[${msg.role}]: ${msg.text}\n\n`;
    });
    return text.trim();
  }

  // Map format value to human readable tag
  function getFormatName(val) {
    switch (val) {
      case 'all': return 'All-in-One';
      case 'bullet': return 'Key Points';
      case 'executive': return 'Executive';
      case 'actions': return 'Action Items';
      case 'custom': return 'Custom';
      default: return 'Summary';
    }
  }

  // Copy handler
  copyBtn.addEventListener('click', () => {
    if (!currentSummaryText) return;
    navigator.clipboard.writeText(currentSummaryText)
      .then(() => {
        copyBtn.innerText = 'Copied!';
        setTimeout(() => {
          copyBtn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg> Copy`;
        }, 1500);
      })
      .catch(err => alert('Failed to copy text: ' + err));
  });

  // Download handler
  downloadBtn.addEventListener('click', () => {
    if (!currentSummaryText) return;
    
    // Clean title for filename compatibility
    const cleanTitle = currentSummaryTitle.replace(/[^a-z0-9]/gi, '_').toLowerCase().substring(0, 30);
    const dateStr = new Date().toISOString().slice(0, 10);
    const filename = `summary_${cleanTitle}_${dateStr}.md`;
    
    const blob = new Blob([currentSummaryText], { type: 'text/markdown;charset=utf-8' });
    const blobUrl = URL.createObjectURL(blob);
    
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(blobUrl);
    }, 0);
  });
}

/**
 * Parse HTML file fetched in background to extract texts
 */
function parseHTMLString(htmlText, url) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(htmlText, 'text/html');
  let messages = [];
  let title = doc.title || 'Pasted Link';
  let sourceType = 'generic';

  if (url.includes('chatgpt.com') || url.includes('chat.openai.com')) {
    sourceType = 'chatgpt';
    // ChatGPT static shared pages
    const turns = doc.querySelectorAll('[data-testid="conversation-turn"]');
    if (turns.length > 0) {
      turns.forEach(turn => {
        const userMsg = turn.querySelector('[data-testid="user-message"]');
        const assistantMsg = turn.querySelector('.markdown');
        if (userMsg) {
          messages.push({ role: 'User', text: userMsg.innerText.trim() });
        } else if (assistantMsg) {
          messages.push({ role: 'Assistant', text: assistantMsg.innerText.trim() });
        }
      });
    }
  }

  // Fallback parsing (similar to content.js generic scraper)
  if (messages.length === 0) {
    const elementsToRemove = doc.querySelectorAll('script, style, nav, footer, header, iframe, noscript, svg, #comments');
    elementsToRemove.forEach(el => el.remove());
    
    const article = doc.querySelector('article, main, #content, .content, .post, .article');
    let text = '';
    
    if (article) {
      text = article.innerText.trim();
    } else {
      const paragraphs = doc.querySelectorAll('p, h1, h2, h3, h4, li');
      if (paragraphs.length > 5) {
        text = Array.from(paragraphs)
          .map(p => p.innerText.trim())
          .filter(t => t.length > 10)
          .join('\n\n');
      } else {
        text = doc.body.innerText.trim();
      }
    }
    
    text = text.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n');
    if (text.length > 50) {
      messages.push({
        role: 'Content',
        text: text
      });
    }
  }

  return {
    title: title,
    url: url,
    sourceType: sourceType,
    messages: messages
  };
}

/**
 * Render basic Markdown tags to safe HTML
 */
function renderMarkdown(mdText) {
  if (!mdText) return '';
  
  // Escape html strings for injection safety
  let html = mdText
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
    
  // Code Blocks: ```language ... ```
  html = html.replace(/```(\w*)\n([\s\S]*?)\n```/g, (match, lang, code) => {
    return `<pre><code class="language-${lang}">${code}</code></pre>`;
  });
  
  // Inline code: `code`
  html = html.replace(/`([^`\n]+)`/g, '<code>$1</code>');
  
  // Bold: **text**
  html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  
  // Italic: *text*
  html = html.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  
  // Headings
  html = html.replace(/^### (.*$)/gim, '<h3>$1</h3>');
  html = html.replace(/^## (.*$)/gim, '<h2>$1</h2>');
  html = html.replace(/^# (.*$)/gim, '<h1>$1</h1>');
  
  // Blockquotes
  html = html.replace(/^\&gt;\s+(.*$)/gim, '<blockquote>$1</blockquote>');
  
  // Bullets lists: - list or * list
  const lines = html.split('\n');
  let inList = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line.startsWith('- ') || line.startsWith('* ')) {
      const content = line.substring(2);
      if (!inList) {
        lines[i] = '<ul>\n<li>' + content + '</li>';
        inList = true;
      } else {
        lines[i] = '<li>' + content + '</li>';
      }
    } else {
      if (inList) {
        lines[i] = '</ul>\n' + lines[i];
        inList = false;
      }
    }
  }
  if (inList) lines.push('</ul>');
  html = lines.join('\n');
  
  // Numbered lists: 1. item
  const numLines = html.split('\n');
  let inNumList = false;
  for (let i = 0; i < numLines.length; i++) {
    const line = numLines[i].trim();
    const numMatch = line.match(/^(\d+)\.\s+(.*)/);
    if (numMatch) {
      const content = numMatch[2];
      if (!inNumList) {
        numLines[i] = '<ol>\n<li>' + content + '</li>';
        inNumList = true;
      } else {
        numLines[i] = '<li>' + content + '</li>';
      }
    } else {
      if (inNumList) {
        numLines[i] = '</ol>\n' + numLines[i];
        inNumList = false;
      }
    }
  }
  if (inNumList) numLines.push('</ol>');
  html = numLines.join('\n');
  
  // Paragraph split on double newlines
  html = html.replace(/\n\n/g, '</p><p>');
  
  // Make sure surrounding text is structured
  if (!html.trim().startsWith('<h') && 
      !html.trim().startsWith('<ul') && 
      !html.trim().startsWith('<ol') && 
      !html.trim().startsWith('<pre') && 
      !html.trim().startsWith('<blockquote')) {
    html = '<p>' + html + '</p>';
  }
  
  return html;
}

/**
 * Storage & History operations
 */
function saveToHistory(item) {
  chrome.storage.local.get(['summaries'], (result) => {
    const summaries = result.summaries || [];
    // Prepend to display newest items first. Limit history to 20 items.
    summaries.unshift(item);
    if (summaries.length > 20) {
      summaries.pop();
    }
    chrome.storage.local.set({ summaries: summaries });
  });
}

function loadHistory() {
  const container = document.getElementById('history-container');
  const emptyView = document.getElementById('history-empty');

  chrome.storage.local.get(['summaries'], (result) => {
    const summaries = result.summaries || [];
    container.innerHTML = '';
    
    if (summaries.length === 0) {
      emptyView.style.display = 'flex';
      container.style.display = 'none';
      return;
    }

    emptyView.style.display = 'none';
    container.style.display = 'flex';

    summaries.forEach((item, index) => {
      const div = document.createElement('div');
      div.className = 'history-item';
      
      // Determine background label style based on source
      let sourceColor = 'var(--cyan)';
      if (item.sourceType.includes('chatgpt')) sourceColor = '#10a37f';
      if (item.sourceType.includes('claude')) sourceColor = '#d97706';
      if (item.sourceType.includes('gemini')) sourceColor = '#4285f4';
      if (item.sourceType.includes('deepseek')) sourceColor = '#3b82f6';

      div.innerHTML = `
        <div class="history-meta">
          <span class="history-source" style="color: ${sourceColor}">${item.sourceType}</span>
          <span>${item.timestamp}</span>
        </div>
        <div class="history-title">${item.title}</div>
        <div class="history-snippet">${item.summary.replace(/[#*`\-_]/g, '').substring(0, 100)}...</div>
      `;

      // Event listener to open and show this summary
      div.addEventListener('click', () => {
        currentSummaryText = item.summary;
        currentSummaryTitle = item.title;
        
        // Populate into output panel
        const viewResult = document.getElementById('summary-result-view');
        viewResult.innerHTML = renderMarkdown(currentSummaryText);
        
        document.getElementById('summary-header-text').innerText = `${item.sourceType.toUpperCase()} - (HISTORY)`;
        document.getElementById('token-badge').style.display = 'none';

        // Swap to summarize view
        const summarizeTab = document.querySelector('[data-tab="summarize"]');
        if (summarizeTab) {
          summarizeTab.click();
          
          // Switch display states to show result
          document.getElementById('summary-status-empty').style.display = 'none';
          document.getElementById('summary-status-loading').style.display = 'none';
          document.getElementById('summary-status-error').style.display = 'none';
          viewResult.style.display = 'block';
          document.getElementById('summary-actions-bar').style.display = 'flex';
        }
      });

      container.appendChild(div);
    });
  });
}
