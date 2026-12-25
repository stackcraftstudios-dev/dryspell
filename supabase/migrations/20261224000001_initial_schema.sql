-- Dryspell initial schema (M0 foundation + M1-M4 tables)
-- Strict privacy guarantees:
--   1. NO message body, subject, snippet, or attachment columns exist anywhere.
--   2. Every table has Row Level Security (RLS) enabled.
--   3. Encrypted OAuth tokens in gmail_integrations are NOT selectable by anon/authenticated roles.

create extension if not exists "pgcrypto";

-- Enums
do $$ begin
  create type integration_status as enum ('connected', 'revoked', 'error');
exception when duplicate_object then null; end $$;

do $$ begin
  create type client_status as enum ('active', 'archived');
exception when duplicate_object then null; end $$;

do $$ begin
  create type rag_status as enum ('green', 'yellow', 'red');
exception when duplicate_object then null; end $$;

do $$ begin
  create type suggestion_status as enum ('pending', 'confirmed', 'dismissed');
exception when duplicate_object then null; end $$;

do $$ begin
  create type signal_type as enum (
    'reply_latency',
    'champion_loss',
    'engagement_drop',
    'payment_delay',
    'risk_language'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type signal_severity as enum ('info', 'warn', 'alarm');
exception when duplicate_object then null; end $$;

do $$ begin
  create type invoice_source as enum ('manual', 'sheets');
exception when duplicate_object then null; end $$;

do $$ begin
  create type draft_kind as enum ('reengagement', 'checkin');
exception when duplicate_object then null; end $$;

do $$ begin
  create type draft_status as enum ('proposed', 'approved', 'dismissed');
exception when duplicate_object then null; end $$;

-- updated_at trigger helper
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- 1. profiles
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  timezone text not null default 'UTC',
  digest_day text not null default 'monday'
    check (digest_day in ('monday','tuesday','wednesday','thursday','friday','saturday','sunday')),
  digest_hour int not null default 8 check (digest_hour between 0 and 23),
  signal_weights jsonb not null default '{
    "reply_latency": 30,
    "champion_loss": 20,
    "engagement_drop": 20,
    "payment_delay": 20,
    "risk_language": 10
  }'::jsonb,
  llm_consent boolean not null default true,
  content_analysis_enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

alter table public.profiles enable row level security;

create policy "profiles_select_own" on public.profiles
  for select using (auth.uid() = id);
create policy "profiles_insert_own" on public.profiles
  for insert with check (auth.uid() = id);
create policy "profiles_update_own" on public.profiles
  for update using (auth.uid() = id) with check (auth.uid() = id);
create policy "profiles_delete_own" on public.profiles
  for delete using (auth.uid() = id);

-- Auto-create profile on signup
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', split_part(new.email, '@', 1))
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 2. gmail_integrations
create table if not exists public.gmail_integrations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  gmail_address text not null,
  refresh_token text not null, -- AES-256-GCM encrypted (v1:iv:tag:ciphertext)
  access_token text,           -- AES-256-GCM encrypted short-lived token
  token_expires_at timestamptz,
  sync_cursor text,
  last_synced_at timestamptz,
  status integration_status not null default 'connected',
  scopes text[] not null default array['https://www.googleapis.com/auth/gmail.readonly'],
  daily_sync_count int not null default 0,
  daily_sync_reset_at timestamptz not null default now(),
  sheets_connected boolean not null default false,
  last_error_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_gmail_integrations_updated_at on public.gmail_integrations;
create trigger trg_gmail_integrations_updated_at
  before update on public.gmail_integrations
  for each row execute function public.set_updated_at();

alter table public.gmail_integrations enable row level security;

create policy "gmail_integrations_select_own" on public.gmail_integrations
  for select using (auth.uid() = user_id);
create policy "gmail_integrations_delete_own" on public.gmail_integrations
  for delete using (auth.uid() = user_id);

-- Defense in depth: replace table-level grants so client roles can NEVER read/write encrypted tokens
revoke all on public.gmail_integrations from anon, authenticated;
grant select (
  id,
  user_id,
  gmail_address,
  token_expires_at,
  sync_cursor,
  last_synced_at,
  status,
  scopes,
  daily_sync_count,
  daily_sync_reset_at,
  sheets_connected,
  last_error_code,
  created_at,
  updated_at
) on public.gmail_integrations to authenticated;
grant delete on public.gmail_integrations to authenticated;

-- 3. clients
create table if not exists public.clients (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  primary_domain text not null,
  status client_status not null default 'active',
  baseline_reply_hours numeric(10,2),
  baseline_inbound_per_30d numeric(10,2),
  primary_contact_email text,
  health_score int check (health_score between 0 and 100),
  rag rag_status,
  slipping boolean not null default false,
  scored_at timestamptz,
  last_inbound_at timestamptz,
  last_alert_sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, primary_domain)
);

create index if not exists idx_clients_user_status on public.clients(user_id, status);

drop trigger if exists trg_clients_updated_at on public.clients;
create trigger trg_clients_updated_at
  before update on public.clients
  for each row execute function public.set_updated_at();

alter table public.clients enable row level security;

create policy "clients_all_own" on public.clients
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 4. client_suggestions (pending domain auto-detection, user confirms before creating client)
create table if not exists public.client_suggestions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  domain text not null,
  sample_contact_email text,
  sample_contact_name text,
  message_count_30d int not null default 0,
  status suggestion_status not null default 'pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, domain)
);

create index if not exists idx_client_suggestions_user_status on public.client_suggestions(user_id, status);

drop trigger if exists trg_client_suggestions_updated_at on public.client_suggestions;
create trigger trg_client_suggestions_updated_at
  before update on public.client_suggestions
  for each row execute function public.set_updated_at();

alter table public.client_suggestions enable row level security;

create policy "client_suggestions_all_own" on public.client_suggestions
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 5. contacts
create table if not exists public.contacts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  client_id uuid not null references public.clients(id) on delete cascade,
  email text not null,
  display_name text,
  is_primary boolean not null default false,
  last_inbound_at timestamptz,
  inbound_count_90d int not null default 0,
  inbound_count_30d int not null default 0,
  inbound_count_prev_30d int not null default 0,
  first_seen_at timestamptz not null default now(),
  cc_thread_count int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (client_id, email)
);

create index if not exists idx_contacts_user_client on public.contacts(user_id, client_id);

drop trigger if exists trg_contacts_updated_at on public.contacts;
create trigger trg_contacts_updated_at
  before update on public.contacts
  for each row execute function public.set_updated_at();

alter table public.contacts enable row level security;

create policy "contacts_all_own" on public.contacts
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 6. thread_stats (derived metadata ONLY — never message bodies or subjects)
create table if not exists public.thread_stats (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  client_id uuid not null references public.clients(id) on delete cascade,
  thread_id text not null,
  last_activity_at timestamptz not null,
  last_inbound_at timestamptz,
  last_outbound_at timestamptz,
  inbound_count int not null default 0,
  outbound_count int not null default 0,
  avg_inbound_reply_hours numeric(10,2),
  participant_count int not null default 0,
  participants text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, thread_id)
);

create index if not exists idx_thread_stats_user_client on public.thread_stats(user_id, client_id);

drop trigger if exists trg_thread_stats_updated_at on public.thread_stats;
create trigger trg_thread_stats_updated_at
  before update on public.thread_stats
  for each row execute function public.set_updated_at();

alter table public.thread_stats enable row level security;

create policy "thread_stats_all_own" on public.thread_stats
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 7. processed_messages (idempotency metadata ledger — NO body, NO subject, NO snippet)
create table if not exists public.processed_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  client_id uuid references public.clients(id) on delete set null,
  gmail_message_id text not null,
  thread_id text not null,
  direction text not null check (direction in ('inbound', 'outbound')),
  sender_email text not null,
  sender_domain text not null,
  internal_date timestamptz not null,
  reply_gap_hours numeric(10,2),
  is_cc_only boolean not null default false,
  created_at timestamptz not null default now(),
  unique (user_id, gmail_message_id)
);

create index if not exists idx_processed_messages_user_date on public.processed_messages(user_id, internal_date desc);
create index if not exists idx_processed_messages_client_date on public.processed_messages(client_id, internal_date desc);

alter table public.processed_messages enable row level security;

create policy "processed_messages_all_own" on public.processed_messages
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 8. signal_events (structured numeric/boolean evidence — never message text)
create table if not exists public.signal_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  client_id uuid not null references public.clients(id) on delete cascade,
  signal_type signal_type not null,
  severity signal_severity not null,
  evidence jsonb not null,
  detected_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_signal_events_client_detected on public.signal_events(client_id, detected_at desc);
create index if not exists idx_signal_events_user_type on public.signal_events(user_id, signal_type, detected_at desc);

drop trigger if exists trg_signal_events_updated_at on public.signal_events;
create trigger trg_signal_events_updated_at
  before update on public.signal_events
  for each row execute function public.set_updated_at();

alter table public.signal_events enable row level security;

create policy "signal_events_all_own" on public.signal_events
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 9. invoices
create table if not exists public.invoices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  client_id uuid not null references public.clients(id) on delete cascade,
  amount_cents bigint not null check (amount_cents >= 0),
  currency text not null default 'USD',
  issued_at date not null,
  due_at date not null,
  paid_at date,
  source invoice_source not null default 'manual',
  external_row_ref text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists idx_invoices_user_external_ref
  on public.invoices(user_id, external_row_ref)
  where external_row_ref is not null;

create index if not exists idx_invoices_user_client on public.invoices(user_id, client_id);

drop trigger if exists trg_invoices_updated_at on public.invoices;
create trigger trg_invoices_updated_at
  before update on public.invoices
  for each row execute function public.set_updated_at();

alter table public.invoices enable row level security;

create policy "invoices_all_own" on public.invoices
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 10. health_scores (append-only history)
create table if not exists public.health_scores (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  client_id uuid not null references public.clients(id) on delete cascade,
  score int not null check (score between 0 and 100),
  rag rag_status not null,
  components jsonb not null,
  slipping boolean not null default false,
  computed_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists idx_health_scores_client_computed on public.health_scores(client_id, computed_at desc);

alter table public.health_scores enable row level security;

create policy "health_scores_select_own" on public.health_scores
  for select using (auth.uid() = user_id);
create policy "health_scores_insert_own" on public.health_scores
  for insert with check (auth.uid() = user_id);
create policy "health_scores_delete_own" on public.health_scores
  for delete using (auth.uid() = user_id);

-- 11. drafts (human approval required — nothing is auto-sent)
create table if not exists public.drafts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  client_id uuid not null references public.clients(id) on delete cascade,
  kind draft_kind not null,
  tone text not null default 'friendly' check (tone in ('friendly', 'firm', 'short')),
  body text not null,
  signal_type signal_type,
  status draft_status not null default 'proposed',
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_drafts_user_client on public.drafts(user_id, client_id, created_at desc);

drop trigger if exists trg_drafts_updated_at on public.drafts;
create trigger trg_drafts_updated_at
  before update on public.drafts
  for each row execute function public.set_updated_at();

alter table public.drafts enable row level security;

create policy "drafts_all_own" on public.drafts
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 12. audit_log
create table if not exists public.audit_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  action text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_audit_log_user_created on public.audit_log(user_id, created_at desc);

alter table public.audit_log enable row level security;

create policy "audit_log_select_own" on public.audit_log
  for select using (auth.uid() = user_id);
create policy "audit_log_insert_own" on public.audit_log
  for insert with check (auth.uid() = user_id);

-- 13. rate_limits (server-side service_role only)
create table if not exists public.rate_limits (
  bucket_key text not null,
  window_start timestamptz not null,
  count int not null default 0,
  updated_at timestamptz not null default now(),
  primary key (bucket_key, window_start)
);

alter table public.rate_limits enable row level security;
-- Intentionally no policies for anon/authenticated; accessible only via service_role.
