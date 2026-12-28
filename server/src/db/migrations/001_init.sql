-- ClipNova initial schema
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS citext;

-- ───────────── Plans & billing ─────────────
CREATE TABLE plans (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code                   text UNIQUE NOT NULL,           -- free | starter | pro | business | custom codes
  name                   text NOT NULL,
  description            text NOT NULL DEFAULT '',
  price_cents            integer NOT NULL DEFAULT 0,      -- admin-configurable, never hardcoded in code
  currency               text NOT NULL DEFAULT 'usd',
  interval               text NOT NULL DEFAULT 'month' CHECK (interval IN ('month','year')),
  stripe_price_id        text,
  monthly_minutes        integer NOT NULL DEFAULT 30,     -- source minutes processed per month
  monthly_clips          integer NOT NULL DEFAULT 20,
  monthly_ai_credits     integer NOT NULL DEFAULT 50,
  max_export_resolution  integer NOT NULL DEFAULT 720,    -- 720 | 1080
  storage_mb             integer NOT NULL DEFAULT 2048,
  watermark              boolean NOT NULL DEFAULT true,
  publishing_enabled     boolean NOT NULL DEFAULT false,
  priority               integer NOT NULL DEFAULT 10,     -- lower = processed first (BullMQ priority)
  features               jsonb NOT NULL DEFAULT '[]',     -- marketing bullet points
  is_active              boolean NOT NULL DEFAULT true,
  sort_order             integer NOT NULL DEFAULT 0,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);

-- ───────────── Users & auth ─────────────
CREATE TABLE users (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email            citext UNIQUE NOT NULL,
  password_hash    text,
  name             text NOT NULL DEFAULT '',
  avatar_url       text,
  role             text NOT NULL DEFAULT 'user' CHECK (role IN ('user','admin')),
  email_verified   boolean NOT NULL DEFAULT false,
  google_id        text UNIQUE,
  preferences      jsonb NOT NULL DEFAULT '{}',
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash   text UNIQUE NOT NULL,
  user_agent   text,
  ip           text,
  expires_at   timestamptz NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user_idx ON sessions(user_id);

CREATE TABLE password_resets (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  text UNIQUE NOT NULL,
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE oauth_states (
  state       text PRIMARY KEY,
  purpose     text NOT NULL,              -- google_login | youtube_connect
  user_id     uuid REFERENCES users(id) ON DELETE CASCADE,
  expires_at  timestamptz NOT NULL
);

CREATE TABLE subscriptions (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                 uuid UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_id                 uuid NOT NULL REFERENCES plans(id),
  status                  text NOT NULL DEFAULT 'active' CHECK (status IN ('active','trialing','past_due','canceled','pending')),
  provider                text NOT NULL DEFAULT 'none',   -- none | stripe | manual
  provider_customer_id    text,
  provider_subscription_id text,
  current_period_start    timestamptz NOT NULL DEFAULT date_trunc('month', now()),
  current_period_end      timestamptz NOT NULL DEFAULT date_trunc('month', now()) + interval '1 month',
  cancel_at_period_end    boolean NOT NULL DEFAULT false,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE payments (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_id       uuid REFERENCES plans(id),
  provider      text NOT NULL,
  provider_ref  text,
  amount_cents  integer NOT NULL,
  currency      text NOT NULL,
  status        text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','succeeded','failed','refunded')),
  note          text,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- Usage is tracked per billing period so limits can be enforced.
CREATE TABLE usage_counters (
  user_id        uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  period_start   date NOT NULL,
  minutes_used   numeric(10,2) NOT NULL DEFAULT 0,
  clips_used     integer NOT NULL DEFAULT 0,
  credits_used   integer NOT NULL DEFAULT 0,
  exports_used   integer NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, period_start)
);

-- ───────────── Projects & media ─────────────
CREATE TABLE folders (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, name)
);

CREATE TABLE projects (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  folder_id       uuid REFERENCES folders(id) ON DELETE SET NULL,
  name            text NOT NULL,
  source_type     text NOT NULL CHECK (source_type IN ('url','upload')),
  source_url      text,
  source_platform text,                       -- youtube | vimeo | direct | upload
  rights_confirmed_at timestamptz NOT NULL,   -- user attested they may process & redistribute
  status          text NOT NULL DEFAULT 'queued'
                  CHECK (status IN ('queued','ingesting','transcribing','analyzing','rendering','ready','failed')),
  progress        integer NOT NULL DEFAULT 0,
  error           text,
  settings        jsonb NOT NULL DEFAULT '{}', -- clip duration, count, language, caption template, aspect
  -- source video metadata
  title           text,
  creator         text,
  thumbnail_url   text,
  duration_sec    numeric(10,2),
  width           integer,
  height          integer,
  source_key      text,                        -- storage key of the ingested source file
  proxy_key       text,                        -- 720p H.264 preview proxy for the browser editor
  audio_key       text,
  is_mock_source  boolean NOT NULL DEFAULT false,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX projects_user_idx ON projects(user_id, created_at DESC);

CREATE TABLE transcripts (
  project_id   uuid PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  language     text NOT NULL DEFAULT 'en',
  provider     text NOT NULL,
  is_mock      boolean NOT NULL DEFAULT false,
  text         text NOT NULL,
  segments     jsonb NOT NULL,     -- [{start,end,text,words:[{start,end,word}]}]
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE clips (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id       uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id          uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title            text NOT NULL,
  description      text NOT NULL DEFAULT '',
  hashtags         text[] NOT NULL DEFAULT '{}',
  cta              text NOT NULL DEFAULT '',
  platform_copy    jsonb NOT NULL DEFAULT '{}',   -- {tiktok:{caption}, youtube:{title,description}, ...}
  reason           text NOT NULL DEFAULT '',      -- why the AI picked this moment
  category         text,                          -- funny | insightful | emotional | ...
  score            integer NOT NULL DEFAULT 0,    -- 0-100 estimated engagement
  start_sec        numeric(10,3) NOT NULL,
  end_sec          numeric(10,3) NOT NULL,
  edits            jsonb NOT NULL DEFAULT '{}',   -- aspect, crop, captions, style, audio, branding
  captions         jsonb NOT NULL DEFAULT '[]',   -- editable caption cues relative to clip start
  status           text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','rendering','ready','failed')),
  render_key       text,
  thumbnail_key    text,
  render_error     text,
  is_ai_mock       boolean NOT NULL DEFAULT false,
  duplicated_from  uuid REFERENCES clips(id) ON DELETE SET NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CHECK (end_sec > start_sec)
);
CREATE INDEX clips_project_idx ON clips(project_id, score DESC);
CREATE INDEX clips_user_idx ON clips(user_id, created_at DESC);

CREATE TABLE exports (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clip_id       uuid NOT NULL REFERENCES clips(id) ON DELETE CASCADE,
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  resolution    integer NOT NULL,
  quality       text NOT NULL DEFAULT 'high',
  status        text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','rendering','ready','failed')),
  file_key      text,
  srt_key       text,
  size_bytes    bigint,
  error         text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  completed_at  timestamptz
);
CREATE INDEX exports_user_idx ON exports(user_id, created_at DESC);

CREATE TABLE jobs (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id    uuid REFERENCES projects(id) ON DELETE CASCADE,
  type          text NOT NULL,   -- process_project | render_clip | export_clip | publish
  ref_id        uuid,            -- clip/export/publication id
  status        text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','active','completed','failed')),
  progress      integer NOT NULL DEFAULT 0,
  step          text,
  error         text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX jobs_user_idx ON jobs(user_id, created_at DESC);

CREATE TABLE storage_objects (
  key         text PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id  uuid REFERENCES projects(id) ON DELETE CASCADE,
  kind        text NOT NULL,   -- source | audio | clip | export | thumbnail | srt | asset
  size_bytes  bigint NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX storage_objects_user_idx ON storage_objects(user_id);

-- ───────────── Social publishing ─────────────
CREATE TABLE social_accounts (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  platform          text NOT NULL,          -- youtube (others: manual only until official API integration is added)
  external_id       text NOT NULL,
  display_name      text NOT NULL,
  access_token_enc  text,
  refresh_token_enc text,
  token_expires_at  timestamptz,
  scopes            text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, platform, external_id)
);

CREATE TABLE publications (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  clip_id           uuid NOT NULL REFERENCES clips(id) ON DELETE CASCADE,
  social_account_id uuid REFERENCES social_accounts(id) ON DELETE SET NULL,
  platform          text NOT NULL,
  mode              text NOT NULL CHECK (mode IN ('api','manual')),
  title             text,
  description       text,
  privacy           text NOT NULL DEFAULT 'private',
  scheduled_at      timestamptz,
  status            text NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending','scheduled','publishing','published','failed','manual_pending','canceled')),
  external_id       text,
  external_url      text,
  error             text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX publications_user_idx ON publications(user_id, created_at DESC);

-- ───────────── Admin / audit ─────────────
CREATE TABLE audit_logs (
  id          bigserial PRIMARY KEY,
  user_id     uuid REFERENCES users(id) ON DELETE SET NULL,
  action      text NOT NULL,
  target      text,
  meta        jsonb NOT NULL DEFAULT '{}',
  ip          text,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE app_settings (
  key    text PRIMARY KEY,
  value  jsonb NOT NULL
);
