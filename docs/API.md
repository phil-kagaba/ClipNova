# ClipNova REST API

Base URL: `${API_URL}/api`. JSON in/out. Authentication is a server-side session in the httpOnly cookie `cn_session` (send requests with `credentials: 'include'`). State-changing requests from browsers must come from an origin listed in `CORS_ORIGINS`.

**Errors** always look like:

```json
{ "error": { "code": "bad_request", "message": "Human readable", "details": [{ "path": "email", "message": "Invalid email" }] } }
```

Common codes: `bad_request` (400), `unauthorized` (401), `quota_exceeded` (402), `forbidden` (403), `not_found` (404, also returned for resources owned by other users), `conflict` (409), `payload_too_large` (413), `rate_limited` (429).

**Rate limits:** 300 req/min per IP on `/api/*`; 20 per 15 min on auth endpoints; 60 per hour per user on heavy endpoints (import, upload, export, AI regenerate).

## System

| Method | Path | Description |
|---|---|---|
| GET | `/health` | `{status, db}`; 503 if the database is down |
| GET | `/config` | Public capability flags: `ingest`, `transcription`, `analysis` (`mock` or real driver), `payments`, `googleLogin`, `youtubePublishing`, `storage`, `maxUploadMb` |
| GET | `/plans` | Active plans for pricing pages |
| GET | `/files/*?exp&sig[&dl]` | Local-storage file download (HMAC-signed, expiring, Range supported). Not used with S3 |

## Auth `/auth`

| Method | Path | Body | Notes |
|---|---|---|---|
| POST | `/register` | `{email, password, name}` | Password ≥ 8 chars with a letter and a digit. Sets session cookie. 201 `{user}` |
| POST | `/login` | `{email, password}` | `{user}` |
| POST | `/logout` | — | Destroys session |
| GET | `/me` | — | `{user}` or `{user: null}` |
| POST | `/forgot-password` | `{email}` | Always 200 (no account enumeration). Token valid 1 h |
| POST | `/reset-password` | `{token, password}` | Signs out all sessions, signs in |
| POST | `/change-password` | `{currentPassword?, newPassword}` | Auth required |
| GET | `/google` | — | Redirects to Google OAuth (if configured) |
| GET | `/google/callback` | — | OAuth callback, redirects to app |
| GET | `/providers` | — | `{google: bool}` |

## Profile `/me` (auth)

| Method | Path | Body |
|---|---|---|
| GET | `/` | → `{user: {…, preferences, hasPassword, googleLinked}, sessions}` |
| PATCH | `/` | `{name?, preferences?: {brandKit?, emailNotifications?, defaultClipDuration?}}` |
| DELETE | `/sessions/:id` | Sign out another session |
| DELETE | `/` | `{password?, confirm: "DELETE"}`: deletes account and all files |

## Projects `/projects` (auth)

| Method | Path | Body / query | Notes |
|---|---|---|---|
| POST | `/preview-url` | `{url}` | Validates the source, returns `{source, metadata, ingestible, ingestMode, notice}` |
| POST | `/import` | `{url, rightsConfirmed: true, name?, folderId?, settings}` | Creates project + background job. 201 `{project}` |
| POST | `/upload` | multipart: `file`, `rightsConfirmed=true`, `settings` (JSON string), `name?`, `folderId?` | ffprobe-verified video, max `MAX_UPLOAD_MB` |
| GET | `/` | `?search&status=ready\|failed\|processing&folderId&limit&offset` | `{total, projects}` |
| GET | `/:id` | — | `{project (with proxy_url), clips, job, transcript}` |
| GET | `/:id/transcript` | — | Full transcript with segments & word timings |
| PATCH | `/:id` | `{name?, folderId?}` | Rename / move to folder (`null` = no folder) |
| POST | `/:id/retry` | — | Re-run a failed project |
| DELETE | `/:id` | — | Deletes project, clips, exports and stored files |

`settings`: `{clipDuration: 30|45|60|90, clipCount: 1-20, aspect: "9:16"|"1:1"|"4:5"|"16:9", captions: bool, captionTemplate: "modern"|"bold"|"karaoke"|"minimal"|"neon", language: "auto"|ISO code}`

Project `status`: `queued → ingesting → transcribing → analyzing → rendering → ready` (or `failed`), with `progress` 0-100.

## Clips `/clips` (auth)

| Method | Path | Body / query | Notes |
|---|---|---|---|
| GET | `/` | `?search&status&sort=recent\|score&limit&offset` | Library across projects |
| GET | `/:id` | — | `{clip, project, siblings, exports, limits}` |
| PATCH | `/:id` | see below | Marks render out of date (`status: draft`) when timing/edits/captions change |
| POST | `/:id/duplicate` | — | Counts against the clip quota |
| DELETE | `/:id` | — | |
| POST | `/:id/regenerate-copy` | — | AI suggestion `{suggestion, isMock}` (1 AI credit) |
| GET | `/:id/srt` | — | SRT file download |
| POST | `/:id/export` | `{resolution: 720\|1080, quality: high\|medium\|low}` | 202 `{export}`; resolution capped by plan |
| POST | `/export-batch` | `{clipIds[], resolution, quality}` | 202 `{exports}` |

PATCH body (all optional): `title, description, hashtags[], cta, platform_copy{youtube,tiktok,instagram,facebook,linkedin,x}, start_sec, end_sec, captions[{start,end,text,highlights?,words?}], regenerateCaptions, edits`.

`edits`:

```json
{
  "aspect": "9:16",
  "crop": { "mode": "center|manual|face", "x": 0.5, "y": 0.45, "zoom": 1 },
  "captions": { "enabled": true, "template": "modern", "font": "Arial", "size": 64, "color": "#FFFFFF",
                "highlightColor": "#7C5CFF", "outline": 4, "uppercase": false, "position": "bottom", "maxWords": 4 },
  "audio": { "enhance": true, "denoise": true, "normalize": true },
  "branding": { "watermarkText": "@me", "watermarkPosition": "top-right" },
  "intro": { "text": "", "duration": 2 }, "outro": { "text": "Follow for more", "duration": 2 },
  "transition": "fade"
}
```

## Folders, exports, jobs, dashboard (auth)

| Method | Path | Notes |
|---|---|---|
| GET/POST | `/folders` | `{name}` |
| PATCH/DELETE | `/folders/:id` | Deleting keeps projects |
| GET | `/exports`, `/exports/:id` | `download_url`, `srt_url` when ready |
| GET | `/jobs?active=true`, `/jobs/:id` | Background job tracking |
| GET | `/dashboard` | Totals, recent projects/exports, scheduled posts, active jobs, plan & usage |
| GET | `/dashboard/analytics` | 30-day activity, categories, score distribution, publishing counts |

## Social publishing `/social`

| Method | Path | Notes |
|---|---|---|
| GET | `/platforms` | Platforms with `mode: api\|manual` and notes, connected accounts |
| GET | `/youtube/connect` | `{url}` to start OAuth (plan must include publishing) |
| GET | `/youtube/callback` | OAuth redirect target (state-bound) |
| DELETE | `/accounts/:id` | Disconnect |
| GET | `/publications` | History |
| POST | `/publications` | `{clipId, platform, socialAccountId?, title?, description?, privacy, scheduledAt?}`. API mode enqueues an upload; manual mode returns `{manual: true, uploadUrl, note}` |
| POST | `/publications/:id/mark-posted` | `{url?}` for manual posts |
| POST | `/publications/:id/cancel` | |

## Billing `/billing`

| Method | Path | Notes |
|---|---|---|
| GET | `/` | Subscription (with plan), usage, payment history |
| POST | `/checkout` | `{planId}` → Stripe `{type: "redirect", url}` or manual `{type: "instructions", reference, amount_cents, instructions}` |
| POST | `/portal` | Stripe billing portal `{url}` |
| POST | `/webhook` | Stripe webhook (raw body, signature verified) |

## Admin `/admin` (role `admin`)

| Method | Path | Notes |
|---|---|---|
| GET | `/stats` | Counts, queue status, subscribers per plan |
| GET/POST | `/plans` | Full plan objects; pricing lives here |
| PATCH | `/plans/:id` | Partial update |
| GET | `/users?search` | |
| PATCH | `/users/:id` | `{role?, planId?}` |
| GET | `/payments` | |
| POST | `/payments/:id/confirm` \| `/reject` | Manual payments; confirm activates the plan |
| GET | `/jobs`, `/audit` | Monitoring and audit log |
