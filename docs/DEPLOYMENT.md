# Setup, deployment & testing

## Local development

1. Install Node.js ≥ 22 and Docker Desktop.
2. Install dependencies and create your env file:
   ```powershell
   npm install
   ```
   ```powershell
   Copy-Item .env.example .env
   ```
3. Start Postgres and Redis, then create the schema, default plans and the admin user:
   ```powershell
   npm run infra:up
   ```
   ```powershell
   npm run db:seed
   ```
4. Run everything (API on :4000, worker, web on :5173):
   ```powershell
   npm run dev
   ```

Individually: `npm run dev:api`, `npm run dev:worker`, `npm run dev:web`. The API applies pending migrations on start.

FFmpeg: `ffmpeg-static` / `ffprobe-static` binaries are used automatically. To use a system FFmpeg (it must include libass), set `FFMPEG_PATH` and `FFPROBE_PATH`.

## Configuration checklist for production

| Setting | Required | Notes |
|---|---|---|
| `NODE_ENV=production` | yes | Secure cookies; refuses default secrets |
| `SESSION_SECRET`, `FILE_SIGNING_SECRET` | yes | 48+ random bytes each |
| `TOKEN_ENCRYPTION_KEY` | yes | 64 hex chars (32 bytes) |
| `APP_URL`, `API_URL`, `CORS_ORIGINS` | yes | Public HTTPS URLs |
| `DATABASE_URL`, `REDIS_URL` | yes | Managed Postgres 14+ / Redis 6+ with `maxmemory-policy noeviction` |
| `STORAGE_DRIVER=s3` + `S3_*` | recommended | Required when the API and workers run on different machines |
| `TRANSCRIPTION_DRIVER=openai`, `OPENAI_API_KEY` | for real transcripts | |
| `ANALYSIS_DRIVER=anthropic`, `ANTHROPIC_API_KEY` | for AI clip selection | Model `ANTHROPIC_MODEL` (default `claude-opus-5-5`) |
| `INGEST_DRIVER` | yes | `direct` (uploads + file links only) or `provider`. Never `mock` in production |
| `EMAIL_DRIVER=smtp` + `SMTP_*` | yes | Password resets need real email |
| `PAYMENT_PROVIDER` + Stripe keys | for paid plans | Set each plan's Stripe price ID in Admin → Plans |
| `GOOGLE_CLIENT_ID/SECRET` | optional | Redirect URI: `${API_URL}/api/auth/google/callback` |
| `YOUTUBE_CLIENT_ID/SECRET` | optional | YouTube Data API v3 enabled; redirect URI `${API_URL}/api/social/youtube/callback`; scopes `youtube.upload`, `youtube.readonly`. Unverified Google apps are limited to test users, so complete Google's OAuth verification for public use |

Stripe webhook endpoint: `${API_URL}/api/billing/webhook`, events `checkout.session.completed`, `customer.subscription.created|updated|deleted`, `invoice.payment_failed`.

## Docker

Images: `server/Dockerfile` (API and worker; includes system FFmpeg with libass and fonts) and `web/Dockerfile` (static build served by nginx).

```powershell
docker compose --profile full up -d --build
```

This runs Postgres, Redis, API (runs migrations), one worker and the web app. Seed plans once:

```powershell
docker compose exec api node src/db/seed.js
```

`VITE_API_URL` is baked into the web build (build arg); rebuild the web image when it changes.

## Recommended production topology

- **Web**: static hosting/CDN (Vercel, Netlify, Cloudflare Pages, S3 + CloudFront) with SPA fallback to `index.html`.
- **API**: 2+ instances behind HTTPS load balancer (Render, Fly.io, Railway, ECS, Kubernetes). Stateless; set `trust proxy` (already 1 hop).
- **Workers**: separate autoscaled pool sized for CPU (FFmpeg). Start with 2 vCPU / 4 GB per `WORKER_CONCURRENCY=1-2`. Temporary files go to the OS temp dir: give it enough disk (≈ 3× the largest source).
- **Storage**: S3/R2 with a lifecycle rule for stale proxies/exports if desired. Keep the bucket private.
- **Postgres / Redis**: managed services with backups. Redis must not evict keys.
- Put the web app and API on the same registrable domain (e.g. `app.example.com` + `api.example.com`) so SameSite=Lax session cookies work.

## Testing

Unit tests (no services needed):

```powershell
npm test
```

End-to-end smoke test (with `npm run dev` running and the default mock drivers):

1. Register at http://localhost:5173/register.
2. Create Clips → paste any public YouTube link → confirm rights → Create clips. The project page shows each pipeline stage; with mocks a 4-minute synthetic video is processed (≈ 2–4 min on a laptop).
3. Open a clip: play the live preview, switch aspect ratio, change caption template, drag the trim handles, use Ctrl+Z, save.
4. Export → 720p. The MP4 and SRT appear under the Export tab when ready.
5. Upload a real MP4 with speech (with `TRANSCRIPTION_DRIVER=openai` and `ANALYSIS_DRIVER=anthropic`) to exercise the real AI path.
6. Sign in as the seeded admin → Admin → Plans: edit a price; Billing (as a user) → choose a paid plan → Admin → Payments → Confirm.

API checks that should hold: a private-network URL in `/projects/preview-url` returns 400; another user's clip id returns 404; a cross-origin POST returns 403; a 1080p export on the free plan returns 400.
