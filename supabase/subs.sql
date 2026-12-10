-- IncluMV subscriptions + owner portal
create table if not exists public.imv_subs (
  user_id uuid primary key references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','active','blocked')),
  plan text not null default 'monthly',
  paid_until timestamptz,
  pay_note text,
  pay_at timestamptz,
  admin_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.imv_subs enable row level security;
revoke all on public.imv_subs from anon, authenticated;

create table if not exists public.imv_settings (k text primary key, v text not null default '');
alter table public.imv_settings enable row level security;
revoke all on public.imv_settings from anon, authenticated;
insert into public.imv_settings (k, v) values ('price', 'MVR 100 / month'), ('bank', '') on conflict (k) do nothing;

create table if not exists imv_private.owners (email text primary key);
insert into imv_private.owners (email) values ('inclumv@gmail.com') on conflict do nothing;
revoke all on imv_private.owners from anon, authenticated;

-- is the caller the app owner? (confirmed email in owners list)
create or replace function imv_private.is_owner() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.users u join imv_private.owners o on lower(o.email) = lower(u.email)
    where u.id = auth.uid() and u.email_confirmed_at is not null)
$$;

create or replace function imv_private.sub_me() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); s public.imv_subs; own boolean;
begin
  if uid is null then raise exception 'Not signed in'; end if;
  own := imv_private.is_owner();
  insert into public.imv_subs (user_id) values (uid) on conflict (user_id) do nothing;
  select * into s from public.imv_subs where user_id = uid;
  return jsonb_build_object(
    'owner', own,
    'status', s.status,
    'active', own or (s.status = 'active' and s.paid_until > now()),
    'paid_until', s.paid_until,
    'pay_note', s.pay_note,
    'pay_at', s.pay_at,
    'price', (select v from public.imv_settings where k = 'price'),
    'bank', (select v from public.imv_settings where k = 'bank'),
    'now', now());
end $$;

create or replace function imv_private.sub_request(note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Not signed in'; end if;
  if coalesce(trim(note), '') = '' then raise exception 'Type the transfer reference'; end if;
  insert into public.imv_subs (user_id) values (uid) on conflict (user_id) do nothing;
  update public.imv_subs set pay_note = left(trim(note), 300), pay_at = now(), updated_at = now() where user_id = uid;
  return imv_private.sub_me();
end $$;

create or replace function imv_private.admin_list() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not imv_private.is_owner() then raise exception 'Only the IncluMV owner can open this'; end if;
  return jsonb_build_object(
    'now', now(),
    'price', (select v from public.imv_settings where k = 'price'),
    'bank', (select v from public.imv_settings where k = 'bank'),
    'owners', (select coalesce(jsonb_agg(email), '[]'::jsonb) from imv_private.owners),
    'users', (select coalesce(jsonb_agg(x order by x.sort_at desc), '[]'::jsonb) from (
      select u.id, u.email, u.created_at, u.last_sign_in_at,
             (u.email_confirmed_at is not null) as confirmed,
             u.raw_user_meta_data->>'name' as name,
             u.raw_user_meta_data->>'school' as school,
             u.raw_user_meta_data->>'role' as role,
             coalesce(s.status, 'pending') as status, s.paid_until, s.pay_note, s.pay_at, s.admin_note,
             exists (select 1 from imv_private.owners o where lower(o.email) = lower(u.email)) as is_owner,
             greatest(u.created_at, coalesce(s.pay_at, u.created_at)) as sort_at
      from auth.users u left join public.imv_subs s on s.user_id = u.id) x));
end $$;

create or replace function imv_private.admin_set(uid uuid, act text, months int default 1, note text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not imv_private.is_owner() then raise exception 'Only the IncluMV owner can do this'; end if;
  if not exists (select 1 from auth.users where id = uid) then raise exception 'Teacher not found'; end if;
  insert into public.imv_subs (user_id) values (uid) on conflict (user_id) do nothing;
  if act = 'activate' then
    if months is null or months < 1 or months > 36 then raise exception 'Months must be 1 to 36'; end if;
    update public.imv_subs set status = 'active',
      paid_until = greatest(now(), coalesce(paid_until, now())) + make_interval(months => months), updated_at = now()
      where user_id = uid;
  elsif act = 'remove_month' then
    update public.imv_subs set paid_until = paid_until - interval '1 month', updated_at = now() where user_id = uid and paid_until is not null;
  elsif act = 'block' then
    update public.imv_subs set status = 'blocked', updated_at = now() where user_id = uid;
  elsif act = 'unblock' then
    update public.imv_subs set status = case when paid_until > now() then 'active' else 'pending' end, updated_at = now() where user_id = uid;
  elsif act = 'note' then
    update public.imv_subs set admin_note = left(note, 500), updated_at = now() where user_id = uid;
  else raise exception 'Unknown action'; end if;
  return imv_private.admin_list();
end $$;

create or replace function imv_private.admin_settings(price text, bank text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not imv_private.is_owner() then raise exception 'Only the IncluMV owner can do this'; end if;
  insert into public.imv_settings (k, v) values ('price', left(coalesce(price, ''), 100)) on conflict (k) do update set v = excluded.v;
  insert into public.imv_settings (k, v) values ('bank', left(coalesce(bank, ''), 600)) on conflict (k) do update set v = excluded.v;
  return imv_private.admin_list();
end $$;

-- public wrappers (security invoker) that the app calls through /rest/v1/rpc
create or replace function public.imv_sub_me() returns jsonb language sql security invoker set search_path = '' as $$ select imv_private.sub_me() $$;
create or replace function public.imv_sub_request(note text) returns jsonb language sql security invoker set search_path = '' as $$ select imv_private.sub_request(note) $$;
create or replace function public.imv_admin_list() returns jsonb language sql security invoker set search_path = '' as $$ select imv_private.admin_list() $$;
create or replace function public.imv_admin_set(uid uuid, act text, months int default 1, note text default null) returns jsonb language sql security invoker set search_path = '' as $$ select imv_private.admin_set(uid, act, months, note) $$;
create or replace function public.imv_admin_settings(price text, bank text) returns jsonb language sql security invoker set search_path = '' as $$ select imv_private.admin_settings(price, bank) $$;

revoke all on function imv_private.is_owner(), imv_private.sub_me(), imv_private.sub_request(text), imv_private.admin_list(),
  imv_private.admin_set(uuid, text, int, text), imv_private.admin_settings(text, text) from public, anon;
grant execute on function imv_private.is_owner(), imv_private.sub_me(), imv_private.sub_request(text), imv_private.admin_list(),
  imv_private.admin_set(uuid, text, int, text), imv_private.admin_settings(text, text) to authenticated;
revoke all on function public.imv_sub_me(), public.imv_sub_request(text), public.imv_admin_list(),
  public.imv_admin_set(uuid, text, int, text), public.imv_admin_settings(text, text) from public, anon;
grant execute on function public.imv_sub_me(), public.imv_sub_request(text), public.imv_admin_list(),
  public.imv_admin_set(uuid, text, int, text), public.imv_admin_settings(text, text) to authenticated;

-- ===== Teacher activity log (owner portal → Activity) =====
-- Applied as migration "teacher_activity_log": table public.imv_activity (RLS on, no direct access),
-- imv_private.log_activity / public.imv_log (teacher app sends events for itself),
-- imv_private.admin_activity / public.imv_admin_activity (owners only), index on imv_payments(user_id).

-- ===== Owner: all transfer slips + teachers' records (migration "owner_slips_and_teacher_backup") =====
-- public.imv_admin_slips()        owners: every uploaded slip (storage bucket "slips")
-- public.imv_backup               one copy of each teacher's records (RLS on, no direct access)
-- public.imv_backup_put(data, summary)   teacher app saves its own copy
-- public.imv_admin_backups() / imv_admin_backup(uid)   owners: list / open (app: ./?as=<uid>, read-only)

-- ===== Mainstream teacher access to one shared ICP (migrations "mainstream_icp_sharing", "mainstream_share_open_fix") =====
-- Private tables (imv_private): shares (code sha256 + PIN bcrypt, expiry, revoke, fail_count/locked_until),
--   share_sessions (12 h tokens, hashed), share_attempts (per-IP throttle: 20 tries / 15 min), share_items (submissions), share_log (audit).
-- Anonymous (no account): public.imv_share_open(code, pin) · imv_share_get(token) · imv_share_submit(token, kind, author, payload)
-- SEN teacher (signed in, paid plan): imv_share_create · imv_share_list · imv_share_revoke · imv_share_items · imv_share_review · imv_share_log
-- The ICP is read live from the SEN teacher's own saved records (imv_backup); no copy of the student is made.

-- mainstream_share_subject: shares.subject (English/Dhivehi/Mathematics/Islam/Quran/Others or null = all).
-- imv_share_set_subject(share_id, subject) for the owner; share_payload returns only that subject's
-- present level and no skills section; share_submit refuses icp_info for other subjects.

-- mainstream_share_custom_subject: subject may be any name (<=40 chars). A subject outside the fixed
-- present-level rows maps to icp.presX [{n,t}] (extra rows before "Others"); payload/submit limited to it.

-- mainstream_share_allow_skills: subject teachers also get and may fill Student skills, strengths & interest.
