/**
 * Kontaktivo Database Layer
 *
 * Google Sheets as database. Each sheet = one table.
 * Uses TextFinder for indexed lookups (not getValues full-table scans).
 *
 * Schema:
 *   contacts:        email | name | domain | category | tier | relationship_score | urgency_score |
 *                    total_sent | total_received | first_interaction | last_interaction |
 *                    last_sent | last_received | avg_gap_days | topics | context_summary |
 *                    is_muted | created_at | updated_at
 *
 *   conversations:   thread_id | subject | participants | message_count |
 *                    started_at | last_message_at | topic | has_open_action |
 *                    action_summary | ai_summary | status
 *
 *   recommendations: id | contact_email | reason_code | reason_text | priority |
 *                    status | created_at | expires_at
 *
 *   sync_state:      key | value
 *
 *   settings:        key | value
 */

const KontaktivoDb = (() => {
  let _spreadsheet: GoogleAppsScript.Spreadsheet.Spreadsheet | null = null;
  let _sheetCache: Record<string, GoogleAppsScript.Spreadsheet.Sheet> = {};

  function getSpreadsheet(): GoogleAppsScript.Spreadsheet.Spreadsheet {
    if (_spreadsheet) return _spreadsheet;

    // Check if we have a stored spreadsheet ID
    const props = PropertiesService.getScriptProperties();
    const ssId = props.getProperty('KONTAKTIVO_SHEET_ID');

    if (ssId) {
      try {
        _spreadsheet = SpreadsheetApp.openById(ssId);
        return _spreadsheet;
      } catch (e) {
        Logger.log('Stored spreadsheet not found, creating new one');
      }
    }

    // Create new spreadsheet
    _spreadsheet = SpreadsheetApp.create(KontaktivoConfig.SPREADSHEET_NAME);
    props.setProperty('KONTAKTIVO_SHEET_ID', _spreadsheet.getId());
    initializeSheets(_spreadsheet);
    return _spreadsheet;
  }

  function getSheet(name: string): GoogleAppsScript.Spreadsheet.Sheet {
    if (_sheetCache[name]) return _sheetCache[name];
    const ss = getSpreadsheet();
    let sheet = ss.getSheetByName(name);
    if (!sheet) {
      sheet = ss.insertSheet(name);
      addHeaders(sheet, name);
    }
    _sheetCache[name] = sheet;
    return sheet;
  }

  function initializeSheets(ss: GoogleAppsScript.Spreadsheet.Spreadsheet): void {
    const defaultSheet = ss.getSheets()[0];

    // Create all sheets
    for (const sheetName of Object.values(KontaktivoConfig.SHEETS)) {
      if (sheetName === KontaktivoConfig.SHEETS.CONTACTS) {
        // Rename default sheet
        defaultSheet.setName(sheetName);
        addHeaders(defaultSheet, sheetName);
      } else {
        const sheet = ss.insertSheet(sheetName);
        addHeaders(sheet, sheetName);
      }
    }
  }

  function addHeaders(sheet: GoogleAppsScript.Spreadsheet.Sheet, name: string): void {
    const headers: Record<string, string[]> = {
      [KontaktivoConfig.SHEETS.CONTACTS]: [
        'email', 'name', 'domain', 'category', 'tier',
        'relationship_score', 'urgency_score',
        'total_sent', 'total_received',
        'first_interaction', 'last_interaction', 'last_sent', 'last_received',
        'avg_gap_days', 'topics', 'context_summary', 'ai_context_updated_at',
        'profile_links', 'enrichment_confidence', 'enrichment_updated_at',
        'is_muted', 'created_at', 'updated_at',
      ],
      [KontaktivoConfig.SHEETS.CONVERSATIONS]: [
        'thread_id', 'subject', 'participants', 'message_count',
        'started_at', 'last_message_at', 'topic', 'has_open_action',
        'action_summary', 'ai_summary', 'status',
      ],
      [KontaktivoConfig.SHEETS.RECOMMENDATIONS]: [
        'id', 'contact_email', 'reason_code', 'reason_text', 'priority',
        'status', 'created_at', 'expires_at',
      ],
      [KontaktivoConfig.SHEETS.SYNC_STATE]: ['key', 'value'],
      [KontaktivoConfig.SHEETS.SETTINGS]: ['key', 'value'],
    };

    const h = headers[name];
    if (h) {
      sheet.getRange(1, 1, 1, h.length).setValues([h]);
      sheet.getRange(1, 1, 1, h.length).setFontWeight('bold');
      sheet.setFrozenRows(1);
    }
  }

  // ─── Contact CRUD ───────────────────────────────────────

  /**
   * TextFinder scoped to a single key column. A sheet-wide TextFinder can
   * produce false positives when the key value also appears in another
   * column (e.g. an email address inside context_summary or topics).
   */
  function findRowByKeyColumn(sheet: GoogleAppsScript.Spreadsheet.Sheet, value: string, matchCase: boolean): number | null {
    const lastRow = sheet.getLastRow();
    if (lastRow < 2) return null;
    const finder = sheet.getRange(2, 1, lastRow - 1, 1)
      .createTextFinder(value)
      .matchEntireCell(true)
      .matchCase(matchCase);
    const found = finder.findNext();
    return found ? found.getRow() : null;
  }

  function findContactRow(email: string): number | null {
    const sheet = getSheet(KontaktivoConfig.SHEETS.CONTACTS);
    return findRowByKeyColumn(sheet, email.toLowerCase(), false);
  }

  function getContact(email: string): Record<string, any> | null {
    const row = findContactRow(email);
    if (!row) return null;
    const sheet = getSheet(KontaktivoConfig.SHEETS.CONTACTS);
    const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
    const values = sheet.getRange(row, 1, 1, sheet.getLastColumn()).getValues()[0];
    const contact: Record<string, any> = {};
    headers.forEach((h: string, i: number) => { contact[h] = values[i]; });
    return contact;
  }

  function upsertContact(data: Record<string, any>): void {
    const email = (data.email || '').toLowerCase().trim();
    if (!email) return;

    const sheet = getSheet(KontaktivoConfig.SHEETS.CONTACTS);
    const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0] as string[];
    const now = new Date().toISOString();
    const row = findContactRow(email);

    if (row) {
      // Update existing
      const existing = sheet.getRange(row, 1, 1, headers.length).getValues()[0];
      const updated = headers.map((h: string, i: number) => {
        if (h === 'updated_at') return now;
        if (h in data) return data[h];
        return existing[i];
      });
      sheet.getRange(row, 1, 1, headers.length).setValues([updated]);
    } else {
      // Insert new
      data.created_at = data.created_at || now;
      data.updated_at = now;
      data.email = email;
      data.is_muted = data.is_muted || false;
      const newRow = headers.map((h: string) => data[h] !== undefined ? data[h] : '');
      sheet.appendRow(newRow);
    }
  }

  function getAllContacts(): Record<string, any>[] {
    const sheet = getSheet(KontaktivoConfig.SHEETS.CONTACTS);
    const lastRow = sheet.getLastRow();
    if (lastRow <= 1) return [];
    const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0] as string[];
    const data = sheet.getRange(2, 1, lastRow - 1, headers.length).getValues();
    return data.map((row: any[]) => {
      const obj: Record<string, any> = {};
      headers.forEach((h, i) => { obj[h] = row[i]; });
      return obj;
    });
  }

  function getContactsByFilter(filter: (c: Record<string, any>) => boolean): Record<string, any>[] {
    return getAllContacts().filter(filter);
  }

  // ─── Sync State ─────────────────────────────────────────

  function getSyncState(key: string): string | null {
    const sheet = getSheet(KontaktivoConfig.SHEETS.SYNC_STATE);
    const row = findRowByKeyColumn(sheet, key, true);
    if (!row) return null;
    return sheet.getRange(row, 2).getValue() as string;
  }

  function setSyncState(key: string, value: string): void {
    const sheet = getSheet(KontaktivoConfig.SHEETS.SYNC_STATE);
    const row = findRowByKeyColumn(sheet, key, true);
    if (row) {
      sheet.getRange(row, 2).setValue(value);
    } else {
      sheet.appendRow([key, value]);
    }
  }

  // ─── Recommendations ────────────────────────────────────

  function addRecommendation(rec: Record<string, any>): void {
    const sheet = getSheet(KontaktivoConfig.SHEETS.RECOMMENDATIONS);
    const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0] as string[];
    rec.id = rec.id || Utilities.getUuid();
    rec.created_at = rec.created_at || new Date().toISOString();
    rec.status = rec.status || 'pending';
    rec.expires_at = rec.expires_at || new Date(Date.now() + KontaktivoConfig.RECOMMENDATION_EXPIRY_DAYS * 86400000).toISOString();
    const row = headers.map((h: string) => rec[h] !== undefined ? rec[h] : '');
    sheet.appendRow(row);
  }

  function getAllRecommendations(): Record<string, any>[] {
    const sheet = getSheet(KontaktivoConfig.SHEETS.RECOMMENDATIONS);
    const lastRow = sheet.getLastRow();
    if (lastRow <= 1) return [];
    const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0] as string[];
    const data = sheet.getRange(2, 1, lastRow - 1, headers.length).getValues();
    return data.map((row: any[]) => {
      const obj: Record<string, any> = {};
      headers.forEach((h, i) => { obj[h] = row[i]; });
      return obj;
    });
  }

  function getActiveRecommendations(limit: number = KontaktivoConfig.MAX_RECOMMENDATIONS): Record<string, any>[] {
    const now = new Date().toISOString();
    return getAllRecommendations()
      .filter(r => r.status === 'pending' && (!r.expires_at || r.expires_at > now))
      .sort((a, b) => (b.priority || 0) - (a.priority || 0))
      .slice(0, limit);
  }

  function dismissRecommendation(recId: string): void {
    const sheet = getSheet(KontaktivoConfig.SHEETS.RECOMMENDATIONS);
    const row = findRowByKeyColumn(sheet, recId, true);
    if (row) {
      const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0] as string[];
      const statusCol = headers.indexOf('status') + 1;
      if (statusCol > 0) sheet.getRange(row, statusCol).setValue('dismissed');
    }
  }

  // ─── Conversations ──────────────────────────────────────

  function upsertConversation(data: Record<string, any>): void {
    const threadId = data.thread_id;
    if (!threadId) return;
    const sheet = getSheet(KontaktivoConfig.SHEETS.CONVERSATIONS);
    const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0] as string[];
    const row = findRowByKeyColumn(sheet, threadId, true);

    if (row) {
      const existing = sheet.getRange(row, 1, 1, headers.length).getValues()[0];
      const updated = headers.map((h: string, i: number) => h in data ? data[h] : existing[i]);
      sheet.getRange(row, 1, 1, headers.length).setValues([updated]);
    } else {
      const newRow = headers.map((h: string) => data[h] !== undefined ? data[h] : '');
      sheet.appendRow(newRow);
    }
  }

  function getConversationsForContact(email: string, limit: number = 5): Record<string, any>[] {
    const sheet = getSheet(KontaktivoConfig.SHEETS.CONVERSATIONS);
    const lastRow = sheet.getLastRow();
    if (lastRow <= 1) return [];
    const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0] as string[];
    const data = sheet.getRange(2, 1, lastRow - 1, headers.length).getValues();
    return data
      .map((row: any[]) => {
        const obj: Record<string, any> = {};
        headers.forEach((h, i) => { obj[h] = row[i]; });
        return obj;
      })
      .filter(c => {
        const participants = (c.participants || '').toLowerCase();
        return participants.includes(email.toLowerCase());
      })
      .sort((a, b) => {
        const da = new Date(b.last_message_at || 0).getTime();
        const db = new Date(a.last_message_at || 0).getTime();
        return da - db;
      })
      .slice(0, limit);
  }

  function getSpreadsheetUrl(): string {
    return getSpreadsheet().getUrl();
  }

  return {
    getSpreadsheet,
    getSheet,
    findContactRow,
    getContact,
    upsertContact,
    getAllContacts,
    getContactsByFilter,
    getSyncState,
    setSyncState,
    addRecommendation,
    getAllRecommendations,
    getActiveRecommendations,
    dismissRecommendation,
    upsertConversation,
    getConversationsForContact,
    getSpreadsheetUrl,
  };
})();
