/**
 * Kontaktivo Enrichment Client (M6)
 *
 * Calls the Maigret-based Cloud Run service to find public profiles
 * for a contact. Results are scored with confidence (0-100) so we only
 * surface high-confidence matches.
 *
 * Config:
 *   PropertiesService.scriptProperties:
 *     ENRICH_URL    — Cloud Run URL (https://kontaktivo-enrich-xxx.run.app)
 *     ENRICH_SECRET — shared secret header
 *
 *   PropertiesService.userProperties:
 *     ENRICH_ENABLED      — 'true' if user opted in
 *     ENRICH_THRESHOLD    — confidence cutoff (default 60)
 *     ENRICH_AUTO_NIGHTLY — 'true' to enrich missing contacts nightly
 */

const KontaktivoEnrichment = (() => {
  function getServiceUrl(): string {
    return PropertiesService.getScriptProperties().getProperty('ENRICH_URL') || '';
  }

  function getServiceSecret(): string {
    return PropertiesService.getScriptProperties().getProperty('ENRICH_SECRET') || '';
  }

  function isEnabled(): boolean {
    return (
      PropertiesService.getUserProperties().getProperty('ENRICH_ENABLED') === 'true' &&
      !!getServiceUrl()
    );
  }

  function getThreshold(): number {
    const v = PropertiesService.getUserProperties().getProperty('ENRICH_THRESHOLD');
    const n = parseInt(v || '60', 10);
    return isNaN(n) ? 60 : n;
  }

  function isAutoNightly(): boolean {
    return PropertiesService.getUserProperties().getProperty('ENRICH_AUTO_NIGHTLY') === 'true';
  }

  function setEnabled(v: boolean): void {
    PropertiesService.getUserProperties().setProperty('ENRICH_ENABLED', v ? 'true' : 'false');
  }

  function setThreshold(n: number): void {
    PropertiesService.getUserProperties().setProperty('ENRICH_THRESHOLD', String(n));
  }

  function setAutoNightly(v: boolean): void {
    PropertiesService.getUserProperties().setProperty('ENRICH_AUTO_NIGHTLY', v ? 'true' : 'false');
  }

  function setServiceUrl(url: string): void {
    PropertiesService.getScriptProperties().setProperty('ENRICH_URL', url);
  }

  function setServiceSecret(secret: string): void {
    PropertiesService.getScriptProperties().setProperty('ENRICH_SECRET', secret);
  }

  // ─── Core enrichment ────────────────────────────────────

  interface EnrichedProfile {
    site: string;
    url: string;
    username: string;
    confidence: number;
    confidence_reasons?: string[];
    title?: string;
    bio?: string;
    photo_url?: string;
  }

  interface EnrichResponse {
    username_candidates: string[];
    profiles: EnrichedProfile[];
    scanned_sites: number;
    elapsed_sec: number;
    error?: string;
  }

  function enrichContact(email: string): EnrichResponse | null {
    if (!isEnabled()) {
      Logger.log('Enrichment disabled or service URL not set');
      return null;
    }

    const contact = KontaktivoDb.getContact(email);
    if (!contact) return null;

    // Rate limit: max 1× per week
    const lastEnriched = contact.enrichment_updated_at;
    if (lastEnriched) {
      const ageDays = (Date.now() - new Date(lastEnriched).getTime()) / 86400000;
      if (ageDays < 7) {
        Logger.log(`Skipping enrichment for ${email}: last run ${ageDays.toFixed(1)}d ago`);
        const cached: EnrichedProfile[] = JSON.parse(contact.profile_links || '[]');
        return {
          username_candidates: [],
          profiles: cached,
          scanned_sites: 0,
          elapsed_sec: 0,
        };
      }
    }

    const payload = {
      email: email,
      name: contact.name || '',
      threshold: getThreshold(),
      max_sites: 50,
    };

    try {
      const response = UrlFetchApp.fetch(`${getServiceUrl()}/enrich`, {
        method: 'post' as GoogleAppsScript.URL_Fetch.HttpMethod,
        headers: {
          'Content-Type': 'application/json',
          'X-Kontaktivo-Secret': getServiceSecret(),
        },
        payload: JSON.stringify(payload),
        muteHttpExceptions: true,
      });

      const code = response.getResponseCode();
      if (code !== 200) {
        Logger.log(`Enrichment error ${code}: ${response.getContentText().substring(0, 200)}`);
        return { username_candidates: [], profiles: [], scanned_sites: 0, elapsed_sec: 0, error: `HTTP ${code}` };
      }

      const data: EnrichResponse = JSON.parse(response.getContentText());

      // Cache to contact
      const avgConfidence = data.profiles.length > 0
        ? Math.round(data.profiles.reduce((s, p) => s + p.confidence, 0) / data.profiles.length)
        : 0;

      KontaktivoDb.upsertContact({
        email: email,
        profile_links: JSON.stringify(data.profiles),
        enrichment_confidence: avgConfidence,
        enrichment_updated_at: new Date().toISOString(),
      });

      Logger.log(`Enriched ${email}: ${data.profiles.length} profiles, avg conf ${avgConfidence}`);
      return data;
    } catch (e) {
      Logger.log(`Enrichment fetch failed: ${e}`);
      return null;
    }
  }

  function getCachedProfiles(email: string): EnrichedProfile[] {
    const contact = KontaktivoDb.getContact(email);
    if (!contact || !contact.profile_links) return [];
    try {
      return JSON.parse(contact.profile_links);
    } catch (_) {
      return [];
    }
  }

  // ─── Nightly auto-enrichment ────────────────────────────

  function nightlyEnrichmentTrigger(): void {
    if (!isAutoNightly() || !isEnabled()) return;

    const persons = KontaktivoClassifier.getPersonContacts();
    const threshold = getThreshold();
    let processed = 0;
    const maxPerNight = 10; // Stay under timeouts and free tier limits

    for (const c of persons) {
      if (processed >= maxPerNight) break;

      // Only enrich if missing or stale (>30d)
      const lastEnriched = c.enrichment_updated_at;
      if (lastEnriched) {
        const ageDays = (Date.now() - new Date(lastEnriched).getTime()) / 86400000;
        if (ageDays < 30) continue;
      }

      const result = enrichContact(c.email);
      if (result) processed++;
      Utilities.sleep(2000); // Be nice to free tier
    }

    Logger.log(`Nightly enrichment: processed ${processed} contacts`);
  }

  return {
    isEnabled,
    setEnabled,
    getThreshold,
    setThreshold,
    isAutoNightly,
    setAutoNightly,
    setServiceUrl,
    setServiceSecret,
    enrichContact,
    getCachedProfiles,
    nightlyEnrichmentTrigger,
  };
})();

// Global trigger entry (called from Time-Driven Trigger)
function nightlyEnrichmentTrigger() {
  KontaktivoEnrichment.nightlyEnrichmentTrigger();
}

// Debug helpers
function debugEnrichFirstPerson() {
  const persons = KontaktivoClassifier.getPersonContacts();
  if (persons.length === 0) {
    Logger.log('No person contacts found');
    return;
  }
  const result = KontaktivoEnrichment.enrichContact(persons[0].email);
  Logger.log(`Enrichment result for ${persons[0].email}: ${JSON.stringify(result)}`);
}
