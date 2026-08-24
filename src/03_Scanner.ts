/**
 * Kontaktivo Gmail Scanner
 *
 * Scans sent mail to build the contact graph.
 * Strategy: newest-first, chunked, resumable via sync_state cursor.
 * Stays under 4 minutes (leaves 2 min buffer from 6 min Apps Script limit).
 */

const KontaktivoScanner = (() => {

  let _myEmails: Set<string> | null = null;

  /**
   * Get all email addresses belonging to the current user.
   * Includes primary Gmail and all Send-As aliases (custom domains).
   */
  function getMyEmails(): Set<string> {
    if (_myEmails) return _myEmails;

    _myEmails = new Set<string>();
    // Primary email
    _myEmails.add(Session.getActiveUser().getEmail().toLowerCase());

    // Send-As aliases (custom domains like info@retostuber.com)
    try {
      const aliases = GmailApp.getAliases();
      for (const alias of aliases) {
        _myEmails.add(alias.toLowerCase());
      }
    } catch (e) {
      Logger.log(`Could not fetch aliases: ${e}`);
    }

    Logger.log(`My emails: ${[..._myEmails].join(', ')}`);
    return _myEmails;
  }

  function isMyEmail(email: string): boolean {
    return getMyEmails().has(email.toLowerCase());
  }

  function extractEmailsFromHeader(header: string): string[] {
    if (!header) return [];
    // Match email patterns: "Name <email>" or bare "email@domain"
    const emails: string[] = [];
    const regex = /[\w.+-]+@[\w.-]+\.\w{2,}/g;
    let match;
    while ((match = regex.exec(header)) !== null) {
      emails.push(match[0].toLowerCase().trim());
    }
    return [...new Set(emails)]; // dedupe
  }

  function extractNameFromHeader(header: string, email: string): string {
    // Try to find "Name <email>" pattern
    const pattern = new RegExp(`["']?([^"'<]+?)["']?\\s*<${email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}>`, 'i');
    const match = header.match(pattern);
    if (match && match[1] && match[1].trim()) {
      return match[1].trim();
    }
    // Fallback: capitalize email prefix
    const prefix = email.split('@')[0];
    return prefix.replace(/[._-]/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
  }

  function getDomainFromEmail(email: string): string {
    return email.split('@')[1] || '';
  }

  /**
   * Main scan function. Call from a Time-Driven Trigger or manually.
   * Scans sent mail, extracts contacts, writes to Sheets.
   * Resumable: stores cursor in sync_state.
   */
  function scanSentMail(): { scanned: number; contacts: number; elapsed: number } {
    const startTime = Date.now();
    const maxRuntime = KontaktivoConfig.SCAN_MAX_RUNTIME_MS;
    let totalScanned = 0;
    let newContacts = 0;

    // Get cursor: how far back we've scanned
    const lastScanDate = KontaktivoDb.getSyncState('last_scan_cursor');
    const scanFrom = lastScanDate || getDefaultScanStart();
    const batchSize = KontaktivoConfig.SCAN_BATCH_SIZE;

    Logger.log(`Starting scan from: ${scanFrom}`);

    let start = 0;
    let hasMore = true;

    while (hasMore && (Date.now() - startTime) < maxRuntime) {
      const query = `in:sent after:${scanFrom}`;
      const threads = GmailApp.search(query, start, batchSize);

      if (threads.length === 0) {
        hasMore = false;
        break;
      }

      for (const thread of threads) {
        if ((Date.now() - startTime) >= maxRuntime) break;

        try {
          const result = processThread(thread);
          totalScanned++;
          newContacts += result.newContacts;
        } catch (e) {
          Logger.log(`Error processing thread ${thread.getId()}: ${e}`);
        }
      }

      start += batchSize;

      // Safety: if we've been running too long, save progress and exit
      if ((Date.now() - startTime) >= maxRuntime * 0.9) {
        break;
      }
    }

    // Update cursor to today
    KontaktivoDb.setSyncState('last_scan_cursor', formatDateForQuery(new Date()));
    KontaktivoDb.setSyncState('last_scan_at', new Date().toISOString());
    KontaktivoDb.setSyncState('total_scanned', String(
      parseInt(KontaktivoDb.getSyncState('total_scanned') || '0') + totalScanned
    ));

    const elapsed = Date.now() - startTime;
    Logger.log(`Scan complete: ${totalScanned} threads, ${newContacts} new contacts, ${elapsed}ms`);

    return { scanned: totalScanned, contacts: newContacts, elapsed };
  }

  function processThread(thread: GoogleAppsScript.Gmail.GmailThread): { newContacts: number } {
    let newContacts = 0;
    const messages = thread.getMessages();
    const threadId = thread.getId();

    const participants = new Set<string>();
    let firstDate: Date | null = null;
    let lastDate: Date | null = null;
    let sentCount = 0;
    let receivedCount = 0;

    for (const msg of messages) {
      const from = extractEmailsFromHeader(msg.getFrom());
      const to = extractEmailsFromHeader(msg.getTo());
      const cc = extractEmailsFromHeader(msg.getCc() || '');
      const date = new Date(msg.getDate().getTime());

      const allRecipients = [...to, ...cc];
      const isSentByMe = from.some(e => isMyEmail(e));

      // Track participants (exclude all my emails)
      [...from, ...allRecipients].forEach(e => {
        if (!isMyEmail(e)) participants.add(e);
      });

      // Track dates
      if (!firstDate || date < firstDate) firstDate = date;
      if (!lastDate || date > lastDate) lastDate = date;

      // Track sent/received per contact
      if (isSentByMe) {
        sentCount++;
        for (const email of allRecipients) {
          if (isMyEmail(email)) continue;
          updateContactInteraction(email, msg.getTo(), 'sent', date);
        }
      } else {
        receivedCount++;
        for (const email of from) {
          if (isMyEmail(email)) continue;
          updateContactInteraction(email, msg.getFrom(), 'received', date);
        }
      }
    }

    // Upsert conversation record
    KontaktivoDb.upsertConversation({
      thread_id: threadId,
      subject: thread.getFirstMessageSubject() || '(no subject)',
      participants: [...participants].join(', '),
      message_count: messages.length,
      started_at: firstDate ? firstDate.toISOString() : '',
      last_message_at: lastDate ? lastDate.toISOString() : '',
      status: 'active',
    });

    return { newContacts };
  }

  function updateContactInteraction(
    email: string,
    rawHeader: string,
    direction: 'sent' | 'received',
    date: Date
  ): void {
    const existing = KontaktivoDb.getContact(email);
    const domain = getDomainFromEmail(email);
    const name = existing?.name || extractNameFromHeader(rawHeader, email);

    const data: Record<string, any> = {
      email: email.toLowerCase(),
      name: name,
      domain: domain,
      category: existing?.category || '', // classifier fills this later
      last_interaction: date.toISOString(),
    };

    if (direction === 'sent') {
      data.total_sent = (parseInt(existing?.total_sent || '0') || 0) + 1;
      data.last_sent = date.toISOString();
    } else {
      data.total_received = (parseInt(existing?.total_received || '0') || 0) + 1;
      data.last_received = date.toISOString();
    }

    if (!existing?.first_interaction || date.toISOString() < existing.first_interaction) {
      data.first_interaction = date.toISOString();
    }

    KontaktivoDb.upsertContact(data);
  }

  function getDefaultScanStart(): string {
    const d = new Date();
    d.setMonth(d.getMonth() - KontaktivoConfig.SCAN_MONTHS_DEFAULT);
    return formatDateForQuery(d);
  }

  function formatDateForQuery(date: Date): string {
    // Gmail search format: YYYY/MM/DD
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}/${m}/${d}`;
  }

  /**
   * Incremental scan: only new messages since last scan.
   * Call this from a recurring Time-Driven Trigger.
   */
  function incrementalScan(): { scanned: number; contacts: number; elapsed: number } {
    return scanSentMail(); // cursor-based, only scans new stuff
  }

  /**
   * Scan received mail for contacts already in the DB (category='person').
   * Updates total_received, last_received, last_interaction.
   * Only checks mail from known person contacts to avoid scanning everything.
   */
  function scanReceivedMail(): { scanned: number; updated: number; elapsed: number } {
    const startTime = Date.now();
    const maxRuntime = KontaktivoConfig.SCAN_MAX_RUNTIME_MS;
    let totalScanned = 0;
    let updated = 0;

    // Get last received scan date
    const lastReceivedScan = KontaktivoDb.getSyncState('last_received_scan_cursor');
    const scanFrom = lastReceivedScan || getDefaultScanStart();

    // Get all person contacts to scan received mail from
    const persons = KontaktivoDb.getContactsByFilter(c => c.category === 'person');
    if (persons.length === 0) {
      return { scanned: 0, updated: 0, elapsed: Date.now() - startTime };
    }

    Logger.log(`Scanning received mail for ${persons.length} person contacts since ${scanFrom}`);

    for (const person of persons) {
      if ((Date.now() - startTime) >= maxRuntime) break;

      const email = person.email;
      if (!email) continue;

      const query = `from:${email} after:${scanFrom}`;
      let threads: GoogleAppsScript.Gmail.GmailThread[];
      try {
        threads = GmailApp.search(query, 0, 50);
      } catch (e) {
        Logger.log(`Error searching received from ${email}: ${e}`);
        continue;
      }

      if (threads.length === 0) continue;

      let receivedCount = 0;
      let latestDate: Date | null = null;

      for (const thread of threads) {
        if ((Date.now() - startTime) >= maxRuntime) break;

        const messages = thread.getMessages();
        for (const msg of messages) {
          const fromEmails = extractEmailsFromHeader(msg.getFrom());
          if (fromEmails.includes(email.toLowerCase())) {
            receivedCount++;
            const msgDate = new Date(msg.getDate().getTime());
            if (!latestDate || msgDate > latestDate) {
              latestDate = msgDate;
            }
          }
        }
        totalScanned++;
      }

      if (receivedCount > 0) {
        const existingReceived = parseInt(person.total_received || '0') || 0;
        const updateData: Record<string, any> = {
          email: email,
          total_received: existingReceived + receivedCount,
        };
        if (latestDate) {
          updateData.last_received = latestDate.toISOString();
          // Update last_interaction if this is more recent
          if (!person.last_interaction || latestDate.toISOString() > person.last_interaction) {
            updateData.last_interaction = latestDate.toISOString();
          }
        }
        KontaktivoDb.upsertContact(updateData);
        updated++;
      }
    }

    // Update cursor
    KontaktivoDb.setSyncState('last_received_scan_cursor', formatDateForQuery(new Date()));

    const elapsed = Date.now() - startTime;
    Logger.log(`Received scan: ${totalScanned} threads, ${updated} contacts updated, ${elapsed}ms`);
    return { scanned: totalScanned, updated, elapsed };
  }

  return {
    scanSentMail,
    incrementalScan,
    scanReceivedMail,
    extractEmailsFromHeader,
    extractNameFromHeader,
    getDomainFromEmail,
    isMyEmail,
    getMyEmails,
  };
})();

// ─── Global test function ──────────────────────────────────

function test_scanSentMail() {
  const result = KontaktivoScanner.scanSentMail();
  Logger.log(`Test scan: ${JSON.stringify(result)}`);
}
