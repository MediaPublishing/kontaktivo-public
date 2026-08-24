/**
 * Kontaktivo Contact Classifier
 *
 * 4-layer classification: Domain Blocklist → Header Check → Pattern → (AI in Sprint 2)
 * Categories: person | newsletter | automated | transactional | spam
 */

const KontaktivoClassifier = (() => {

  type Category = 'person' | 'newsletter' | 'automated' | 'transactional' | 'spam' | 'meeting_notes' | '';

  function classifyContact(contact: Record<string, any>): Category {
    const email = (contact.email || '').toLowerCase();
    const domain = (contact.domain || '').toLowerCase();
    const totalSent = parseInt(contact.total_sent || '0') || 0;
    const totalReceived = parseInt(contact.total_received || '0') || 0;

    // Layer 1: Domain blocklist
    if (isBlockedDomain(email, domain)) return 'automated';

    // Layer 1b: Meeting note senders
    if (isMeetingNoteSender(email)) return 'meeting_notes';

    // Layer 2: Pattern-based
    if (isNewsletter(email, domain, totalSent, totalReceived)) return 'newsletter';
    if (isAutomated(email, domain, totalSent, totalReceived)) return 'automated';

    // Layer 3: If we sent to them AND they replied, likely a person
    if (totalSent > 0 && totalReceived > 0) return 'person';

    // Layer 3b: If we sent to them multiple times, likely a person
    if (totalSent >= 2) return 'person';

    // Layer 3c: High receive, zero sent = likely automated
    if (totalSent === 0 && totalReceived > 5) return 'automated';

    // Default: unclassified (AI will handle in Sprint 2)
    return '';
  }

  function isBlockedDomain(email: string, domain: string): boolean {
    // Exact match
    if (KontaktivoConfig.DOMAIN_BLOCKLIST.includes(email)) return true;

    // Domain match
    if (KontaktivoConfig.AUTOMATED_DOMAINS.includes(domain)) return true;

    // Pattern match
    for (const pattern of KontaktivoConfig.DOMAIN_BLOCKLIST_PATTERNS) {
      if (pattern.test(email)) return true;
    }

    return false;
  }

  function isMeetingNoteSender(email: string): boolean {
    return KontaktivoConfig.MEETING_NOTE_SENDERS.includes(email);
  }

  function isNewsletter(email: string, domain: string, sent: number, received: number): boolean {
    // Zero sent, many received = newsletter or automated
    if (sent === 0 && received > 3) {
      // Check for common newsletter patterns
      if (email.startsWith('newsletter@')) return true;
      if (email.startsWith('digest@')) return true;
      if (email.startsWith('updates@')) return true;
      if (email.startsWith('weekly@')) return true;
      if (email.startsWith('hello@') && received > 5) return true;
    }
    return false;
  }

  function isAutomated(email: string, domain: string, sent: number, received: number): boolean {
    // Never sent, high volume received
    if (sent === 0 && received > 10) return true;

    // Known automated prefixes
    const automatedPrefixes = [
      'noreply', 'no-reply', 'donotreply', 'notifications',
      'alert', 'alerts', 'monitoring', 'system', 'admin',
      'support@', 'help@', 'info@', 'billing@', 'invoices@',
      'receipts@', 'orders@', 'shipping@', 'delivery@',
    ];
    for (const prefix of automatedPrefixes) {
      if (email.startsWith(prefix)) return true;
    }

    return false;
  }

  /**
   * Run classifier on all unclassified contacts.
   * Call after scanner completes.
   */
  function classifyAllContacts(): { classified: number; breakdown: Record<string, number> } {
    const contacts = KontaktivoDb.getAllContacts();
    let classified = 0;
    const breakdown: Record<string, number> = {};

    for (const contact of contacts) {
      if (contact.category && contact.category !== '') continue; // already classified

      const category = classifyContact(contact);
      if (category) {
        KontaktivoDb.upsertContact({ email: contact.email, category });
        classified++;
        breakdown[category] = (breakdown[category] || 0) + 1;
      }
    }

    Logger.log(`Classified ${classified} contacts: ${JSON.stringify(breakdown)}`);
    return { classified, breakdown };
  }

  /**
   * Get only "person" contacts (filtered view for scoring/recommendations).
   */
  function getPersonContacts(): Record<string, any>[] {
    return KontaktivoDb.getContactsByFilter(c =>
      c.category === 'person' && !c.is_muted
    );
  }

  /**
   * Parse meeting notes from known senders (Granola, TLDV, Otter, etc.).
   * Searches Gmail for meeting note emails in the last 7 days,
   * extracts mentioned contact names/emails, links to relevant contacts.
   */
  function parseMeetingNotes(): { parsed: number; linked: number } {
    let parsed = 0;
    let linked = 0;

    const senders = KontaktivoConfig.MEETING_NOTE_SENDERS;
    if (senders.length === 0) return { parsed, linked };

    // Build query for all meeting note senders in last 7 days
    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
    const afterDate = Utilities.formatDate(sevenDaysAgo, Session.getScriptTimeZone(), 'yyyy/MM/dd');

    const fromClause = senders.map(s => `from:${s}`).join(' OR ');
    const query = `(${fromClause}) after:${afterDate}`;

    let threads: GoogleAppsScript.Gmail.GmailThread[];
    try {
      threads = GmailApp.search(query, 0, 50);
    } catch (e) {
      Logger.log(`Error searching meeting notes: ${e}`);
      return { parsed, linked };
    }

    // Get all known person contacts for matching
    const persons = KontaktivoDb.getContactsByFilter(c => c.category === 'person');
    const personEmails = new Set(persons.map(p => (p.email || '').toLowerCase()));
    const personNames = new Map<string, string>(); // lowercase name → email
    for (const p of persons) {
      if (p.name) {
        personNames.set(String(p.name).toLowerCase(), p.email);
      }
    }

    for (const thread of threads) {
      const messages = thread.getMessages();
      const threadId = thread.getId();
      const subject = thread.getFirstMessageSubject() || '(meeting notes)';

      for (const msg of messages) {
        const fromEmails = KontaktivoScanner.extractEmailsFromHeader(msg.getFrom());
        const isMeetingNote = fromEmails.some(e => senders.includes(e));
        if (!isMeetingNote) continue;

        parsed++;
        const body = msg.getPlainBody() || '';
        const matchedContacts: string[] = [];

        // Match emails in the body
        const emailRegex = /[\w.+-]+@[\w.-]+\.\w{2,}/g;
        let match;
        while ((match = emailRegex.exec(body)) !== null) {
          const foundEmail = match[0].toLowerCase();
          if (personEmails.has(foundEmail)) {
            matchedContacts.push(foundEmail);
          }
        }

        // Match known person names in the body (only names with 2+ words to avoid false positives)
        for (const [name, email] of personNames.entries()) {
          if (name.split(' ').length >= 2 && body.toLowerCase().includes(name)) {
            if (!matchedContacts.includes(email)) {
              matchedContacts.push(email);
            }
          }
        }

        // Link meeting note to matched contacts via conversation record
        if (matchedContacts.length > 0) {
          KontaktivoDb.upsertConversation({
            thread_id: threadId,
            subject: subject,
            participants: matchedContacts.join(', '),
            message_count: messages.length,
            started_at: msg.getDate().toISOString(),
            last_message_at: msg.getDate().toISOString(),
            topic: 'meeting_notes',
            status: 'active',
          });
          linked++;
        }
      }
    }

    Logger.log(`Meeting notes: parsed ${parsed} emails, linked ${linked} to contacts`);
    return { parsed, linked };
  }

  return {
    classifyContact,
    classifyAllContacts,
    getPersonContacts,
    isBlockedDomain,
    isMeetingNoteSender,
    parseMeetingNotes,
  };
})();

function test_classifyAll() {
  const result = KontaktivoClassifier.classifyAllContacts();
  Logger.log(`Classification: ${JSON.stringify(result)}`);
}
