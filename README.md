# ClipNova: AI video repurposing platform

Paste a link to a long video (or upload one) and ClipNova transcribes it, finds the most engaging moments with AI, and turns them into vertical, captioned, audio-enhanced short clips ready for YouTube Shorts, TikTok, Instagram/Facebook Reels, LinkedIn and X.

```
React (Vite) SPA ──► Express REST API ──► PostgreSQL
                         │  ▲
                 BullMQ  ▼  │ status
                      Redis queue ──► Worker(s): FFmpeg + AI services ──► Object storage (local / S3)
```

## Features

| Area | What's implemented |
|---|---|
| Import | YouTube / Vimeo / direct-file links with validation, official metadata (YouTube Data API or oEmbed), SSRF-safe fetching, file uploads (ffprobe-verified), mandatory rights confirmation |
| AI clips | Speech-to-text with word timestamps → Claude picks moments, scores them 0–100, writes titles/descriptions/hashtags/CTA/per-platform copy. Boundaries are snapped to sentence edges. 30/45/60/90 s targets |
| Rendering | FFmpeg: trim, crop to 9:16 / 1:1 / 4:5 / 16:9 with focus point + zoom, burned-in animated captions (5 templates, karaoke, keyword highlights), fade transitions, intro/outro cards, watermark/branding, high-pass + FFT denoise + EBU R128 loudness (−14 LUFS), optional music bed |
| Editor | Live WYSIWYG preview (CSS crop + caption overlay matching the render), drag-to-trim timeline over transcript sentences, caption text/highlight editing, styling, undo/redo (Ctrl+Z / Ctrl+Shift+Z), Ctrl+S save, duplicate, unsaved-changes guard |
| Export | MP4 (H.264/AAC, faststart) at 720p/1080p with quality presets + SRT, single or batch, background jobs |
| Publishing | YouTube via official Data API (OAuth, resumable upload, native scheduling). Other platforms: honest manual flow (download + copy caption + mark posted) |
| Accounts | Email/password (bcrypt), Google sign-in, password reset, server-side sessions (httpOnly cookie), session management, account deletion |
| Projects | Folders, search/filter, rename, delete (removes files), retry, status tracking, video library |
| Billing | Admin-configurable plans (price, minutes, clips, AI credits, resolution, storage, watermark, publishing, queue priority), quota enforcement, Stripe Checkout/Portal/webhooks, or a manual-payment provider for markets without Stripe |
| Admin | Stats, queue health, plan editor, users (role/plan), manual payment confirmation, job monitor, audit log |

### Development mocks (clearly labelled)

Every external integration sits behind a service interface with a **DEV MOCK** fallback so the whole pipeline runs locally with no API keys. Mocks are reported by `GET /api/config`, shown as a "Dev mocks active" badge in the app, and flagged on each project/clip (`is_mock_source`, `transcripts.is_mock`, `clips.is_ai_mock`).

| Service | Mock behaviour | Real implementation | Env |
|---|---|---|---|
| Ingestion of YouTube/Vimeo | Synthesises a test-pattern video of the same length | Authorized ingestion provider (`INGEST_DRIVER=provider`) | `INGEST_*` |
| Transcription | Placeholder transcript with word timings | OpenAI Whisper API | `TRANSCRIPTION_DRIVER=openai`, `OPENAI_API_KEY` |
| Clip analysis & copy | Keyword heuristic | Claude (`claude-opus-5-5`, structured JSON output) | `ANALYSIS_DRIVER=anthropic`, `ANTHROPIC_API_KEY` |
| Email | Logged to the server console | SMTP | `EMAIL_DRIVER=smtp` |
| Payments | Manual provider (admin confirms) | Stripe | `PAYMENT_PROVIDER=stripe` |
| Face tracking | Fixed focus point slightly above centre; user adjusts | Not implemented yet (seam: `server/src/services/video/subject.js`) | — |

Uploads and direct file links always use the real pipeline.

> **Legal:** ClipNova never scrapes or downloads from YouTube/Vimeo itself, never bypasses DRM or access restrictions, and requires users to confirm rights for every import. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#ingestion--legal-model).

## Quick start (local)

Requirements: Node.js ≥ 22, Docker (for Postgres + Redis). FFmpeg is bundled via `ffmpeg-static`; set `FFMPEG_PATH`/`FFPROBE_PATH` to use a system build.

```powershell
npm install
```
```powershell
Copy-Item .env.example .env
```
```powershell
npm run infra:up
```
```powershell
npm run db:seed
```
```powershell
npm run dev
```

- Web: http://localhost:5173 · API: http://localhost:4000 (`/api/health`, `/api/config`)
- `npm run dev` starts the API, the worker and Vite together.
- Seeded admin: `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` from `.env` (change them).
- Password-reset and "clips ready" emails are printed in the API/worker console while `EMAIL_DRIVER=console`.

To use real AI, set in `.env`: `TRANSCRIPTION_DRIVER=openai`, `OPENAI_API_KEY=…`, `ANALYSIS_DRIVER=anthropic`, `ANTHROPIC_API_KEY=…`.

## Tests

```powershell
npm test
```

Unit tests cover SSRF/URL validation, source detection, clip boundary snapping, caption cue building, SRT/ASS generation and the FFmpeg filter graph. See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#testing) for the end-to-end smoke test.

## Project structure

```
clipnova/
├─ docker-compose.yml        Postgres, Redis (+ api/worker/web images with --profile full)
├─ .env.example              every setting, documented
├─ docs/                     API.md · ARCHITECTURE.md · DEPLOYMENT.md
├─ server/
│  ├─ src/
│  │  ├─ index.js            API entry (runs migrations)
│  │  ├─ app.js              Express app: security middleware, routes
│  │  ├─ config/env.js       typed env config
│  │  ├─ db/                 pool, migrate, seed, migrations/001_init.sql
│  │  ├─ middleware/         auth (sessions, admin, origin check), validate (zod), rate limits, errors
│  │  ├─ routes/             auth, users, projects, clips, social, billing, admin, files, misc
│  │  ├─ queue/              BullMQ queue + worker (processing pipeline)
│  │  └─ services/
│  │     ├─ ingest/          metadata + ingestion drivers
│  │     ├─ transcription/   openai | mock
│  │     ├─ analysis/        Claude | heuristic mock, boundary/caption helpers
│  │     ├─ video/           ffmpeg runner, render pipeline, ASS captions, subject detection seam
│  │     ├─ storage/         local (signed URLs) | S3-compatible (presigned)
│  │     ├─ publishing/      YouTube Data API + manual platforms
│  │     ├─ payments/        stripe | manual
│  │     ├─ email/           console | smtp
│  │     ├─ billing.js       plans, usage, quota enforcement
│  │     ├─ sessions.js      server-side sessions
│  │     └─ urlSafety.js     SSRF protection, source detection
│  └─ test/
└─ web/
   └─ src/
      ├─ api/ context/ lib/  API client, auth, hooks (polling, undo/redo), caption templates
      ├─ components/         layout, UI kit, preview frame, timeline, clip card, icons
      └─ pages/              Landing, Auth, Dashboard, CreateClips, Projects, ProjectDetail,
                             Editor, Library, Publishing, Analytics, Billing, Settings, Admin
```
