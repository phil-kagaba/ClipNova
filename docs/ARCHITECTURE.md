# Architecture

## Components

| Component | Tech | Responsibility |
|---|---|---|
| Web | React 18 + Vite + React Router (data router) | SPA: landing, auth, dashboard, editor. Talks only to the API |
| API | Node.js + Express | Auth, validation (zod), authorization, quotas, CRUD, signed URLs, enqueues jobs. Never runs FFmpeg on user requests (except `ffprobe` on uploads) |
| Worker | Node.js + BullMQ | Long-running jobs: `process_project`, `export_clip`, `publish`. Scale horizontally; `WORKER_CONCURRENCY` per process |
| PostgreSQL | 16 | Users, sessions, plans, subscriptions, usage, projects, transcripts, clips, exports, jobs, social accounts, publications, payments, audit |
| Redis | 7 | BullMQ queue (priority per plan, retries with exponential back-off) |
| Object storage | Local disk or S3-compatible | Sources, proxies, clips, exports, thumbnails, SRTs. Access only via short-lived signed URLs |

## Processing workflow (`process_project`)

1. **Validate** (API): URL parsed and checked against SSRF rules, source detected (YouTube / Vimeo / direct), metadata fetched from official endpoints, rights attestation required, quota checked.
2. **Ingest** (worker): upload → download from storage; direct link → SSRF-safe streamed download with size cap; YouTube/Vimeo → authorized provider (or DEV MOCK synthesis).
3. **Probe** with ffprobe; re-check minute quota against the real duration.
4. **Store** the source and a 720p H.264 **preview proxy** (for the browser editor). MP4 sources that browsers already play (H.264/AAC, ≤ 1920 px, ≤ 8 Mbps) are previewed directly, with no proxy encode.
5. **Extract audio** (16 kHz mono) → **transcribe** with word timestamps (chunked at 20 min for API limits).
6. **Analyse**: Claude receives the timestamped transcript and returns ranked clips (start/end, title, description, hashtags, CTA, reason, category, score, highlight words, per-platform copy, thumbnail time) as schema-validated JSON. Server-side fallback models are enabled for refusals.
7. **Snap boundaries** to transcript segment edges (never cut mid-sentence), enforce min/max duration, drop overlaps.
8. **Subject focus** via `detectSubject()` (heuristic now; seam for a vision model).
9. **Captions**: word-level cues (N words per line) with highlight words.
10. **Thumbnail** extracted at the AI-suggested moment and cropped to the clip aspect.
11. **First render** of each clip (≤ 720p, plan watermark), stored, `status: ready`.
12. **Usage** recorded (minutes, clips, AI credits); "clips ready" email.

Failures are retried twice (exponential back-off); the final failure is written to `projects.error` / `jobs.error` and shown in the UI with a Retry button. Jobs left `active` by a crashed worker are swept to `failed` on worker start.

## Render pipeline (`services/video/render.js`)

```
-ss start -t dur -i source
 video: crop=w=min(iw,ih*A)/zoom : h=min(ih,iw/A)/zoom : x=(iw-ow)*fx : y=(ih-oh)*fy
        → scale (lanczos) → fade in/out → subtitles=clip.ass (libass) → yuv420p
 audio: highpass 80 Hz → afftdn → loudnorm I=-14 TP=-1.5 LRA=11 → afade  [+ amix music bed]
 → libx264 (CRF by quality, optional maxrate) + AAC 160k, 30 fps, +faststart
```

Captions, watermark and intro/outro cards are one generated **ASS** file (`captions.js`): templates define font/size/colors/outline/box/uppercase/pop animation, highlights use inline colour overrides, the karaoke template emits one event per spoken word. The editor's `PreviewFrame` reproduces the same crop maths and caption styling in CSS, so the live preview matches the render.

## Ingestion & legal model

- ClipNova does **not** download from YouTube or Vimeo itself. That would violate their Terms of Service and can circumvent technical protection measures.
- **Supported paths:** file upload; direct links to video files the user has rights to; YouTube/Vimeo through an *authorized ingestion provider* configured by the operator (for example a licensed media partner, or the creator's own storage export).
- **Provider contract** (`INGEST_DRIVER=provider`): `POST INGEST_PROVIDER_URL` with `Authorization: Bearer INGEST_PROVIDER_KEY` and body `{url, platform}`; respond `{ "downloadUrl": "https://…" }` (a temporary URL to an MP4/WebM). The download is SSRF-checked and size-limited.
- Every import stores `rights_confirmed_at`. Private, members-only and DRM-protected content is rejected at the metadata step or by the provider.

## Security

- **Sessions:** 256-bit random tokens, only the SHA-256 hash stored, httpOnly + SameSite=Lax + Secure (prod) cookie, 30-day expiry, revocable per device, all revoked on password reset/change.
- **Passwords:** bcrypt cost 12; constant-time-ish login (dummy hash for unknown users); no account enumeration on reset.
- **CSRF:** SameSite cookies + Origin allow-list for state-changing requests.
- **Authorization:** every resource query is scoped by `user_id`; foreign resources return 404. Admin routes require `role = admin`; admin actions are audit-logged.
- **SSRF:** http(s) only, default ports, no credentials, blocked internal hostnames, DNS resolution must be public unicast (RFC1918, loopback, link-local/metadata, CGNAT, ULA, multicast blocked), every redirect hop re-validated.
- **Uploads:** extension + MIME allow-list, size limit, then ffprobe must find a video stream; files renamed to server-generated keys.
- **Files:** never public; local driver uses HMAC-signed expiring URLs with path-traversal-safe keys; S3 uses presigned URLs.
- **Secrets:** only in server env; production start fails on default secrets; OAuth tokens encrypted at rest (AES-256-GCM).
- **Abuse:** per-IP and per-user rate limits; plan quotas (minutes, clips, AI credits, storage, resolution) enforced server-side before work starts and again with the real duration in the worker.
- **Headers:** Helmet defaults; strict CORS allow-list.

## Swapping a mock for a real integration

Each service exposes a small function surface; replace or add a driver and select it with an env var:

| Service | File | Interface |
|---|---|---|
| Transcription | `services/transcription/index.js` | `transcribe({audioPath, durationSec, workDir, language}) → {language, text, segments[{start,end,text,words[]}], provider, isMock}` |
| Analysis | `services/analysis/index.js` | `findClips({segments, title, count, minSec, maxSec, language}) → {clips, isMock}` |
| Subject tracking | `services/video/subject.js` | `detectSubject({videoPath, start, end}) → {x, y, method, isMock}` |
| Ingestion | `services/ingest/index.js` | `fetchMetadata(source)`, `ingestToFile(project, dest) → {isMock}` |
| Storage | `services/storage/index.js` | `putFile, putBuffer, downloadToFile, remove, signedUrl` |
| Payments | `services/payments/index.js` | `createCheckout({user, plan})`, `portal({user})`, `handleWebhook(raw, sig)` |
| Publishing | `services/publishing/index.js` | Add a platform to `PLATFORM_INFO` with `mode: () => 'api'` and an upload function; wire it in the `publish` job |
| Email | `services/email/index.js` | `sendEmail({to, subject, text, html})` |

## Database

Schema: [`server/src/db/migrations/001_init.sql`](../server/src/db/migrations/001_init.sql). Migrations are plain SQL files applied in order and tracked in `schema_migrations`; add `002_*.sql` for changes. Key relations:

```
users 1─1 subscriptions ─* plans          users 1─* sessions, password_resets, payments, usage_counters
users 1─* folders 1─* projects 1─1 transcripts
projects 1─* clips 1─* exports            clips 1─* publications *─1 social_accounts
users 1─* jobs (→ project / ref_id)       storage_objects (key → user, project; drives storage quota)
```
