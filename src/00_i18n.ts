/**
 * Kontaktivo i18n — String catalog DE/EN
 *
 * Usage:
 *   import via global namespace (Apps Script has no imports)
 *   const text = T('homepage.title');           // auto-detect
 *   const text = T('homepage.title', 'de');     // explicit
 *
 * Adding a key: add to BOTH locales, keep keys flat with dot notation.
 */

const KontaktivoI18n = (() => {
  const STRINGS: Record<string, { en: string; de: string }> = {
    // Homepage / Sidebar
    'homepage.title': { en: 'Kontaktivo', de: 'Kontaktivo' },
    'homepage.subtitle_count': {
      en: '{n} contacts need attention',
      de: '{n} Kontakte brauchen Aufmerksamkeit',
    },
    'homepage.empty': {
      en: 'No recommendations yet.',
      de: 'Noch keine Empfehlungen.',
    },
    'homepage.empty_hint': {
      en: 'Kontaktivo scans your sent mail every 2 hours and surfaces contacts that need attention. Start a scan to build your contact graph now.',
      de: 'Kontaktivo scannt deine gesendeten Mails alle 2 Stunden und zeigt Kontakte, die Aufmerksamkeit brauchen. Starte jetzt einen Scan, um dein Kontakt-Netzwerk aufzubauen.',
    },
    'homepage.first_scan': { en: 'Start First Scan', de: 'Ersten Scan starten' },

    // Reasons
    'reason.awaiting_reply': {
      en: 'Waiting {n}d for your reply',
      de: 'Wartet {n}T auf deine Antwort',
    },
    'reason.decay': {
      en: '{n}d since last contact',
      de: '{n}T seit letztem Kontakt',
    },
    'reason.reconnect': {
      en: '{n}d — time to reconnect',
      de: '{n}T — Zeit für ein Update',
    },

    // Stats Footer
    'footer.stats': {
      en: '{n} contacts · Scan: {date}',
      de: '{n} Kontakte · Scan: {date}',
    },
    'footer.dismiss_all': { en: 'Dismiss all', de: 'Alle verwerfen' },
    'footer.refresh': { en: 'Refresh', de: 'Aktualisieren' },
    'footer.sheet': { en: 'Sheet', de: 'Tabelle' },
    'footer.never_scanned': { en: 'never', de: 'nie' },

    // Contact Detail
    'contact.unscored': { en: 'unscored', de: 'unbewertet' },
    'contact.history_since': { en: 'Since {date}', de: 'Seit {date}' },
    'contact.recent': { en: 'Recent', de: 'Verlauf' },
    'contact.messages': { en: '{n} msgs', de: '{n} Nachrichten' },
    'contact.reply': { en: '✉ Reply', de: '✉ Antworten' },
    'contact.mute': { en: '🔇 Mute', de: '🔇 Stummschalten' },
    'contact.new_contact': { en: 'New contact', de: 'Neuer Kontakt' },
    'contact.added_on_scan': {
      en: 'Will be added during the next scan',
      de: 'Wird beim nächsten Scan hinzugefügt',
    },
    'contact.mark_as_person': { en: 'Mark as Person', de: 'Als Person markieren' },
    'contact.filtered': { en: '{label} — filtered', de: '{label} — gefiltert' },
    'contact.no_subject': { en: '(no subject)', de: '(kein Betreff)' },
    'contact.profiles': { en: '🔗 Profiles', de: '🔗 Profile' },
    'action.dismiss': { en: 'Dismiss', de: 'Verwerfen' },

    // Score breakdown
    'score.breakdown': { en: 'Score breakdown', de: 'Score-Details' },
    'score.recency': { en: 'Recency', de: 'Aktualität' },
    'score.frequency': { en: 'Frequency', de: 'Frequenz' },
    'score.reciprocity': { en: 'Reciprocity', de: 'Ausgewogenheit' },
    'score.duration': { en: 'Duration', de: 'Dauer' },

    // AI Context
    'ai.context_label': { en: 'AI CONTEXT', de: 'AI KONTEXT' },
    'ai.open_action': { en: 'OPEN ACTION', de: 'OFFEN' },
    'ai.topics_label': { en: 'Topics', de: 'Themen' },

    // Categories
    'cat.newsletter': { en: '📨 Newsletter', de: '📨 Newsletter' },
    'cat.automated': { en: '🤖 Automated', de: '🤖 Automatisiert' },
    'cat.transactional': { en: '💳 Transactional', de: '💳 Transaktional' },
    'cat.meeting_notes': { en: '📝 Meeting Notes', de: '📝 Meeting-Notizen' },

    // Notifications
    'notif.dismissed': { en: '{name} dismissed', de: '{name} verworfen' },
    'notif.dismissed_count': { en: 'Dismissed {n}', de: '{n} verworfen' },
    'notif.contact_muted': { en: 'Contact muted', de: 'Kontakt stummgeschaltet' },
    'notif.reclassified': {
      en: 'Reclassified as person',
      de: 'Als Person neu klassifiziert',
    },
    'notif.scan_complete': {
      en: '{threads} threads → {recs} recommendations',
      de: '{threads} Threads → {recs} Empfehlungen',
    },

    // Meetings (Sprint 3)
    'meeting.tomorrow': { en: "Tomorrow's Meetings", de: 'Morgige Meetings' },
    'meeting.count': {
      en: '{n} meetings · prep time {min} min',
      de: '{n} Meetings · Vorbereitung {min} Min',
    },
    'meeting.proactive': { en: 'PROACTIVE', de: 'PROAKTIV' },
    'meeting.more': { en: '+{n} more', de: '+{n} weitere' },

    // Weekly Digest (Sprint 3)
    'digest.subject': {
      en: 'Your Week of {date} — {n} contacts to revisit',
      de: 'Deine Woche {date} — {n} Kontakte zum Nachfassen',
    },
    'digest.greeting': { en: 'Hi {name},', de: 'Hallo {name},' },
    'digest.intro': {
      en: "Here's your weekly check. These contacts deserve attention:",
      de: 'Hier dein Wochen-Check. Diese Kontakte verdienen Aufmerksamkeit:',
    },
    'digest.top_priority': { en: 'TOP PRIORITY', de: 'TOP PRIORITÄT' },
    'digest.reconnect': { en: 'RECONNECT', de: 'WIEDERVERBINDEN' },
    'digest.title': { en: 'Kontaktivo Weekly', de: 'Kontaktivo Weekly' },
    'digest.tagline': {
      en: 'Your relationship network summary',
      de: 'Deine Netzwerk-Zusammenfassung',
    },
    'digest.attention': {
      en: 'Contacts Needing Attention',
      de: 'Kontakte, die Aufmerksamkeit brauchen',
    },
    'digest.all_caught_up': {
      en: 'All caught up — no urgent follow-ups this week.',
      de: 'Alles erledigt — keine dringenden Follow-ups diese Woche.',
    },
    'digest.score_changes': { en: 'Score Changes', de: 'Score-Veränderungen' },
    'digest.now': { en: 'now {n}/100', de: 'jetzt {n}/100' },
    'digest.stats': { en: 'Network Stats', de: 'Netzwerk-Statistik' },
    'digest.total_contacts': { en: 'Total contacts', de: 'Kontakte gesamt' },
    'digest.people_total': { en: '{n} people ({total} total)', de: '{n} Personen ({total} gesamt)' },
    'digest.new_this_week': { en: 'New this week', de: 'Neu diese Woche' },
    'digest.threads_scanned': { en: 'Threads scanned', de: 'Gescannte Threads' },
    'digest.footer': {
      en: 'Sent by Kontaktivo Personal CRM',
      de: 'Gesendet von Kontaktivo Personal CRM',
    },

    // Settings
    'settings.title': { en: 'Settings', de: 'Einstellungen' },
    'settings.language': { en: 'Language', de: 'Sprache' },
    'settings.auto_detect': { en: 'Auto-detect', de: 'Auto-erkennen' },
    'settings.enrich': { en: 'Enrich profiles (OSINT)', de: 'Profile anreichern (OSINT)' },
    'settings.enrich_threshold': {
      en: 'Confidence threshold',
      de: 'Konfidenz-Schwelle',
    },
    'settings.save': { en: 'Save', de: 'Speichern' },
    'settings.saved': { en: 'Settings saved', de: 'Einstellungen gespeichert' },
    'settings.open': { en: 'Settings', de: 'Einstellungen' },
    'settings.language_de': { en: 'German', de: 'Deutsch' },
    'settings.language_en': { en: 'English', de: 'Englisch' },
    'settings.gemini_key': {
      en: 'Your Gemini API key (optional)',
      de: 'Dein Gemini-API-Key (optional)',
    },
    'settings.gemini_key_hint': {
      en: 'Uses your key and quota instead of the developer-provided key. Saved only in your user settings.',
      de: 'Nutzt deinen Key und dein Kontingent statt des vom Entwickler bereitgestellten Keys. Wird nur in deinen Nutzereinstellungen gespeichert.',
    },
    'settings.gemini_active': {
      en: 'Gemini key: your own',
      de: 'Gemini-Key: eigener',
    },
    'settings.gemini_shared': {
      en: 'Gemini key: developer provided',
      de: 'Gemini-Key: Entwickler',
    },
    'settings.auto_nightly': {
      en: 'Run enrichment nightly',
      de: 'Anreicherung nachts automatisch ausführen',
    },

    // Enrichment (M6)
    'enrich.button': { en: 'Enrich Profile', de: 'Profil anreichern' },
    'enrich.searching': { en: 'Searching ~50 sites…', de: 'Suche auf ~50 Seiten…' },
    'enrich.found': { en: 'Found {n} profiles', de: '{n} Profile gefunden' },
    'enrich.none': { en: 'No public profiles found', de: 'Keine öffentlichen Profile gefunden' },
    'enrich.confidence': { en: 'Confidence {n}%', de: 'Konfidenz {n}%' },
    'enrich.possible': { en: 'Possible match', de: 'Möglicher Treffer' },
    'enrich.consent_required': {
      en: 'Enrichment requires your consent. Enable in Settings.',
      de: 'Anreicherung erfordert deine Zustimmung. Aktiviere in den Einstellungen.',
    },
  };

  type Locale = 'en' | 'de';
  let _userLocale: Locale | null = null;

  function detectLocale(): Locale {
    if (_userLocale) return _userLocale;

    // Check user override in settings
    try {
      const override = PropertiesService.getUserProperties().getProperty('KONTAKTIVO_LOCALE');
      if (override === 'en' || override === 'de') {
        _userLocale = override as Locale;
        return _userLocale;
      }
    } catch (_) {
      // ignore
    }

    // Auto-detect from user locale
    try {
      const locale = Session.getActiveUserLocale() || 'en';
      _userLocale = locale.toLowerCase().startsWith('de') ? 'de' : 'en';
    } catch (_) {
      _userLocale = 'en';
    }
    return _userLocale;
  }

  function setLocale(locale: Locale): void {
    PropertiesService.getUserProperties().setProperty('KONTAKTIVO_LOCALE', locale);
    _userLocale = locale;
  }

  function clearLocaleOverride(): void {
    PropertiesService.getUserProperties().deleteProperty('KONTAKTIVO_LOCALE');
    _userLocale = null;
  }

  function getLocaleOverride(): Locale | 'auto' {
    try {
      const override = PropertiesService.getUserProperties().getProperty('KONTAKTIVO_LOCALE');
      if (override === 'en' || override === 'de') return override as Locale;
    } catch (_) {
      // ignore
    }
    return 'auto';
  }

  function T(key: string, params?: Record<string, string | number>, locale?: Locale): string {
    const loc = locale || detectLocale();
    const entry = STRINGS[key];
    if (!entry) {
      Logger.log(`i18n: missing key "${key}"`);
      return key;
    }
    let str = entry[loc] || entry.en || key;
    if (params) {
      for (const k in params) {
        str = str.split(`{${k}}`).join(String(params[k]));
      }
    }
    return str;
  }

  return { T, detectLocale, setLocale, clearLocaleOverride, getLocaleOverride };
})();

// Global shortcut
function T(key: string, params?: Record<string, string | number>): string {
  return KontaktivoI18n.T(key, params);
}
