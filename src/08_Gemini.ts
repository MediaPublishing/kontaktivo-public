/**
 * Kontaktivo Gemini AI Integration (Sprint 2)
 *
 * On-demand AI context for contacts:
 *   - Contact context: relationship summary, topics, open actions
 *   - Conversation summary: one-line thread summary
 *   - Follow-up detection: unanswered questions, pending actions
 *   - Depth scoring: conversation quality 0-100
 *
 * Uses Gemini 2.0 Flash via OAuth token (no API key needed).
 * All calls are lazy (on-demand when user views a contact).
 * Results cached in Sheets with 7-day TTL.
 */

const KontaktivoGemini = (() => {

  // ─── API Client ─────────────────────────────────────────

  function getApiKey(): string {
    const userKey = PropertiesService.getUserProperties().getProperty('KONTAKTIVO_GEMINI_API_KEY') || '';
    if (userKey) return userKey;
    return PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY') || '';
  }

  function setApiKey(key: string): void {
    PropertiesService.getScriptProperties().setProperty('GEMINI_API_KEY', key);
  }

  function setUserApiKey(key: string): void {
    PropertiesService.getUserProperties().setProperty('KONTAKTIVO_GEMINI_API_KEY', key);
  }

  function clearUserApiKey(): void {
    PropertiesService.getUserProperties().deleteProperty('KONTAKTIVO_GEMINI_API_KEY');
  }

  function hasUserApiKey(): boolean {
    return !!PropertiesService.getUserProperties().getProperty('KONTAKTIVO_GEMINI_API_KEY');
  }

  function callGemini(prompt: string): string {
    const cfg = KontaktivoConfig.GEMINI;
    const apiKey = getApiKey();
    if (!apiKey) {
      Logger.log('No Gemini API key set. Run setGeminiApiKey("your-key") first.');
      return '';
    }
    const url = `${cfg.API_BASE}/models/${cfg.MODEL}:generateContent?key=${apiKey}`;

    const payload = {
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.3,
        maxOutputTokens: 500,
      },
    };

    try {
      const response = UrlFetchApp.fetch(url, {
        method: 'post' as GoogleAppsScript.URL_Fetch.HttpMethod,
        headers: {
          'Content-Type': 'application/json',
        },
        payload: JSON.stringify(payload),
        muteHttpExceptions: true,
      });

      const code = response.getResponseCode();
      if (code !== 200) {
        Logger.log(`Gemini API error ${code}: ${response.getContentText().substring(0, 200)}`);
        return '';
      }

      const data = JSON.parse(response.getContentText());
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      return text.trim();
    } catch (e) {
      Logger.log(`Gemini call failed: ${e}`);
      return '';
    }
  }

  function isAvailable(): boolean {
    // Quick check: try a minimal call
    const result = callGemini('Reply with OK');
    return result.length > 0;
  }

  // ─── Thread Content Fetcher ─────────────────────────────

  function getThreadContent(threadId: string): string {
    try {
      const thread = GmailApp.getThreadById(threadId);
      if (!thread) return '';

      const messages = thread.getMessages();
      const parts: string[] = [];
      let totalChars = 0;
      const maxChars = KontaktivoConfig.GEMINI.MAX_THREAD_CHARS;

      for (const msg of messages) {
        if (totalChars >= maxChars) break;

        const from = msg.getFrom();
        const date = Utilities.formatDate(msg.getDate(), Session.getScriptTimeZone(), 'dd MMM yyyy');
        const body = msg.getPlainBody() || '';
        const truncBody = body.substring(0, maxChars - totalChars);

        const part = `[${date}] ${from}:\n${truncBody}`;
        parts.push(part);
        totalChars += part.length;
      }

      return parts.join('\n---\n');
    } catch (e) {
      Logger.log(`getThreadContent failed for ${threadId}: ${e}`);
      return '';
    }
  }

  // ─── Contact Context Generator ──────────────────────────

  interface ContactContext {
    summary: string;
    topics: string;
    openActions: string;
  }

  function generateContactContext(email: string): ContactContext | null {
    const contact = KontaktivoDb.getContact(email);
    if (!contact) return null;

    // Check cache
    const cachedAt = contact.ai_context_updated_at;
    if (cachedAt && !isCacheStale(cachedAt)) {
      return {
        summary: contact.context_summary || '',
        topics: contact.topics || '',
        openActions: contact.action_summary || '',
      };
    }

    // Get recent threads
    const convos = KontaktivoDb.getConversationsForContact(email, KontaktivoConfig.GEMINI.MAX_THREADS_PER_CONTACT);
    if (convos.length === 0) return null;

    // Fetch thread content
    const threadTexts: string[] = [];
    for (const conv of convos) {
      if (!conv.thread_id) continue;
      const content = getThreadContent(conv.thread_id);
      if (content) {
        threadTexts.push(`Subject: ${conv.subject || '(no subject)'}\n${content}`);
      }
    }

    if (threadTexts.length === 0) return null;

    const name = contact.name || email;
    const allContent = threadTexts.join('\n\n===\n\n');

    const prompt = `You are a personal CRM assistant. Analyze these email conversations between me and ${name}.

${allContent}

Provide exactly this JSON format (no markdown, no code fence):
{"summary":"One sentence: who is this person and what is our relationship about","topics":"Comma-separated key topics","openActions":"Any unanswered questions or pending action items, or empty string if none"}

Rules:
- Be specific and actionable, not generic
- Write in the same language as the emails
- summary: max 100 chars
- topics: max 5 topics
- openActions: concrete next steps, or "" if nothing is open`;

    const result = callGemini(prompt);
    if (!result) return null;

    try {
      // Parse JSON, handling potential markdown wrapping
      const cleaned = result.replace(/```json\s*/g, '').replace(/```\s*/g, '').trim();
      const parsed = JSON.parse(cleaned) as ContactContext;

      // Cache results
      KontaktivoDb.upsertContact({
        email: email,
        context_summary: parsed.summary || '',
        topics: parsed.topics || '',
        ai_context_updated_at: new Date().toISOString(),
      });

      // Also update conversation-level summaries
      for (const conv of convos) {
        if (conv.thread_id) {
          summarizeConversation(conv.thread_id);
        }
      }

      return parsed;
    } catch (e) {
      Logger.log(`Failed to parse Gemini response: ${result.substring(0, 200)}`);
      // Store raw summary even if JSON parsing fails
      KontaktivoDb.upsertContact({
        email: email,
        context_summary: result.substring(0, 200),
        ai_context_updated_at: new Date().toISOString(),
      });
      return { summary: result.substring(0, 200), topics: '', openActions: '' };
    }
  }

  // ─── Conversation Summarizer ────────────────────────────

  function summarizeConversation(threadId: string): { summary: string; hasOpenAction: boolean; actionSummary: string } {
    const content = getThreadContent(threadId);
    if (!content) return { summary: '', hasOpenAction: false, actionSummary: '' };

    const prompt = `Summarize this email thread in one sentence. Is there an unanswered question or pending action? Respond in JSON (no code fence):
{"summary":"One sentence summary","hasOpenAction":true/false,"actionSummary":"What needs to happen next, or empty"}

Write in the same language as the emails. Be specific.

${content}`;

    const result = callGemini(prompt);
    if (!result) return { summary: '', hasOpenAction: false, actionSummary: '' };

    try {
      const cleaned = result.replace(/```json\s*/g, '').replace(/```\s*/g, '').trim();
      const parsed = JSON.parse(cleaned);

      // Cache in conversation record
      KontaktivoDb.upsertConversation({
        thread_id: threadId,
        ai_summary: parsed.summary || '',
        has_open_action: parsed.hasOpenAction || false,
        action_summary: parsed.actionSummary || '',
      });

      return {
        summary: parsed.summary || '',
        hasOpenAction: parsed.hasOpenAction || false,
        actionSummary: parsed.actionSummary || '',
      };
    } catch (e) {
      Logger.log(`Failed to parse conversation summary: ${result.substring(0, 200)}`);
      return { summary: result.substring(0, 100), hasOpenAction: false, actionSummary: '' };
    }
  }

  // ─── Depth Scoring ──────────────────────────────────────

  function scoreDepth(threadId: string): number {
    const content = getThreadContent(threadId);
    if (!content || content.length < 100) return 0;

    const prompt = `Rate the depth of this email conversation on a scale of 0-100.
0 = purely transactional (invoice, scheduling)
30 = basic professional exchange
60 = substantive discussion with shared context
80 = deep collaboration, personal elements
100 = intimate, vulnerable, long-term relationship building

Reply with just the number, nothing else.

${content}`;

    const result = callGemini(prompt);
    const score = parseInt(result.trim());
    return isNaN(score) ? 0 : Math.min(100, Math.max(0, score));
  }

  // ─── Cache Management ──────────────────────────────────

  function isCacheStale(isoDate: string): boolean {
    if (!isoDate) return true;
    const cached = new Date(isoDate).getTime();
    const ttl = KontaktivoConfig.GEMINI.CACHE_TTL_DAYS * 86400000;
    return (Date.now() - cached) > ttl;
  }

  /**
   * Get context for a contact. Returns cached if fresh, generates if stale.
   * This is the main entry point for Cards.
   */
  function getContactContext(email: string): ContactContext | null {
    const contact = KontaktivoDb.getContact(email);
    if (!contact) return null;

    // Return cached if fresh
    if (contact.context_summary && contact.ai_context_updated_at && !isCacheStale(contact.ai_context_updated_at)) {
      return {
        summary: contact.context_summary,
        topics: contact.topics || '',
        openActions: '', // Would need separate lookup
      };
    }

    // Generate fresh context (this calls Gemini)
    return generateContactContext(email);
  }

  /**
   * Get the action summary for a recommendation.
   * Checks conversation-level cache first.
   */
  function getActionContext(email: string): string {
    const convos = KontaktivoDb.getConversationsForContact(email, 1);
    if (convos.length === 0) return '';

    const conv = convos[0];
    if (conv.action_summary) return conv.action_summary;
    if (conv.ai_summary) return conv.ai_summary;

    // No cached summary — try to generate one
    if (conv.thread_id) {
      const result = summarizeConversation(conv.thread_id);
      return result.actionSummary || result.summary || '';
    }

    return '';
  }

  // ─── Public API ─────────────────────────────────────────

  return {
    callGemini,
    isAvailable,
    getApiKey,
    setApiKey,
    setUserApiKey,
    clearUserApiKey,
    hasUserApiKey,
    getThreadContent,
    generateContactContext,
    summarizeConversation,
    scoreDepth,
    getContactContext,
    getActionContext,
    isCacheStale,
  };
})();

// ─── Debug / Test ─────────────────────────────────────────

/**
 * Set Gemini API key. Run once from the editor with your key.
 * Get a free key at https://aistudio.google.com/apikey
 *
 * Usage in Script Editor:
 *   1. Add this to the bottom of 08_Gemini.gs temporarily:
 *      function _setKey() { setGeminiApiKey('YOUR_KEY_HERE'); }
 *   2. Run _setKey, then delete the line.
 */
function setGeminiApiKey(key: string) {
  if (!key || key === 'YOUR_KEY_HERE') {
    Logger.log('Please provide a real API key.');
    return;
  }
  PropertiesService.getScriptProperties().setProperty('GEMINI_API_KEY', key);
  Logger.log('Gemini API key saved securely.');
}

function debugTestGemini() {
  // Test 1: Basic API call
  Logger.log('Test 1: Gemini API...');
  const result = KontaktivoGemini.callGemini('Reply with "Gemini works" and nothing else.');
  Logger.log(`Result: "${result}"`);

  if (!result) {
    Logger.log('Gemini API not available. Enable Generative Language API on your GCP project.');
    return;
  }

  // Test 2: Contact context for first person contact
  const persons = KontaktivoClassifier.getPersonContacts();
  if (persons.length > 0) {
    const testEmail = persons[0].email;
    Logger.log(`\nTest 2: Contact context for ${testEmail}...`);
    const context = KontaktivoGemini.generateContactContext(testEmail);
    Logger.log(`Context: ${JSON.stringify(context)}`);
  }
}
