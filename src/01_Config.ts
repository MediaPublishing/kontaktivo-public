/**
 * Kontaktivo Configuration
 *
 * Global constants and settings for the Gmail Add-on.
 * All configuration lives here — no magic numbers elsewhere.
 */

const KontaktivoConfig = {
  // Sheets "Database"
  SPREADSHEET_NAME: 'Kontaktivo CRM',
  SHEETS: {
    CONTACTS: 'contacts',
    CONVERSATIONS: 'conversations',
    RECOMMENDATIONS: 'recommendations',
    SYNC_STATE: 'sync_state',
    SETTINGS: 'settings',
  },

  // Scanner
  SCAN_BATCH_SIZE: 100,        // Gmail threads per batch
  SCAN_MONTHS_DEFAULT: 6,      // How far back to scan initially
  SCAN_MAX_RUNTIME_MS: 240000, // 4 minutes (leave 2 min buffer from 6 min limit)

  // Scoring weights (Pass 1 — heuristic, no AI)
  SCORING: {
    RECENCY_WEIGHT: 0.30,
    FREQUENCY_WEIGHT: 0.25,
    RECIPROCITY_WEIGHT: 0.20,
    DEPTH_WEIGHT: 0.15,      // AI-powered, Sprint 2
    DURATION_WEIGHT: 0.10,
  },

  // Urgency thresholds
  URGENCY: {
    FOLLOW_UP_PROMISE: 90,
    FOLLOW_UP_UNANSWERED: 80,
    FOLLOW_UP_QUESTION: 60,
    DECAY_MAJOR: 80,         // >75% frequency drop
    DECAY_MODERATE: 60,      // >50% frequency drop
    DECAY_ZERO_CONTACT: 70,  // Zero contact for 2x avg gap
    MILESTONE_INNER_CIRCLE_DAYS: 30,
    MILESTONE_ACTIVE_DAYS: 90,
    MILESTONE_WARM_DAYS: 180,
    MEETING_THIS_WEEK: 50,
  },

  // Classifier
  DOMAIN_BLOCKLIST: [
    'noreply', 'no-reply', 'donotreply', 'mailer-daemon',
    'notifications@github.com', 'noreply@github.com',
    'noreply@google.com', 'calendar-notification@google.com',
    'noreply@medium.com', 'noreply@substack.com',
    'noreply@beehiiv.com', 'noreply@convertkit.com',
    'noreply@stripe.com', 'receipts@stripe.com',
    'no-reply@sns.amazonaws.com',
    'noreply@notify.bugsnag.com',
    'noreply@md.getsentry.com',
    'shipment-tracking@amazon.com',
    'auto-confirm@amazon.com',
    'noreply@steampowered.com',
  ],
  DOMAIN_BLOCKLIST_PATTERNS: [
    /^noreply@/i,
    /^no-reply@/i,
    /^donotreply@/i,
    /^mailer-daemon@/i,
    /^notifications@/i,
    /^info@.*\.shopify\.com$/i,
    /^.*@.*\.noreply\..*$/i,
  ],
  AUTOMATED_DOMAINS: [
    'github.com', 'gitlab.com', 'bitbucket.org',
    'stripe.com', 'paypal.com',
    'amazonaws.com', 'googleusercontent.com',
    'calendly.com', 'zoom.us',
    'notion.so', 'slack.com',
    'linear.app', 'asana.com', 'monday.com',
    'vercel.com', 'netlify.com', 'cloudflare.com',
    'sentry.io', 'bugsnag.com', 'datadog.com',
  ],

  // Meeting note email patterns (Granola, TLDV, Otter, Fireflies etc.)
  MEETING_NOTE_SENDERS: [
    'notifications@granola.so',
    'noreply@tldv.io',
    'digest@otter.ai',
    'noreply@fireflies.ai',
    'noreply@read.ai',
    'noreply@fathom.video',
    'noreply@meetgeek.ai',
  ],

  // Relationship tiers
  TIERS: {
    INNER_CIRCLE: { name: 'inner_circle', minScore: 80 },
    ACTIVE:       { name: 'active',       minScore: 60 },
    WARM:         { name: 'warm',         minScore: 40 },
    ACQUAINTANCE: { name: 'acquaintance', minScore: 20 },
    COLD:         { name: 'cold',         minScore: 5 },
    DORMANT:      { name: 'dormant',      minScore: 0 },
  },

  // Recommendation limits
  MAX_RECOMMENDATIONS: 10,
  RECOMMENDATION_EXPIRY_DAYS: 7,

  // Cards UI
  CARDS: {
    MAX_TIMELINE_ITEMS: 5,
    MAX_TOPICS: 5,
  },

  // Gemini AI (Sprint 2)
  GEMINI: {
    MODEL: 'gemini-2.0-flash',
    API_BASE: 'https://generativelanguage.googleapis.com/v1beta',
    CACHE_TTL_DAYS: 7,
    MAX_THREAD_CHARS: 4000,
    MAX_THREADS_PER_CONTACT: 3,
  },
};
