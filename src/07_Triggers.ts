/**
 * Kontaktivo Triggers
 *
 * Time-Driven Triggers for automated operation:
 *   - Incremental scan: every 2 hours
 *   - Full scoring: daily at 6:00 AM
 *   - Weekly digest: Monday 8:00 AM
 *   - Meeting prep: daily 6:00 PM
 */

/**
 * Install all triggers. Run once after first setup.
 */
function setupTriggers(): void {
  // Remove existing triggers first
  const triggers = ScriptApp.getProjectTriggers();
  const managedFunctions = [
    'incrementalScanTrigger', 'dailyScoringTrigger',
    'meetingPrepTrigger', 'weeklyDigestTrigger',
  ];
  for (const trigger of triggers) {
    if (managedFunctions.includes(trigger.getHandlerFunction())) {
      ScriptApp.deleteTrigger(trigger);
    }
  }

  // Incremental scan every 2 hours
  ScriptApp.newTrigger('incrementalScanTrigger')
    .timeBased()
    .everyHours(2)
    .create();

  // Daily scoring at 6 AM
  ScriptApp.newTrigger('dailyScoringTrigger')
    .timeBased()
    .everyDays(1)
    .atHour(6)
    .create();

  // Meeting prep daily at 6 PM
  ScriptApp.newTrigger('meetingPrepTrigger')
    .timeBased()
    .everyDays(1)
    .atHour(18)
    .create();

  // Weekly digest Monday at 8 AM
  ScriptApp.newTrigger('weeklyDigestTrigger')
    .timeBased()
    .everyWeeks(1)
    .onWeekDay(ScriptApp.WeekDay.MONDAY)
    .atHour(8)
    .create();

  Logger.log('Triggers installed: incrementalScan (2h), dailyScoring (6 AM), meetingPrep (6 PM), weeklyDigest (Mon 8 AM)');
}

/**
 * Remove all Kontaktivo triggers.
 */
function removeTriggers(): void {
  const triggers = ScriptApp.getProjectTriggers();
  for (const trigger of triggers) {
    ScriptApp.deleteTrigger(trigger);
  }
  Logger.log('All triggers removed');
}

/**
 * Trigger handler: incremental scan.
 * Scans new sent mail since last cursor, classifies, scores.
 * Also scans received mail for known contacts (Sprint 3).
 */
function incrementalScanTrigger(): void {
  try {
    Logger.log('=== Incremental scan started ===');
    const scan = KontaktivoScanner.incrementalScan();
    const received = KontaktivoScanner.scanReceivedMail();
    const classify = KontaktivoClassifier.classifyAllContacts();
    Logger.log(`Scan sent: ${scan.scanned} threads in ${scan.elapsed}ms`);
    Logger.log(`Scan received: ${received.scanned} threads`);
    Logger.log(`Classify: ${classify.classified} contacts`);
    Logger.log('=== Incremental scan complete ===');
  } catch (e) {
    Logger.log(`Incremental scan error: ${e}`);
  }
}

/**
 * Trigger handler: daily scoring + recommendations refresh.
 */
function dailyScoringTrigger(): void {
  try {
    Logger.log('=== Daily scoring started ===');
    const result = KontaktivoScoring.scoreAllContacts();
    Logger.log(`Scored: ${result.scored} contacts, ${result.recommendations} recommendations`);
    Logger.log('=== Daily scoring complete ===');
  } catch (e) {
    Logger.log(`Daily scoring error: ${e}`);
  }
}

/**
 * Trigger handler: meeting prep (daily 6 PM).
 * Gets tomorrow's calendar events, looks up attendees in DB, stores prep data.
 */
function meetingPrepTrigger(): void {
  try {
    Logger.log('=== Meeting prep started ===');

    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setHours(0, 0, 0, 0);

    const events = CalendarApp.getDefaultCalendar().getEventsForDay(tomorrow);
    const prepData: Array<{
      event_title: string;
      time: string;
      attendees: Array<{ name: string; email: string; context: string; score: number }>;
    }> = [];

    for (const event of events) {
      const guests = event.getGuestList(false);
      if (guests.length === 0) continue;

      const attendees: Array<{ name: string; email: string; context: string; score: number }> = [];

      for (const guest of guests) {
        const guestEmail = guest.getEmail().toLowerCase();
        const contact = KontaktivoDb.getContact(guestEmail);
        if (contact && contact.category === 'person') {
          const convos = KontaktivoDb.getConversationsForContact(guestEmail, 1);
          const lastSubject = convos.length > 0 ? (convos[0].subject || '') : '';
          const contextParts: string[] = [];
          if (contact.context_summary) contextParts.push(String(contact.context_summary));
          if (lastSubject) contextParts.push('Last: ' + lastSubject);

          attendees.push({
            name: contact.name || guest.getName() || guestEmail,
            email: guestEmail,
            context: contextParts.join(' | ') || 'No context yet',
            score: Math.round(parseFloat(contact.relationship_score) || 0),
          });
        }
      }

      if (attendees.length > 0) {
        const startTime = event.getStartTime();
        prepData.push({
          event_title: event.getTitle() || '(no title)',
          time: Utilities.formatDate(startTime, Session.getScriptTimeZone(), 'HH:mm'),
          attendees: attendees,
        });
      }
    }

    // Store in sync_state with date key
    const dateKey = Utilities.formatDate(tomorrow, Session.getScriptTimeZone(), 'yyyy-MM-dd');
    KontaktivoDb.setSyncState('meeting_prep_' + dateKey, JSON.stringify(prepData));

    Logger.log(`Meeting prep: ${prepData.length} meetings with known contacts for ${dateKey}`);
    Logger.log('=== Meeting prep complete ===');
  } catch (e) {
    Logger.log(`Meeting prep error: ${e}`);
  }
}

/**
 * Trigger handler: weekly digest email (Monday 8 AM).
 * Sends summary of contacts needing attention, score changes, and stats.
 */
function weeklyDigestTrigger(): void {
  try {
    Logger.log('=== Weekly digest started ===');

    const userEmail = Session.getActiveUser().getEmail();

    // 1. Top contacts needing attention
    const recommendations = KontaktivoDb.getActiveRecommendations(5);

    // 2. All person contacts for stats
    const allContacts = KontaktivoDb.getAllContacts();
    const persons = allContacts.filter(c => c.category === 'person');
    const totalContacts = allContacts.length;

    // 3. Score changes: compare current scores to last week's snapshot
    const lastWeekScoresRaw = KontaktivoDb.getSyncState('weekly_scores_snapshot');
    const lastWeekScores: Record<string, number> = lastWeekScoresRaw ? JSON.parse(lastWeekScoresRaw) : {};
    const scoreChanges: Array<{ name: string; email: string; change: number; current: number }> = [];

    const currentScores: Record<string, number> = {};
    for (const person of persons) {
      const score = Math.round(parseFloat(person.relationship_score) || 0);
      currentScores[person.email] = score;
      const prev = lastWeekScores[person.email];
      if (prev !== undefined) {
        const change = score - prev;
        if (Math.abs(change) >= 5) {
          scoreChanges.push({
            name: person.name || person.email,
            email: person.email,
            change: change,
            current: score,
          });
        }
      }
    }
    scoreChanges.sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
    const topChanges = scoreChanges.slice(0, 5);

    // 4. Network stats
    const totalScanned = parseInt(KontaktivoDb.getSyncState('total_scanned') || '0');
    const newThisWeek = persons.filter(p => {
      if (!p.created_at) return false;
      const created = new Date(p.created_at).getTime();
      const weekAgo = Date.now() - 7 * 86400000;
      return created > weekAgo;
    }).length;

    // 5. Build HTML email (localized DE/EN via T())
    const needAttention = recommendations.length;
    const weekDate = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'dd MMM');
    const subject = T('digest.subject', { date: weekDate, n: needAttention });

    let html = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
        <h2 style="color: #1a73e8; margin-bottom: 4px;">${T('digest.title')}</h2>
        <p style="color: #666; margin-top: 0;">${T('digest.tagline')}</p>
        <hr style="border: none; border-top: 1px solid #e0e0e0;">
    `;

    // Contacts needing attention
    if (recommendations.length > 0) {
      html += `<h3 style="color: #333;">${T('digest.attention')}</h3><table style="width: 100%; border-collapse: collapse;">`;
      for (const rec of recommendations) {
        const contact = KontaktivoDb.getContact(rec.contact_email);
        const name = contact?.name || rec.contact_email;
        const tier = contact?.tier || '';
        html += `
          <tr style="border-bottom: 1px solid #f0f0f0;">
            <td style="padding: 8px 0;"><strong>${escapeHtmlTrigger(name)}</strong> <span style="color: #888;">(${escapeHtmlTrigger(tier)})</span></td>
            <td style="padding: 8px 0; color: #666; font-size: 13px;">${escapeHtmlTrigger(rec.reason_text || '')}</td>
          </tr>
        `;
      }
      html += `</table>`;
    } else {
      html += `<p style="color: #4caf50;">${T('digest.all_caught_up')}</p>`;
    }

    // Score changes
    if (topChanges.length > 0) {
      html += `<h3 style="color: #333; margin-top: 24px;">${T('digest.score_changes')}</h3><table style="width: 100%; border-collapse: collapse;">`;
      for (const ch of topChanges) {
        const arrow = ch.change > 0 ? '↑' : '↓';
        const color = ch.change > 0 ? '#4caf50' : '#f44336';
        html += `
          <tr style="border-bottom: 1px solid #f0f0f0;">
            <td style="padding: 6px 0;">${escapeHtmlTrigger(ch.name)}</td>
            <td style="padding: 6px 0; color: ${color}; font-weight: bold;">${arrow} ${ch.change > 0 ? '+' : ''}${ch.change}</td>
            <td style="padding: 6px 0; color: #888;">${T('digest.now', { n: ch.current })}</td>
          </tr>
        `;
      }
      html += `</table>`;
    }

    // Network stats
    html += `
      <h3 style="color: #333; margin-top: 24px;">${T('digest.stats')}</h3>
      <table style="width: 100%; border-collapse: collapse;">
        <tr><td style="padding: 4px 0; color: #666;">${T('digest.total_contacts')}</td><td style="padding: 4px 0;"><strong>${T('digest.people_total', { n: persons.length, total: totalContacts })}</strong></td></tr>
        <tr><td style="padding: 4px 0; color: #666;">${T('digest.new_this_week')}</td><td style="padding: 4px 0;"><strong>${newThisWeek}</strong></td></tr>
        <tr><td style="padding: 4px 0; color: #666;">${T('digest.threads_scanned')}</td><td style="padding: 4px 0;"><strong>${totalScanned}</strong></td></tr>
      </table>
    `;

    html += `
        <hr style="border: none; border-top: 1px solid #e0e0e0; margin-top: 24px;">
        <p style="color: #999; font-size: 12px;">${T('digest.footer')}</p>
      </div>
    `;

    // Send email
    GmailApp.sendEmail(userEmail, subject, '', { htmlBody: html });

    // Save current scores as snapshot for next week's comparison
    KontaktivoDb.setSyncState('weekly_scores_snapshot', JSON.stringify(currentScores));

    Logger.log(`Weekly digest sent to ${userEmail}: ${needAttention} recommendations, ${topChanges.length} score changes`);
    Logger.log('=== Weekly digest complete ===');
  } catch (e) {
    Logger.log(`Weekly digest error: ${e}`);
  }
}

/** HTML escape helper for trigger email content */
function escapeHtmlTrigger(str: string): string {
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Full pipeline: scan + classify + score.
 * Run manually for first setup or troubleshooting.
 */
function runFullPipeline(): void {
  Logger.log('=== Full pipeline started ===');

  const scan = KontaktivoScanner.scanSentMail();
  Logger.log(`1. Scan sent: ${scan.scanned} threads, ${scan.contacts} new contacts`);

  const received = KontaktivoScanner.scanReceivedMail();
  Logger.log(`1b. Scan received: ${received.scanned} threads`);

  const classify = KontaktivoClassifier.classifyAllContacts();
  Logger.log(`2. Classify: ${classify.classified} contacts`);

  const score = KontaktivoScoring.scoreAllContacts();
  Logger.log(`3. Score: ${score.scored} contacts, ${score.recommendations} recommendations`);

  Logger.log('=== Full pipeline complete ===');
  Logger.log(`Sheet: ${KontaktivoDb.getSpreadsheetUrl()}`);
}
