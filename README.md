# Kontaktivo

**Personal CRM for Gmail** - relationship intelligence inside your inbox.

Kontaktivo is a free Google Workspace Add-on that turns Gmail activity into a
relationship graph. It scores contacts, surfaces follow-ups, prepares meeting
context and adds AI-generated summaries through Google Gemini.

- [Download the current source](https://github.com/MediaPublishing/kontaktivo-public/archive/refs/heads/main.zip)
- [Read the setup guide](#setup)
- [Privacy policy](docs/PRIVACY.md)
- [Terms of service](docs/TERMS.md)

## How it works

```text
Gmail Add-on (Card Service UI)
  +-- Apps Script backend (TypeScript)
  +-- Google Sheets database in your Google Drive
  +-- Google Gemini API for summaries and context
  +-- Optional opt-in profile enrichment service
```

The data model lives in a Google Sheets spreadsheet. The installed developer
configuration uses a shared Gemini key stored in Apps Script properties. If you
self-host, you create your own Apps Script project and provide your own key.
Optional profile enrichment is disabled by default and sends only a contact
name and email address to the configured enrichment service when you enable it.
See [docs/PRIVACY.md](docs/PRIVACY.md) for the full data flow.

## Requirements

1. A Google account with Gmail.
2. Node.js 18 or newer.
3. [`clasp`](https://github.com/google/clasp):
   ```bash
   npm install -g @google/clasp
   ```
4. A Google Cloud project with these APIs enabled:
   - Apps Script API
   - Gmail API
   - Google Sheets API
   - Google Calendar API
   - Generative Language API

## Setup

Download and unpack the source, or clone it:

```bash
git clone https://github.com/MediaPublishing/kontaktivo-public.git
cd kontaktivo
npm install
npx tsc
cp appsscript.json build/appsscript.json
```

Enable the Apps Script API at
[script.google.com/home/usersettings](https://script.google.com/home/usersettings),
then log in:

```bash
clasp login
```

Create your own standalone Apps Script project:

```bash
clasp create --type standalone --title "Kontaktivo"
```

Make sure `.clasp.json` points its `rootDir` to `build`, then push the built
files:

```bash
clasp push --force
```

Open the project with `clasp open`. Link the script to the Google Cloud project
that has the APIs above enabled. In Apps Script Project Settings, paste the GCP
project number.

Configure Gemini with **your own** API key from
[Google AI Studio](https://aistudio.google.com/apikey). In the Apps Script
editor, run this one-time helper with your key as the argument:

```javascript
setGeminiApiKey("your-gemini-api-key");
```

Then authorize and initialize the app:

1. Select `runFullPipeline`, choose **Run**, and grant the requested permissions.
2. Select `setupTriggers`, choose **Run**, and grant trigger permissions.

Finally, install your local development deployment into Gmail:

1. In Apps Script, choose **Deploy > Test deployments**.
2. Select **Gmail Add-on**, install it, and reload Gmail.
3. Kontaktivo appears in the right-hand sidebar.

For a repeatable deployment instead of a test installation, create an Apps
Script deployment and follow Google's Workspace Add-on deployment guidance.

## Optional enrichment

Profile enrichment is off by default. It derives possible usernames from a
contact name and email address, checks publicly accessible profile pages, and
writes candidate links plus confidence values back to your sheet.

The repository includes a Python service under `enrichment/`. Deploy it to your
own infrastructure and configure these Apps Script properties before enabling
the feature:

| Property | Purpose |
| --- | --- |
| `ENRICH_URL` | HTTPS base URL of your enrichment service |
| `ENRICH_SECRET` | Shared secret sent as `X-Kontaktivo-Secret` |

Never enable enrichment against a service you do not control without
understanding its data handling.

## Privacy

Email content is processed by Google services and by the configured Gemini
API endpoint. Apps Script exception logging is enabled, and optional profile
enrichment sends limited contact identifiers to a separate service. There is
no analytics SDK, cookie layer or advertising integration.

Read the complete policy in [docs/PRIVACY.md](docs/PRIVACY.md).

## Development

Edit TypeScript files in `src/`, then rebuild and push:

```bash
npx tsc
cp appsscript.json build/appsscript.json
clasp push --force
```

The compiled output is intentionally not committed. Each deployment generates
it from `src/`.

## License

[MIT](LICENSE)
