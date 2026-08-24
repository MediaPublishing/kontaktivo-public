# Kontaktivo Enrichment Service

Cloud Run service that wraps [Maigret](https://github.com/soxoj/maigret) for OSINT profile enrichment with confidence scoring.

## What it does

Given a contact's email + name, finds their public profiles across ~50 high-signal sites (LinkedIn, GitHub, Twitter, Mastodon, blogs, etc.). Each result gets a 0-100 confidence score so the Kontaktivo Add-on only shows high-confidence matches.

## Architecture

```
Kontaktivo Apps Script
       │ POST /enrich { email, name, location?, threshold? }
       ▼
Cloud Run (this service)
  ├─ Generate username candidates from email + name
  ├─ Maigret search (top ~50 sites)
  ├─ Score each profile (confidence.py)
  └─ Return ranked list >= threshold
```

## Local development

```bash
cd enrichment
pip install -r requirements.txt
ENRICH_SECRET=dev-secret python app.py
# → http://localhost:8080

# Test
curl -X POST http://localhost:8080/enrich \
  -H "Content-Type: application/json" \
  -H "X-Kontaktivo-Secret: dev-secret" \
  -d '{"email":"sarah.chen@example.com","name":"Sarah Chen","threshold":60}'
```

## Deploy to Cloud Run

```bash
# Build + push
gcloud builds submit --tag gcr.io/kontaktivo-crm/kontaktivo-enrich

# Deploy
gcloud run deploy kontaktivo-enrich \
  --image gcr.io/kontaktivo-crm/kontaktivo-enrich \
  --region europe-west1 \
  --platform managed \
  --allow-unauthenticated \
  --memory 512Mi \
  --timeout 120 \
  --max-instances 5 \
  --set-env-vars ENRICH_SECRET=<random-secret>
```

Free tier: 2M requests/month. Each enrichment ≈ 25-40 sec wall clock.

## Confidence scoring

See `confidence.py`. Signals:

| Signal | Points |
|--------|--------|
| Username == email handle | +25 |
| Personal domain in profile URL | +20 |
| Full name in profile title/bio | +30 |
| All name parts in profile | +20 |
| Name part in username | +15 |
| Known location in bio | +15 |
| Profile has photo | +5 |
| Generic username (john, admin) | -25 |
| Very short username (≤3 chars) | -15 |

Default threshold: 60. Below that = hidden. 40-60 = "Possible match".

## Privacy

- No PII in logs (only counts)
- User must opt-in via Settings in Kontaktivo
- Per-contact rate limit: max 1×/week
- No data persisted beyond the request lifetime
