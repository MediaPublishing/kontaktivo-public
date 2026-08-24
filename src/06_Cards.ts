/**
 * Kontaktivo Gmail Add-on Cards — v3 (clean)
 *
 * Design:
 *   - Click contact name → opens last thread (reply action)
 *   - X icon right side → dismiss that recommendation
 *   - Bottom: stats + dismiss all
 *   - Compact: one widget per contact
 */

// ─── Homepage Trigger ──────────────────────────────────────

function onHomepage(e: GoogleAppsScript.Addons.EventObject): GoogleAppsScript.Card_Service.Card {
  const recommendations = KontaktivoDb.getActiveRecommendations(7);

  if (recommendations.length === 0) {
    return buildEmptyStateCard();
  }

  const builder = CardService.newCardBuilder()
    .setHeader(
      CardService.newCardHeader()
        .setTitle(T('homepage.title'))
        .setSubtitle(T('homepage.subtitle_count', { n: recommendations.length }))
    );

  const recSection = CardService.newCardSection();

  for (const rec of recommendations) {
    const contact = KontaktivoDb.getContact(rec.contact_email);
    const name = contact?.name || rec.contact_email;
    const tier = contact?.tier || '';
    const tierEmoji = getTierEmoji(tier);

    // Last conversation for context
    const convos = KontaktivoDb.getConversationsForContact(rec.contact_email, 1);
    const lastSubject = convos.length > 0 ? (convos[0].subject || '') : '';
    const lastThreadId = convos.length > 0 ? convos[0].thread_id : '';

    // Context: AI-enriched or heuristic fallback
    const daysAgo = contact?.last_interaction ? Math.round(daysSinceDate(contact.last_interaction)) : 0;
    let why = '';

    // Try AI context first (cached — no API call here)
    const aiContext = contact?.context_summary;
    const actionCtx = contact?.action_summary || '';

    if (aiContext) {
      // AI-enriched: show summary + open action.
      // Both are Gemini output derived from external email content -- escape
      // before rendering (bottomLabel is an HTML text context, same class
      // as fix bbf5528).
      why = escapeHtml(aiContext);
      if (actionCtx) {
        why += `\n\u2192 ${escapeHtml(actionCtx)}`;
      }
    } else {
      // Heuristic fallback
      if (rec.reason_code === 'awaiting_reply') {
        why = `\u23F3 ${T('reason.awaiting_reply', { n: daysAgo })}`;
      } else if (rec.reason_code === 'decay') {
        why = `\u26A0 ${T('reason.decay', { n: daysAgo })}`;
      } else if (rec.reason_code === 'milestone' || rec.reason_code === 'reconnect') {
        why = `\uD83D\uDD04 ${T('reason.reconnect', { n: daysAgo })}`;
      }
      if (lastSubject) {
        const trunc = lastSubject.length > 30 ? lastSubject.substring(0, 30) + '...' : lastSubject;
        why += `\n${escapeHtml(trunc)}`;
      }
    }

    // Contact row: click name → reply, X button → dismiss
    recSection.addWidget(
      CardService.newDecoratedText()
        .setText(`${tierEmoji} <b>${escapeHtml(name)}</b>`)
        .setBottomLabel(why)
        .setWrapText(true)
        .setOnClickAction(
          CardService.newAction()
            .setFunctionName('onReplyToThread')
            .setParameters({
              email: rec.contact_email,
              thread_id: lastThreadId || '',
            })
        )
        .setButton(
          CardService.newImageButton()
            .setIconUrl('https://fonts.gstatic.com/s/i/short-term/release/googlesymbols/close/default/20px.svg')
            .setAltText(T('action.dismiss'))
            .setOnClickAction(
              CardService.newAction()
                .setFunctionName('onDismissRecommendation')
                .setParameters({ id: rec.id, name: name })
            )
        )
    );
  }

  builder.addSection(recSection);

  // ── Tomorrow's Meetings section ──
  const meetingSection = buildMeetingPrepSection();
  if (meetingSection) {
    builder.addSection(meetingSection);
  }

  // ── Footer: stats + dismiss all ──
  const contacts = KontaktivoDb.getAllContacts();
  const persons = contacts.filter(c => c.category === 'person');
  const lastScan = KontaktivoDb.getSyncState('last_scan_at') || 'never';

  const footerSection = CardService.newCardSection();

  footerSection.addWidget(
    CardService.newDecoratedText()
      .setText(`<font color="#888">${T('footer.stats', { n: persons.length, date: lastScan !== 'never' ? formatDateShort(lastScan) : T('footer.never_scanned') })}</font>`)
  );

  footerSection.addWidget(
    CardService.newButtonSet()
      .addButton(
        CardService.newTextButton()
          .setText(T('footer.dismiss_all'))
          .setOnClickAction(
            CardService.newAction().setFunctionName('onDismissAll')
          )
      )
      .addButton(
        CardService.newTextButton()
          .setText(T('footer.refresh'))
          .setOnClickAction(
            CardService.newAction().setFunctionName('onManualScan')
          )
      )
      .addButton(
        CardService.newTextButton()
          .setText(T('footer.sheet'))
          .setOnClickAction(
            CardService.newAction().setFunctionName('onOpenSheet')
          )
      )
      .addButton(
        CardService.newTextButton()
          .setText(T('settings.open'))
          .setOnClickAction(
            CardService.newAction().setFunctionName('onOpenSettings')
          )
      )
  );

  builder.addSection(footerSection);

  return builder.build();
}

// ─── Contextual Trigger (Gmail message opened) ─────────────

function onGmailMessage(e: GoogleAppsScript.Addons.EventObject): GoogleAppsScript.Card_Service.Card {
  // @ts-ignore
  const messageId = e.gmail?.messageId;
  if (!messageId) return buildEmptyStateCard();

  const message = GmailApp.getMessageById(messageId);
  if (!message) return buildEmptyStateCard();

  const fromHeader = message.getFrom();
  const emails = KontaktivoScanner.extractEmailsFromHeader(fromHeader);
  const contactEmail = emails.find(e => !KontaktivoScanner.isMyEmail(e)) || emails[0];

  if (!contactEmail) return buildEmptyStateCard();

  const contact = KontaktivoDb.getContact(contactEmail);

  if (!contact || !contact.category) {
    return buildNewContactCard(contactEmail, fromHeader);
  }
  if (contact.category !== 'person') {
    return buildNonPersonCard(contact);
  }
  return buildContactDetailCard(contact);
}

// ─── Contact Detail Card ───────────────────────────────────

function buildContactDetailCard(contact: Record<string, any>): GoogleAppsScript.Card_Service.Card {
  const tierEmoji = getTierEmoji(contact.tier);
  const score = Math.round(contact.relationship_score || 0);
  const sent = parseInt(contact.total_sent || '0') || 0;
  const received = parseInt(contact.total_received || '0') || 0;
  const firstDate = contact.first_interaction ? formatDateShort(contact.first_interaction) : '?';

  const builder = CardService.newCardBuilder()
    .setHeader(
      CardService.newCardHeader()
        .setTitle(contact.name || contact.email)
        .setSubtitle(`${tierEmoji} ${contact.tier || T('contact.unscored')} \u00B7 ${score}/100`)
    );

  const section = CardService.newCardSection();

  section.addWidget(
    CardService.newDecoratedText()
      .setText(`\u2709 ${sent}\u2191 ${received}\u2193 \u00B7 ${T('contact.history_since', { date: firstDate })}`)
  );

  // AI context summary (lazy: generate if stale, show cached if available)
  // NOTE: Gemini output is derived from external email content -- always escape
  // before rendering in setText() (HTML context). Same class as fix 14ff311.
  const aiCtx = KontaktivoGemini.getContactContext(contact.email);
  if (aiCtx && aiCtx.summary) {
    section.addWidget(
      CardService.newDecoratedText()
        .setText(`\uD83D\uDCCB ${escapeHtml(aiCtx.summary)}`)
        .setWrapText(true)
    );
    if (aiCtx.topics) {
      section.addWidget(
        CardService.newDecoratedText()
          .setText(`\uD83C\uDFF7 ${escapeHtml(aiCtx.topics)}`)
      );
    }
    if (aiCtx.openActions) {
      section.addWidget(
        CardService.newDecoratedText()
          .setText(`\u2192 ${escapeHtml(aiCtx.openActions)}`)
          .setWrapText(true)
      );
    }
  }

  // Urgency
  const urgency = KontaktivoScoring.calculateUrgencyScore(contact);
  if (urgency.score > 0 && !(aiCtx && aiCtx.summary)) {
    // Only show heuristic urgency if no AI context
    section.addWidget(
      CardService.newDecoratedText()
        .setText(`\u26A0 ${urgency.reason}`)
        .setWrapText(true)
    );
  }

  builder.addSection(section);

  // Score breakdown: how the relationship score is composed (collapsed by default)
  const dims: Array<{ key: string; value: number }> = [
    { key: 'score.recency', value: KontaktivoScoring.scoreRecency(contact.last_interaction) },
    { key: 'score.frequency', value: KontaktivoScoring.scoreFrequency(sent + received, contact.first_interaction) },
    { key: 'score.reciprocity', value: KontaktivoScoring.scoreReciprocity(sent, received) },
    { key: 'score.duration', value: KontaktivoScoring.scoreDuration(contact.first_interaction) },
  ];
  const breakdownSection = CardService.newCardSection()
    .setHeader(T('score.breakdown'))
    .setCollapsible(true)
    .setNumUncollapsibleWidgets(0);
  breakdownSection.addWidget(
    CardService.newTextParagraph().setText(
      dims
        .map(d => `${scoreBar(d.value)} ${T(d.key)} <font color="#888">${Math.round(d.value)}</font>`)
        .join('<br>')
    )
  );
  builder.addSection(breakdownSection);

  // Recent conversations — click to open thread
  const conversations = KontaktivoDb.getConversationsForContact(contact.email, KontaktivoConfig.CARDS.MAX_TIMELINE_ITEMS);
  if (conversations.length > 0) {
    const convSection = CardService.newCardSection()
      .setHeader(T('contact.recent'));

    for (const conv of conversations) {
      const date = conv.last_message_at ? formatDateShort(conv.last_message_at) : '';
      const subject = conv.subject || T('contact.no_subject');
      const trunc = subject.length > 38 ? subject.substring(0, 38) + '...' : subject;

      convSection.addWidget(
        CardService.newDecoratedText()
          .setText(escapeHtml(trunc))
          .setBottomLabel(`${date} \u00B7 ${T('contact.messages', { n: conv.message_count || 0 })}`)
          .setOnClickAction(
            CardService.newAction()
              .setFunctionName('onReplyToThread')
              .setParameters({ email: contact.email, thread_id: conv.thread_id || '' })
          )
      );
    }
    builder.addSection(convSection);
  }

  // Enrichment profiles (M6)
  if (KontaktivoEnrichment.isEnabled()) {
    const profiles = KontaktivoEnrichment.getCachedProfiles(contact.email);
    if (profiles.length > 0) {
      const enrichSection = CardService.newCardSection().setHeader(T('contact.profiles'));
      for (const p of profiles.slice(0, 5)) {
        enrichSection.addWidget(
          CardService.newDecoratedText()
            .setText(`<a href="${escapeHtmlAttr(p.url)}">${escapeHtml(p.site)}</a>`)
            .setBottomLabel(`@${escapeHtml(p.username)} · ${T('enrich.confidence', { n: p.confidence })}`)
            .setWrapText(false)
        );
      }
      builder.addSection(enrichSection);
    }

    // Enrich button (always show if enabled)
    builder.addSection(
      CardService.newCardSection().addWidget(
        CardService.newTextButton()
          .setText(T('enrich.button'))
          .setOnClickAction(
            CardService.newAction()
              .setFunctionName('onEnrichContact')
              .setParameters({ email: contact.email })
          )
      )
    );
  }

  // Actions
  builder.addSection(
    CardService.newCardSection()
      .addWidget(
        CardService.newButtonSet()
          .addButton(
            CardService.newTextButton()
              .setText(T('contact.reply'))
              .setOnClickAction(
                CardService.newAction()
                  .setFunctionName('onReplyToThread')
                  .setParameters({
                    email: contact.email,
                    thread_id: conversations.length > 0 ? (conversations[0].thread_id || '') : '',
                  })
              )
          )
          .addButton(
            CardService.newTextButton()
              .setText(T('contact.mute').replace(/^\W+\s*/,''))
              .setOnClickAction(
                CardService.newAction()
                  .setFunctionName('onMuteContact')
                  .setParameters({ email: contact.email })
              )
          )
      )
  );

  return builder.build();
}

// ─── Helper Cards ──────────────────────────────────────────

function buildEmptyStateCard(): GoogleAppsScript.Card_Service.Card {
  return CardService.newCardBuilder()
    .setHeader(CardService.newCardHeader().setTitle('Kontaktivo').setSubtitle('Personal CRM'))
    .addSection(
      CardService.newCardSection()
        .addWidget(CardService.newTextParagraph().setText(`<b>${T('homepage.empty')}</b>`))
        .addWidget(CardService.newTextParagraph().setText(`<font color="#666">${T('homepage.empty_hint')}</font>`))
        .addWidget(
          CardService.newButtonSet()
            .addButton(
              CardService.newTextButton()
                .setText(T('homepage.first_scan'))
                .setOnClickAction(CardService.newAction().setFunctionName('onManualScan'))
            )
            .addButton(
              CardService.newTextButton()
                .setText(T('settings.open'))
                .setOnClickAction(CardService.newAction().setFunctionName('onOpenSettings'))
            )
        )
    )
    .build();
}

function buildSettingsCard(): GoogleAppsScript.Card_Service.Card {
  const localeOverride = KontaktivoI18n.getLocaleOverride();
  const hasUserGeminiKey = KontaktivoGemini.hasUserApiKey();
  const enrichEnabled = KontaktivoEnrichment.isEnabled();
  const autoNightly = KontaktivoEnrichment.isAutoNightly();
  const threshold = KontaktivoEnrichment.getThreshold();

  const settingsSection = CardService.newCardSection()
    .addWidget(
      CardService.newSelectionInput()
        .setType(CardService.SelectionInputType.RADIO_BUTTON)
        .setTitle(T('settings.language'))
        .setFieldName('locale')
        .addItem(T('settings.auto_detect'), 'auto', localeOverride === 'auto')
        .addItem(T('settings.language_de'), 'de', localeOverride === 'de')
        .addItem(T('settings.language_en'), 'en', localeOverride === 'en')
    )
    .addWidget(
      CardService.newTextInput()
        .setFieldName('gemini_api_key')
        .setTitle(T('settings.gemini_key'))
        .setHint(T('settings.gemini_key_hint'))
    )
    .addWidget(
      CardService.newTextParagraph().setText(
        T(hasUserGeminiKey ? 'settings.gemini_active' : 'settings.gemini_shared')
      )
    )
    .addWidget(
      CardService.newSelectionInput()
        .setType(CardService.SelectionInputType.CHECK_BOX)
        .setTitle(T('settings.enrich'))
        .setFieldName('enrich_enabled')
        .addItem(T('settings.enrich'), 'true', enrichEnabled)
    )
    .addWidget(
      CardService.newTextInput()
        .setFieldName('enrich_threshold')
        .setTitle(T('settings.enrich_threshold'))
        .setValue(String(threshold))
    )
    .addWidget(
      CardService.newSelectionInput()
        .setType(CardService.SelectionInputType.CHECK_BOX)
        .setTitle(T('settings.auto_nightly'))
        .setFieldName('enrich_auto_nightly')
        .addItem(T('settings.auto_nightly'), 'true', autoNightly)
    )
    .addWidget(
      CardService.newTextButton()
        .setText(T('settings.save'))
        .setOnClickAction(CardService.newAction().setFunctionName('onSaveSettings'))
    );

  return CardService.newCardBuilder()
    .setHeader(CardService.newCardHeader().setTitle(T('settings.title')))
    .addSection(settingsSection)
    .build();
}

function buildNewContactCard(email: string, fromHeader: string): GoogleAppsScript.Card_Service.Card {
  return CardService.newCardBuilder()
    .setHeader(
      CardService.newCardHeader()
        .setTitle(KontaktivoScanner.extractNameFromHeader(fromHeader, email))
        .setSubtitle(T('contact.new_contact'))
    )
    .addSection(
      CardService.newCardSection()
        .addWidget(CardService.newDecoratedText().setText(email).setBottomLabel(T('contact.added_on_scan')))
    )
    .build();
}

function buildNonPersonCard(contact: Record<string, any>): GoogleAppsScript.Card_Service.Card {
  const knownCategories = ['newsletter', 'automated', 'transactional', 'meeting_notes'];
  const label = knownCategories.indexOf(contact.category) !== -1
    ? T('cat.' + contact.category)
    : String(contact.category);
  return CardService.newCardBuilder()
    .setHeader(
      CardService.newCardHeader()
        .setTitle(contact.name || contact.email)
        .setSubtitle(T('contact.filtered', { label: label }))
    )
    .addSection(
      CardService.newCardSection()
        .addWidget(
          CardService.newTextButton().setText(T('contact.mark_as_person'))
            .setOnClickAction(CardService.newAction().setFunctionName('onReclassifyAsPerson').setParameters({ email: contact.email }))
        )
    )
    .build();
}

// ─── Action Handlers ───────────────────────────────────────

function onContactClick(e: GoogleAppsScript.Addons.EventObject): GoogleAppsScript.Card_Service.ActionResponse {
  // @ts-ignore
  const email = e.commonEventObject?.parameters?.email;
  if (!email) return CardService.newActionResponseBuilder().build();
  const contact = KontaktivoDb.getContact(email);
  if (!contact) return CardService.newActionResponseBuilder().build();
  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().pushCard(buildContactDetailCard(contact)))
    .build();
}

function onReplyToThread(e: GoogleAppsScript.Addons.EventObject): GoogleAppsScript.Card_Service.ActionResponse {
  // @ts-ignore
  const email = e.commonEventObject?.parameters?.email || '';
  // @ts-ignore
  const threadId = e.commonEventObject?.parameters?.thread_id || '';

  // Always use compose view — works as overlay without reloading Gmail
  // If we have a threadId, we could link to the thread, but that reloads the page.
  // Compose overlay is a better UX.
  const url = `https://mail.google.com/mail/?view=cm&to=${encodeURIComponent(email)}`;

  return CardService.newActionResponseBuilder()
    .setOpenLink(
      CardService.newOpenLink()
        .setUrl(url)
        .setOpenAs(CardService.OpenAs.OVERLAY)
        .setOnClose(CardService.OnClose.NOTHING)
    )
    .build();
}

function onDismissRecommendation(e: GoogleAppsScript.Addons.EventObject): GoogleAppsScript.Card_Service.ActionResponse {
  // @ts-ignore
  const id = e.commonEventObject?.parameters?.id;
  // @ts-ignore
  const contactName = e.commonEventObject?.parameters?.name || '';
  if (id) KontaktivoDb.dismissRecommendation(id);
  // Fast: just notify, don't rebuild card. Entry disappears on next Refresh/reopen.
  return CardService.newActionResponseBuilder()
    .setNotification(CardService.newNotification().setText(T('notif.dismissed', { name: contactName })))
    .build();
}

function onDismissAll(e: GoogleAppsScript.Addons.EventObject): GoogleAppsScript.Card_Service.ActionResponse {
  const recs = KontaktivoDb.getActiveRecommendations(20);
  for (const rec of recs) KontaktivoDb.dismissRecommendation(rec.id);
  return CardService.newActionResponseBuilder()
    .setNotification(CardService.newNotification().setText(T('notif.dismissed_count', { n: recs.length })))
    .setNavigation(CardService.newNavigation().updateCard(onHomepage(e)))
    .build();
}

function onManualScan(e: GoogleAppsScript.Addons.EventObject): GoogleAppsScript.Card_Service.ActionResponse {
  const scan = KontaktivoScanner.scanSentMail();
  KontaktivoClassifier.classifyAllContacts();
  const score = KontaktivoScoring.scoreAllContacts();
  return CardService.newActionResponseBuilder()
    .setNotification(CardService.newNotification().setText(T('notif.scan_complete', { threads: scan.scanned, recs: score.recommendations })))
    .setNavigation(CardService.newNavigation().updateCard(onHomepage(e)))
    .build();
}

function onOpenSheet(e: GoogleAppsScript.Addons.EventObject): GoogleAppsScript.Card_Service.ActionResponse {
  return CardService.newActionResponseBuilder()
    .setOpenLink(CardService.newOpenLink().setUrl(KontaktivoDb.getSpreadsheetUrl()).setOpenAs(CardService.OpenAs.FULL_SIZE))
    .build();
}

function onOpenSettings(e: GoogleAppsScript.Addons.EventObject): GoogleAppsScript.Card_Service.ActionResponse {
  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().pushCard(buildSettingsCard()))
    .build();
}

function onSaveSettings(e: GoogleAppsScript.Addons.EventObject): GoogleAppsScript.Card_Service.ActionResponse {
  const locale = getFormInputFirstValue(e, 'locale') || 'auto';
  if (locale === 'de' || locale === 'en') {
    KontaktivoI18n.setLocale(locale);
  } else {
    KontaktivoI18n.clearLocaleOverride();
  }

  const userGeminiKey = getFormInputFirstValue(e, 'gemini_api_key').trim();
  if (userGeminiKey) {
    KontaktivoGemini.setUserApiKey(userGeminiKey);
  }

  KontaktivoEnrichment.setEnabled(getFormInputValues(e, 'enrich_enabled').indexOf('true') !== -1);
  KontaktivoEnrichment.setAutoNightly(getFormInputValues(e, 'enrich_auto_nightly').indexOf('true') !== -1);
  KontaktivoEnrichment.setThreshold(clampSettingNumber(getFormInputFirstValue(e, 'enrich_threshold'), 0, 100, 60));

  return CardService.newActionResponseBuilder()
    .setNotification(CardService.newNotification().setText(T('settings.saved')))
    .setNavigation(CardService.newNavigation().updateCard(buildSettingsCard()))
    .build();
}

function onMuteContact(e: GoogleAppsScript.Addons.EventObject): GoogleAppsScript.Card_Service.ActionResponse {
  // @ts-ignore
  const email = e.commonEventObject?.parameters?.email;
  if (email) KontaktivoDb.upsertContact({ email, is_muted: true });
  return CardService.newActionResponseBuilder()
    .setNotification(CardService.newNotification().setText(T('notif.contact_muted')))
    .build();
}

function onReclassifyAsPerson(e: GoogleAppsScript.Addons.EventObject): GoogleAppsScript.Card_Service.ActionResponse {
  // @ts-ignore
  const email = e.commonEventObject?.parameters?.email;
  if (email) KontaktivoDb.upsertContact({ email, category: 'person' });
  return CardService.newActionResponseBuilder()
    .setNotification(CardService.newNotification().setText(T('notif.reclassified')))
    .setNavigation(CardService.newNavigation().popToRoot())
    .build();
}

function onEnrichContact(e: GoogleAppsScript.Addons.EventObject): GoogleAppsScript.Card_Service.ActionResponse {
  // @ts-ignore
  const email = e.commonEventObject?.parameters?.email;
  if (!email) return CardService.newActionResponseBuilder().build();

  if (!KontaktivoEnrichment.isEnabled()) {
    return CardService.newActionResponseBuilder()
      .setNotification(CardService.newNotification().setText(T('enrich.consent_required')))
      .build();
  }

  const result = KontaktivoEnrichment.enrichContact(email);
  const count = result?.profiles?.length || 0;
  const msg = count > 0 ? T('enrich.found', { n: count }) : T('enrich.none');

  // Refresh the contact card
  const contact = KontaktivoDb.getContact(email);
  return CardService.newActionResponseBuilder()
    .setNotification(CardService.newNotification().setText(msg))
    .setNavigation(
      contact
        ? CardService.newNavigation().updateCard(buildContactDetailCard(contact))
        : CardService.newNavigation().popToRoot()
    )
    .build();
}

// ─── Meeting Prep Section ─────────────────────────────────

function buildMeetingPrepSection(): GoogleAppsScript.Card_Service.CardSection | null {
  // Check for tomorrow's date
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const dateKey = Utilities.formatDate(tomorrow, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  const prepRaw = KontaktivoDb.getSyncState('meeting_prep_' + dateKey);
  if (!prepRaw) return null;

  let prepData: Array<{
    event_title: string;
    time: string;
    attendees: Array<{ name: string; email: string; context: string; score: number }>;
  }>;
  try {
    prepData = JSON.parse(prepRaw);
  } catch (e) {
    return null;
  }

  if (!prepData || prepData.length === 0) return null;

  const section = CardService.newCardSection()
    .setHeader(T('meeting.tomorrow'))
    .setCollapsible(true)
    .setNumUncollapsibleWidgets(0);

  // Show max 3 meetings
  const displayMeetings = prepData.slice(0, 3);

  for (const meeting of displayMeetings) {
    // Meeting header: time + title
    section.addWidget(
      CardService.newDecoratedText()
        .setText(`<b>${escapeHtml(meeting.time)} ${escapeHtml(meeting.event_title)}</b>`)
        .setWrapText(true)
    );

    // Attendees: tier emoji + name + one-line context
    for (const att of meeting.attendees) {
      const contact = KontaktivoDb.getContact(att.email);
      const tier = contact?.tier || '';
      const tierEmoji = getTierEmoji(tier);
      const contextShort = att.context.length > 60 ? att.context.substring(0, 60) + '...' : att.context;

      section.addWidget(
        CardService.newDecoratedText()
          .setText(`${tierEmoji} ${escapeHtml(att.name)}`)
          .setBottomLabel(escapeHtml(contextShort))
          .setWrapText(true)
      );
    }
  }

  if (prepData.length > 3) {
    section.addWidget(
      CardService.newTextParagraph()
        .setText(`<font color="#888">${T('meeting.more', { n: prepData.length - 3 })}</font>`)
    );
  }

  return section;
}

// ─── Utility ───────────────────────────────────────────────

function getTierEmoji(tier: string): string {
  return ({ 'inner_circle': '\u2B50', 'active': '\uD83D\uDD25', 'warm': '\u2600\uFE0F',
    'acquaintance': '\uD83D\uDC4B', 'cold': '\u2744\uFE0F', 'dormant': '\uD83D\uDCA4' } as Record<string, string>)[tier] || '\u25CB';
}

/** Render a 0-100 value as a 5-segment bar, e.g. 60 -> "▰▰▰▱▱" */
function scoreBar(value: number): string {
  const filled = Math.max(0, Math.min(5, Math.round(value / 20)));
  let bar = '';
  for (let i = 0; i < 5; i++) bar += i < filled ? '▰' : '▱';
  return bar;
}

function formatDate(dateStr: string): string {
  if (!dateStr) return '';
  return Utilities.formatDate(new Date(dateStr), Session.getScriptTimeZone(), 'dd MMM yyyy');
}

function formatDateShort(dateStr: string): string {
  if (!dateStr) return '';
  return Utilities.formatDate(new Date(dateStr), Session.getScriptTimeZone(), 'dd MMM');
}

function daysSinceDate(dateStr: string): number {
  if (!dateStr) return 9999;
  return (Date.now() - new Date(dateStr).getTime()) / 86400000;
}

function escapeHtml(str: string): string {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// Attribute-context escape: also neutralizes quotes so untrusted values (e.g.
// external enrichment URLs) cannot break out of an HTML attribute.
function escapeHtmlAttr(str: string): string {
  return escapeHtml(str).replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function getFormInputValues(e: GoogleAppsScript.Addons.EventObject, fieldName: string): string[] {
  // @ts-ignore Apps Script formInputs are present at runtime but not fully modeled in the type package.
  const input: any = e.commonEventObject?.formInputs?.[fieldName];
  const values = input?.stringInputs?.value || input?.stringInputs?.values || [];
  if (Array.isArray(values)) return values.map(String);
  return values ? [String(values)] : [];
}

function getFormInputFirstValue(e: GoogleAppsScript.Addons.EventObject, fieldName: string): string {
  const values = getFormInputValues(e, fieldName);
  return values.length > 0 ? values[0] : '';
}

function clampSettingNumber(raw: string, min: number, max: number, fallback: number): number {
  const n = parseInt(raw || '', 10);
  if (isNaN(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}
