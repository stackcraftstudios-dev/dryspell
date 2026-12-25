-- Dryspell local development seed data
-- Creates a realistic demo account (demo@dryspell.local) with 5 clients across Red, Yellow, and Green tiers
-- and 90 days of synthetic health score history, contacts, thread stats, signal events, invoices, and drafts.
--
-- Usage (local Supabase or SQL editor):
--   psql "$DATABASE_URL" -f supabase/seed.sql

do $$
declare
  v_user_id uuid := '00000000-0000-0000-0000-00000000d001';
  v_harbor uuid := '10000000-0000-0000-0000-000000000001';
  v_northbeam uuid := '10000000-0000-0000-0000-000000000002';
  v_kestrel uuid := '10000000-0000-0000-0000-000000000003';
  v_alder uuid := '10000000-0000-0000-0000-000000000004';
  v_linden uuid := '10000000-0000-0000-0000-000000000005';
  i int;
  v_day timestamptz;
begin
  -- Demo auth user (password: dryspell-demo-local)
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  )
  values (
    v_user_id,
    '00000000-0000-0000-0000-000000000000',
    'authenticated',
    'authenticated',
    'demo@dryspell.local',
    crypt('dryspell-demo-local', gen_salt('bf')),
    now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{"full_name":"Hannah Patel"}'::jsonb,
    now() - interval '120 days',
    now()
  )
  on conflict (id) do nothing;

  insert into public.profiles (id, full_name, timezone, digest_day, digest_hour, llm_consent, content_analysis_enabled)
  values (v_user_id, 'Hannah Patel', 'America/New_York', 'monday', 8, true, true)
  on conflict (id) do update set full_name = excluded.full_name;

  -- 5 realistic clients across RAG tiers
  insert into public.clients (
    id, user_id, name, primary_domain, status, baseline_reply_hours, baseline_inbound_per_30d,
    primary_contact_email, health_score, rag, slipping, scored_at, last_inbound_at, created_at
  ) values
    (v_harbor, v_user_id, 'Harbor Freight Logistics', 'harborlogistics.io', 'active', 6.2, 18,
     'maya.chen@harborlogistics.io', 28, 'red', true, now(), now() - interval '12 days', now() - interval '110 days'),
    (v_northbeam, v_user_id, 'Northbeam Health', 'northbeamhealth.com', 'active', 8.5, 14,
     'david.okafor@northbeamhealth.com', 44, 'red', true, now(), now() - interval '9 days', now() - interval '95 days'),
    (v_kestrel, v_user_id, 'Kestrel Robotics', 'kestrelrobotics.co', 'active', 5.0, 22,
     'sarah.lind@kestrelrobotics.co', 63, 'yellow', true, now(), now() - interval '4 days', now() - interval '100 days'),
    (v_alder, v_user_id, 'Alder & Co. Legal', 'alderlegal.com', 'active', 7.4, 12,
     'tom.brennan@alderlegal.com', 71, 'yellow', false, now(), now() - interval '3 days', now() - interval '90 days'),
    (v_linden, v_user_id, 'Linden Botanicals', 'lindenbotanicals.com', 'active', 4.1, 20,
     'nina.gomez@lindenbotanicals.com', 94, 'green', false, now(), now() - interval '1 day', now() - interval '105 days')
  on conflict (id) do nothing;

  -- Contacts
  insert into public.contacts (user_id, client_id, email, display_name, is_primary, last_inbound_at, inbound_count_90d, inbound_count_30d, inbound_count_prev_30d, first_seen_at, cc_thread_count) values
    (v_user_id, v_harbor, 'maya.chen@harborlogistics.io', 'Maya Chen', true, now() - interval '24 days', 28, 1, 14, now() - interval '110 days', 0),
    (v_user_id, v_harbor, 'ops-director@harborlogistics.io', 'Greg Hollis', false, now() - interval '12 days', 4, 4, 0, now() - interval '18 days', 3),
    (v_user_id, v_northbeam, 'david.okafor@northbeamhealth.com', 'David Okafor', true, now() - interval '9 days', 24, 3, 12, now() - interval '95 days', 0),
    (v_user_id, v_kestrel, 'sarah.lind@kestrelrobotics.co', 'Sarah Lind', true, now() - interval '4 days', 42, 10, 18, now() - interval '100 days', 0),
    (v_user_id, v_alder, 'tom.brennan@alderlegal.com', 'Tom Brennan', true, now() - interval '3 days', 26, 8, 10, now() - interval '90 days', 0),
    (v_user_id, v_linden, 'nina.gomez@lindenbotanicals.com', 'Nina Gomez', true, now() - interval '1 day', 51, 19, 17, now() - interval '105 days', 0)
  on conflict (client_id, email) do nothing;

  -- Pending auto-detected domain suggestion
  insert into public.client_suggestions (user_id, domain, sample_contact_email, sample_contact_name, message_count_30d, status)
  values (v_user_id, 'cobaltventures.vc', 'rachel@cobaltventures.vc', 'Rachel Park', 5, 'pending')
  on conflict (user_id, domain) do nothing;

  -- Invoices
  insert into public.invoices (user_id, client_id, amount_cents, currency, issued_at, due_at, paid_at, source, external_row_ref) values
    (v_user_id, v_harbor, 650000, 'USD', current_date - 90, current_date - 60, current_date - 55, 'manual', 'seed-harbor-1'),
    (v_user_id, v_harbor, 650000, 'USD', current_date - 55, current_date - 25, null, 'manual', 'seed-harbor-2'),
    (v_user_id, v_northbeam, 480000, 'USD', current_date - 70, current_date - 40, current_date - 35, 'manual', 'seed-north-1'),
    (v_user_id, v_northbeam, 480000, 'USD', current_date - 40, current_date - 10, current_date - 1, 'manual', 'seed-north-2'),
    (v_user_id, v_linden, 520000, 'USD', current_date - 35, current_date - 5, current_date - 7, 'manual', 'seed-linden-1')
  on conflict (user_id, external_row_ref) where external_row_ref is not null do nothing;

  -- Signal events (strictly numeric / boolean — never email text)
  insert into public.signal_events (user_id, client_id, signal_type, severity, evidence, detected_at) values
    (v_user_id, v_harbor, 'reply_latency', 'alarm',
     '{"baseline_reply_hours": 6.2, "current_14d_hours": 41.5, "ratio": 6.7, "unanswered_days": 12}'::jsonb, now() - interval '1 day'),
    (v_user_id, v_harbor, 'champion_loss', 'alarm',
     '{"primary_contact": "maya.chen@harborlogistics.io", "primary_silent_days": 24, "replacement_contact": "ops-director@harborlogistics.io", "new_cc_threads": 3}'::jsonb, now() - interval '2 days'),
    (v_user_id, v_harbor, 'payment_delay', 'alarm',
     '{"overdue_count": 1, "max_overdue_days": 25, "baseline_days_to_pay": 5}'::jsonb, now() - interval '1 day'),
    (v_user_id, v_northbeam, 'engagement_drop', 'alarm',
     '{"inbound_last_30d": 3, "inbound_prior_30d": 12, "baseline_inbound_per_30d": 14, "ratio": 0.25}'::jsonb, now() - interval '2 days'),
    (v_user_id, v_northbeam, 'risk_language', 'warn',
     '{"mentions_budget": true, "mentions_pause": false, "mentions_winding_down": false, "tone_negative": 0.62}'::jsonb, now() - interval '4 days'),
    (v_user_id, v_kestrel, 'reply_latency', 'warn',
     '{"baseline_reply_hours": 5.0, "current_14d_hours": 11.5, "ratio": 2.3}'::jsonb, now() - interval '3 days'),
    (v_user_id, v_alder, 'engagement_drop', 'warn',
     '{"inbound_last_30d": 8, "inbound_prior_30d": 11, "baseline_inbound_per_30d": 12, "ratio": 0.72}'::jsonb, now() - interval '3 days');

  -- 90 days of health_scores history (sampled every 7 days = 13 points per client)
  for i in reverse 12..0 loop
    v_day := now() - make_interval(days => i * 7);
    insert into public.health_scores (user_id, client_id, score, rag, components, slipping, computed_at) values
      (v_user_id, v_harbor,
       greatest(28, 86 - (12 - i) * 5),
       case when greatest(28, 86 - (12 - i) * 5) >= 75 then 'green'::rag_status
            when greatest(28, 86 - (12 - i) * 5) >= 50 then 'yellow'::rag_status
            else 'red'::rag_status end,
       '{}'::jsonb, i <= 3, v_day),
      (v_user_id, v_northbeam,
       greatest(44, 82 - (12 - i) * 3),
       case when greatest(44, 82 - (12 - i) * 3) >= 75 then 'green'::rag_status
            when greatest(44, 82 - (12 - i) * 3) >= 50 then 'yellow'::rag_status
            else 'red'::rag_status end,
       '{}'::jsonb, i <= 2, v_day),
      (v_user_id, v_kestrel,
       greatest(63, 84 - (12 - i) * 2),
       case when greatest(63, 84 - (12 - i) * 2) >= 75 then 'green'::rag_status else 'yellow'::rag_status end,
       '{}'::jsonb, i <= 1, v_day),
      (v_user_id, v_alder,
       least(78, 71 + (i % 4)),
       case when least(78, 71 + (i % 4)) >= 75 then 'green'::rag_status else 'yellow'::rag_status end,
       '{}'::jsonb, false, v_day),
      (v_user_id, v_linden,
       90 + (i % 5),
       'green'::rag_status,
       '{}'::jsonb, false, v_day);
  end loop;

  -- Proposed drafts (human approval required)
  insert into public.drafts (user_id, client_id, kind, tone, body, signal_type, status) values
    (v_user_id, v_harbor, 'reengagement', 'friendly',
     E'Hi Maya,\n\nI noticed our usual back-and-forth slowed down over the past three weeks and invoice #2 is now 25 days past due. Before I plan January capacity, I want to make sure the current deliverables still fit what your team needs.\n\nCould we do a 15-minute call this Thursday at 10:00 AM ET to align on next steps and billing?\n\nBest,\nHannah',
     'reply_latency', 'proposed'),
    (v_user_id, v_northbeam, 'checkin', 'friendly',
     E'Hi David,\n\nOur email volume dropped from 12 messages last month to 3 this month, and I want to make sure we are still focused on the right priorities for Q1.\n\nWould Tuesday at 2:00 PM ET work for a brief check-in on scope and budget for next quarter?\n\nBest,\nHannah',
     'engagement_drop', 'proposed');
end $$;
