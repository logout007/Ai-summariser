// Content script for scraping AI chats and other webpages

// Listen for messages from the popup script
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'scrapeChat') {
    try {
      const chatData = performScraping();
      if (chatData && chatData.messages && chatData.messages.length > 0) {
        sendResponse({ success: true, data: chatData });
      } else {
        sendResponse({ success: false, error: 'No readable content could be extracted from this page.' });
      }
    } catch (err) {
      sendResponse({ success: false, error: err.message });
    }
  }
  return true; // Keep the message channel open for asynchronous responses
});

function performScraping() {
  const url = window.location.href;
  let messages = null;
  let sourceType = 'generic';

  if (url.includes('chatgpt.com') || url.includes('chat.openai.com')) {
    sourceType = 'chatgpt';
    messages = scrapeChatGPT();
  } else if (url.includes('claude.ai')) {
    sourceType = 'claude';
    messages = scrapeClaude();
  } else if (url.includes('gemini.google.com')) {
    sourceType = 'gemini';
    messages = scrapeGemini();
  } else if (url.includes('chat.deepseek.com') || url.includes('deepseek.com')) {
    sourceType = 'deepseek';
    messages = scrapeDeepSeek();
  }

  // Fallback: If platform scraping returned empty or is a generic website
  if (!messages || messages.length === 0) {
    messages = scrapeGeneric();
    sourceType = sourceType === 'generic' ? 'generic' : sourceType + '-fallback';
  }

  return {
    title: document.title || 'Untitled Conversation',
    url: url,
    sourceType: sourceType,
    messages: messages
  };
}

/**
 * ChatGPT Scraper
 */
function scrapeChatGPT() {
  // ChatGPT turns
  const turns = document.querySelectorAll('[data-testid="conversation-turn"]');
  if (turns.length === 0) return null;
  
  const messages = [];
  turns.forEach(turn => {
    // User message check
    const userMsg = turn.querySelector('[data-testid="user-message"]');
    // Assistant message check (rendered markdown)
    const assistantMsg = turn.querySelector('.markdown');
    
    if (userMsg) {
      messages.push({
        role: 'User',
        text: userMsg.innerText.trim()
      });
    } else if (assistantMsg) {
      messages.push({
        role: 'Assistant',
        text: assistantMsg.innerText.trim()
      });
    } else {
      // Fallback selector within turn if DOM changed
      const textContainers = turn.querySelectorAll('.flex-col .whitespace-pre-wrap, .markdown');
      textContainers.forEach(container => {
        const isUser = !container.classList.contains('markdown');
        messages.push({
          role: isUser ? 'User' : 'Assistant',
          text: container.innerText.trim()
        });
      });
    }
  });

  return messages.length > 0 ? messages : null;
}

/**
 * Claude Scraper
 */
function scrapeClaude() {
  // Claude elements
  const userMessages = document.querySelectorAll('[data-testid="user-message"]');
  const assistantMessages = document.querySelectorAll('.font-claude-message, [data-testid="assistant-message"]');
  
  // Query all message-related blocks in DOM order to maintain chronological order
  const selectors = [
    '[data-testid="user-message"]',
    '.font-claude-message',
    '[data-testid="assistant-message"]',
    '.font-user'
  ].join(',');
  
  const elements = document.querySelectorAll(selectors);
  if (elements.length === 0) {
    // Fallback: Check for messages by classes
    const fallback = document.querySelectorAll('.font-user, .font-claude-message');
    if (fallback.length > 0) {
      return Array.from(fallback).map(el => {
        const isUser = el.classList.contains('font-user');
        return {
          role: isUser ? 'User' : 'Assistant',
          text: el.innerText.trim()
        };
      });
    }
    return null;
  }

  const messages = [];
  elements.forEach(el => {
    const isUser = el.getAttribute('data-testid') === 'user-message' || el.classList.contains('font-user');
    messages.push({
      role: isUser ? 'User' : 'Assistant',
      text: el.innerText.trim()
    });
  });

  return messages.length > 0 ? messages : null;
}

/**
 * Gemini Scraper
 */
function scrapeGemini() {
  // Gemini containers
  const turns = document.querySelectorAll('query-container, model-response, .query-content, .message-content');
  if (turns.length === 0) {
    // Try broad selectors
    const queryTexts = document.querySelectorAll('.query-text');
    const replyTexts = document.querySelectorAll('.message-content');
    if (queryTexts.length === 0 && replyTexts.length === 0) return null;
  }
  
  const messages = [];
  turns.forEach(turn => {
    const isUser = turn.tagName.toLowerCase() === 'query-container' || 
                   turn.classList.contains('query-content') || 
                   turn.classList.contains('query-text');
    
    // Gemini structures replies sometimes inside message-content or model-response
    const text = turn.innerText.trim();
    if (text) {
      messages.push({
        role: isUser ? 'User' : 'Assistant',
        text: text
      });
    }
  });

  return messages.length > 0 ? messages : null;
}

/**
 * DeepSeek Scraper
 */
function scrapeDeepSeek() {
  // DeepSeek containers
  const turns = document.querySelectorAll('.ds-chat-item--user, .ds-chat-item--assistant, [class*="chat-item"]');
  if (turns.length === 0) return null;
  
  const messages = [];
  turns.forEach(turn => {
    const isUser = turn.classList.contains('ds-chat-item--user') || 
                   turn.className.includes('user') || 
                   turn.querySelector('[class*="user"]') !== null;
    
    // DeepSeek markdown text is usually inside .ds-markdown or similar
    const text = turn.innerText.trim();
    if (text) {
      messages.push({
        role: isUser ? 'User' : 'Assistant',
        text: text
      });
    }
  });

  return messages.length > 0 ? messages : null;
}

/**
 * Generic Webpage Scraper (Fallback / Non-AI Chats)
 */
function scrapeGeneric() {
  const bodyClone = document.body.cloneNode(true);
  
  // Clean page of noise
  const elementsToRemove = bodyClone.querySelectorAll('script, style, nav, footer, header, iframe, noscript, svg, #comments, .comments, .sidebar');
  elementsToRemove.forEach(el => el.remove());
  
  // Extract main article content if exists
  const article = bodyClone.querySelector('article, main, #content, .content, .post, .article, .entry-content');
  let text = '';
  
  if (article) {
    text = article.innerText.trim();
  } else {
    // If no article tag, extract text from key paragraph blocks first
    const paragraphs = bodyClone.querySelectorAll('p, h1, h2, h3, h4, li');
    if (paragraphs.length > 5) {
      text = Array.from(paragraphs)
        .map(p => p.innerText.trim())
        .filter(t => t.length > 10)
        .join('\n\n');
    } else {
      text = bodyClone.innerText.trim();
    }
  }
  
  // Clean up excessive whitespace
  text = text.replace(/[ \t]+/g, ' ');
  text = text.replace(/\n{3,}/g, '\n\n');
  
  if (text.length > 50) {
    return [{
      role: 'Content',
      text: text
    }];
  }
  
  return null;
}
