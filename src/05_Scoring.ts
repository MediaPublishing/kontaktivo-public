/**
 * Kontaktivo Scoring Engine — Pass 1 (Heuristic)
 *
 * Scores contacts on 4 of 5 dimensions without AI.
 * Depth (5th dimension) is added on-demand via Gemini in Sprint 2.
 *
 * Relationship Score (0-100):
 *   Recency(0.30) + Frequency(0.25) + Reciprocity(0.20) + Duration(0.10)
 *   + Depth(0.15) = 0 until Sprint 2
 *
 * Urgency Score (0-100): MAX of FollowUp, Decay, Milestone signals.
 */

const KontaktivoScoring = (() => {

  const W = KontaktivoConfig.SCORING;

  function scoreRecency(lastInteraction: string): number {
    if (!lastInteraction) return 0;
    const days = daysSince(lastInteraction);
    if (days < 7) return 100;
    if (days < 30) return 80;
    if (days < 90) return 50;
    if (days < 180) return 25;
    if (days < 365) return 10;
    return 0;
  }

  function scoreFrequency(totalMessages: number, firstInteraction: string): number {
    if (!firstInteraction || totalMessages === 0) return 0;
    const months = Math.max(1, daysSince(firstInteraction) / 30);
    const messagesPerMonth = totalMessages / months;
    return Math.min(100, Math.log2(messagesPerMonth + 1) * 25);
  }

  function scoreReciprocity(sent: number, received: number): number {
    const max = Math.max(sent, received, 1);
    const min = Math.min(sent, received);
    return (min / max) * 100;
  }

  function scoreDuration(firstInteraction: string): number {
    if (!firstInteraction) return 0;
    const months = daysSince(firstInteraction) / 30;
    return Math.min(100, months * 5);
  }

  function calculateRelationshipScore(contact: Record<string, any>): number {
    const sent = parseInt(contact.total_sent || '0') || 0;
    const received = parseInt(contact.total_received || '0') || 0;
    const total = sent + received;

    const recency = scoreRecency(contact.last_interaction);
    const frequency = scoreFrequency(total, contact.first_interaction);
    const reciprocity = scoreReciprocity(sent, received);
    const duration = scoreDuration(contact.first_interaction);

    // Pass 1: no Depth score (AI, Sprint 2). Redistribute weight proportionally.
    const availableWeight = W.RECENCY_WEIGHT + W.FREQUENCY_WEIGHT + W.RECIPROCITY_WEIGHT + W.DURATION_WEIGHT;
    const score =
      (recency * W.RECENCY_WEIGHT +
       frequency * W.FREQUENCY_WEIGHT +
       reciprocity * W.RECIPROCITY_WEIGHT +
       duration * W.DURATION_WEIGHT) / availableWeight;

    return Math.round(score * 100) / 100;
  }

  function calculateUrgencyScore(contact: Record<string, any>): { score: number; reason: string; code: string } {
    const signals: { score: number; reason: string; code: string }[] = [];

    // Decay signal
    const decayResult = detectDecay(contact);
    if (decayResult) signals.push(decayResult);

    // Milestone signal
    const milestoneResult = detectMilestone(contact);
    if (milestoneResult) signals.push(milestoneResult);

    // Follow-up detection is basic in Sprint 1 (AI-powered in Sprint 2)
    // For now: if they replied and you haven't sent in 3+ days
    const awaitingReply = detectBasicFollowUp(contact);
    if (awaitingReply) signals.push(awaitingReply);

    if (signals.length === 0) return { score: 0, reason: '', code: '' };

    // Return highest urgency signal
    signals.sort((a, b) => b.score - a.score);
    return signals[0];
  }

  function detectDecay(contact: Record<string, any>): { score: number; reason: string; code: string } | null {
    const sent = parseInt(contact.total_sent || '0') || 0;
    const received = parseInt(contact.total_received || '0') || 0;
    const total = sent + received;

    if (total < 3) return null; // not enough data

    const daysSinceFirst = daysSince(contact.first_interaction);
    if (daysSinceFirst < 60) return null; // too young to detect decay

    const avgGapDays = daysSinceFirst / total;
    const currentGap = daysSince(contact.last_interaction);

    if (currentGap > avgGapDays * 3) {
      return {
        score: KontaktivoConfig.URGENCY.DECAY_MAJOR,
        reason: `No contact in ${Math.round(currentGap)} days (avg gap: ${Math.round(avgGapDays)} days)`,
        code: 'decay',
      };
    }
    if (currentGap > avgGapDays * 2) {
      return {
        score: KontaktivoConfig.URGENCY.DECAY_MODERATE,
        reason: `${Math.round(currentGap)} days since last contact (usually every ${Math.round(avgGapDays)} days)`,
        code: 'decay',
      };
    }
    return null;
  }

  function detectMilestone(contact: Record<string, any>): { score: number; reason: string; code: string } | null {
    const tier = contact.tier || '';
    const days = daysSince(contact.last_interaction);
    const U = KontaktivoConfig.URGENCY;

    if (tier === 'inner_circle' && days > U.MILESTONE_INNER_CIRCLE_DAYS) {
      return { score: 70, reason: `Inner circle contact, ${Math.round(days)} days without contact`, code: 'milestone' };
    }
    if (tier === 'active' && days > U.MILESTONE_ACTIVE_DAYS) {
      return { score: 60, reason: `Active contact, ${Math.round(days)} days without contact`, code: 'milestone' };
    }
    if (tier === 'warm' && days > U.MILESTONE_WARM_DAYS) {
      return { score: 40, reason: `Warm contact, ${Math.round(days)} days without contact`, code: 'reconnect' };
    }
    return null;
  }

  function detectBasicFollowUp(contact: Record<string, any>): { score: number; reason: string; code: string } | null {
    const lastReceived = contact.last_received;
    const lastSent = contact.last_sent;

    if (!lastReceived) return null;

    // They sent more recently than you
    if (lastSent && lastReceived > lastSent) {
      const daysSinceTheirReply = daysSince(lastReceived);
      if (daysSinceTheirReply >= 3) {
        return {
          score: KontaktivoConfig.URGENCY.FOLLOW_UP_UNANSWERED,
          reason: `They replied ${Math.round(daysSinceTheirReply)} days ago, you haven't responded`,
          code: 'awaiting_reply',
        };
      }
    }
    return null;
  }

  function assignTier(score: number): string {
    const tiers = KontaktivoConfig.TIERS;
    if (score >= tiers.INNER_CIRCLE.minScore) return tiers.INNER_CIRCLE.name;
    if (score >= tiers.ACTIVE.minScore) return tiers.ACTIVE.name;
    if (score >= tiers.WARM.minScore) return tiers.WARM.name;
    if (score >= tiers.ACQUAINTANCE.minScore) return tiers.ACQUAINTANCE.name;
    if (score >= tiers.COLD.minScore) return tiers.COLD.name;
    return tiers.DORMANT.name;
  }

  /**
   * Score all person contacts. Run as batch after classification.
   */
  function scoreAllContacts(): { scored: number; recommendations: number } {
    const contacts = KontaktivoClassifier.getPersonContacts();
    let scored = 0;
    let recommendations = 0;

    // Existing recommendations, indexed by contact. Prevents the daily
    // trigger from stacking duplicates and re-surfacing freshly dismissed
    // contacts on every run.
    const nowIso = new Date().toISOString();
    const dismissCooldownMs = KontaktivoConfig.RECOMMENDATION_EXPIRY_DAYS * 86400000;
    const hasPending: Record<string, boolean> = {};
    const recentlyDismissed: Record<string, boolean> = {};
    for (const rec of KontaktivoDb.getAllRecommendations()) {
      const key = String(rec.contact_email || '').toLowerCase();
      if (!key) continue;
      if (rec.status === 'pending' && (!rec.expires_at || rec.expires_at > nowIso)) {
        hasPending[key] = true;
      } else if (rec.status === 'dismissed' && rec.created_at &&
                 Date.now() - new Date(rec.created_at).getTime() < dismissCooldownMs) {
        recentlyDismissed[key] = true;
      }
    }

    for (const contact of contacts) {
      const relScore = calculateRelationshipScore(contact);
      const tier = assignTier(relScore);
      const urgency = calculateUrgencyScore({ ...contact, tier });

      KontaktivoDb.upsertContact({
        email: contact.email,
        relationship_score: relScore,
        urgency_score: urgency.score,
        tier: tier,
      });

      // Generate recommendation if urgency is high enough — but only if the
      // contact has no active recommendation and was not recently dismissed.
      const emailKey = String(contact.email || '').toLowerCase();
      if (urgency.score >= 40 && !hasPending[emailKey] && !recentlyDismissed[emailKey]) {
        KontaktivoDb.addRecommendation({
          contact_email: contact.email,
          reason_code: urgency.code,
          reason_text: urgency.reason,
          priority: urgency.score,
        });
        recommendations++;
      }

      scored++;
    }

    Logger.log(`Scored ${scored} contacts, generated ${recommendations} recommendations`);
    return { scored, recommendations };
  }

  // ─── Helpers ────────────────────────────────────────────

  function daysSince(dateStr: string): number {
    if (!dateStr) return 9999;
    const then = new Date(dateStr).getTime();
    const now = Date.now();
    return (now - then) / 86400000;
  }

  return {
    calculateRelationshipScore,
    calculateUrgencyScore,
    assignTier,
    scoreAllContacts,
    scoreRecency,
    scoreFrequency,
    scoreReciprocity,
    scoreDuration,
  };
})();

function test_scoreAll() {
  const result = KontaktivoScoring.scoreAllContacts();
  Logger.log(`Scoring: ${JSON.stringify(result)}`);
}

function debugDumpContacts() {
  const contacts = KontaktivoDb.getAllContacts();
  Logger.log(`Total contacts: ${contacts.length}`);
  for (const c of contacts) {
    Logger.log(`  ${c.email} | cat=${c.category} | sent=${c.total_sent} | recv=${c.total_received} | tier=${c.tier}`);
  }
  Logger.log(`Sheet URL: ${KontaktivoDb.getSpreadsheetUrl()}`);
}

function resetAndRescan() {
  Logger.log('=== RESET: Clearing all data for fresh scan ===');
  // Clear sync cursor so we scan from scratch
  KontaktivoDb.setSyncState('last_scan_cursor', '');
  KontaktivoDb.setSyncState('last_scan_at', '');
  KontaktivoDb.setSyncState('total_scanned', '0');
  // Clear contacts and conversations sheets
  const ss = SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('KONTAKTIVO_SHEET_ID') || '');
  for (const name of ['contacts', 'conversations', 'recommendations']) {
    const sheet = ss.getSheetByName(name);
    if (sheet && sheet.getLastRow() > 1) {
      sheet.deleteRows(2, sheet.getLastRow() - 1);
    }
  }
  Logger.log('Data cleared. Running full pipeline...');
  runFullPipeline();
}

function debugScanTest() {
  const myEmail = Session.getActiveUser().getEmail();
  Logger.log(`My email: "${myEmail}"`);

  const threads = GmailApp.search('in:sent', 0, 3);
  Logger.log(`Found ${threads.length} sent threads`);

  for (const thread of threads) {
    const msgs = thread.getMessages();
    Logger.log(`Thread: "${thread.getFirstMessageSubject()}" (${msgs.length} msgs)`);
    for (const msg of msgs) {
      const from = msg.getFrom();
      const to = msg.getTo();
      const fromEmails = KontaktivoScanner.extractEmailsFromHeader(from);
      const isSentByMe = fromEmails.some((e: string) => e === myEmail.toLowerCase());
      Logger.log(`  From: ${from} | To: ${to} | isSentByMe: ${isSentByMe}`);
    }
  }
}
