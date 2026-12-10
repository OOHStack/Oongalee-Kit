/* Postgres access. Uses DATABASE_URL (Neon via the Vercel integration) or POSTGRES_URL. */
import pg from 'pg';
/* dates (like a next-step date) come back as plain YYYY-MM-DD, not shifted by time zone */
pg.types.setTypeParser(1082, v => v);
let pool = null, ready = null;
export const dbUrl = () => process.env.DATABASE_URL || process.env.POSTGRES_URL || '';
export function getPool() {
  if (!dbUrl()) return null;
  if (!pool) {
    const local = /@(localhost|127\.0\.0\.1)[:/]/.test(dbUrl()) || /host=\/|localhost/.test(dbUrl()) && !/neon|sslmode/.test(dbUrl());
    pool = new pg.Pool({ connectionString: dbUrl(), max: 3, idleTimeoutMillis: 10000, ssl: local ? false : { rejectUnauthorized: false } });
  }
  return pool;
}
const SCHEMA = `
create table if not exists og_visitors (
  vid text primary key, first_seen timestamptz not null default now(), last_seen timestamptz not null default now(),
  ref text, internal boolean not null default false);
create table if not exists og_sessions (
  sid text primary key, vid text not null, started_at timestamptz not null default now(), last_at timestamptz not null default now(),
  ref text, utm_source text, utm_medium text, utm_campaign text, utm_content text, referrer_host text, landing_slide text,
  device text, os text, browser text, viewport text, lang text, tz text, country text, region text, city text,
  duration_ms integer not null default 0, max_index integer not null default 0, internal boolean not null default false);
create index if not exists og_sessions_vid on og_sessions(vid);
create index if not exists og_sessions_started on og_sessions(started_at);
create table if not exists og_events (
  id bigserial primary key, sid text not null, vid text not null, ts timestamptz not null default now(),
  name text not null, slide text, idx integer, label text, value text, num double precision, data jsonb);
create index if not exists og_events_ts on og_events(ts);
create index if not exists og_events_sid on og_events(sid);
create index if not exists og_events_name on og_events(name);
create table if not exists og_leads (
  id bigserial primary key, vid text unique, sid text, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  name text, email text, company text, client text, consent_contact boolean not null default false, draw_entry boolean not null default false, ref text);
create index if not exists og_leads_email on og_leads(lower(email));
alter table og_sessions add column if not exists version text;
create table if not exists og_settings (key text primary key, value jsonb not null, updated_at timestamptz not null default now());
create table if not exists og_venues (
  id bigserial primary key, name text, partner text, address text, city text, province text, market text,
  units integer not null default 0, lat double precision, lon double precision, status text, updated_at timestamptz not null default now());
create table if not exists og_versions (
  slug text primary key, agency text not null, agency_short text, client text, category text, enabled boolean not null default true,
  config jsonb not null default '{}'::jsonb, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table if not exists og_recipients (
  token text primary key, name text, email text, company text, version text, notes text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create index if not exists og_sessions_ref on og_sessions(ref);
alter table og_sessions add column if not exists alerted boolean not null default false;
alter table og_sessions add column if not exists alerted_plan boolean not null default false;
alter table og_leads add column if not exists consent_text text;
alter table og_leads add column if not exists consent_at timestamptz;
alter table og_leads add column if not exists notice text;
create table if not exists og_privacy_log (
  id bigserial primary key, ts timestamptz not null default now(), action text not null, subject text, detail text);
create table if not exists og_draws (
  id bigserial primary key, month text not null, prize text, lead_id bigint, winner_name text, winner_company text,
  entries integer not null default 0, entrant_ids jsonb, drawn_at timestamptz not null default now(),
  status text not null default 'drawn', notes text, void_reason text, practice boolean not null default false);
create index if not exists og_draws_month on og_draws(month);
alter table og_draws add column if not exists skill_q text;
alter table og_draws add column if not exists skill_a integer;
alter table og_draws add column if not exists claim_opened_at timestamptz;
alter table og_draws add column if not exists claim_at timestamptz;
alter table og_draws add column if not exists claim jsonb;
create table if not exists og_thanks (
  id bigserial primary key, created_at timestamptz not null default now(), month text not null, person_id bigint, lead_id bigint,
  name text, company text, what text not null, value numeric, status text not null default 'planned', notes text, by_name text);
create index if not exists og_thanks_person on og_thanks(person_id);
create table if not exists og_questions (
  id bigserial primary key, created_at timestamptz not null default now(), vid text, sid text, slide text, version text, ref text,
  name text, email text, company text, question text not null, status text not null default 'open', notes text, answered_at timestamptz, internal boolean not null default false);
create index if not exists og_questions_created on og_questions(created_at);
alter table og_questions add column if not exists kind text not null default 'question';
alter table og_questions add column if not exists data jsonb;
create table if not exists og_admins (
  id bigserial primary key, email text unique not null, name text, pw_hash text not null, created_at timestamptz not null default now(),
  last_login timestamptz, disabled boolean not null default false, must_change boolean not null default true);
create table if not exists og_people (
  id bigserial primary key, name text, email text, company text, title text, phone text, kind text, stage text not null default 'new',
  tags text[] not null default '{}', next_step text, next_date date, owner text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table if not exists og_person_emails (email text primary key, person_id bigint not null);
create index if not exists og_person_emails_p on og_person_emails(person_id);
create table if not exists og_notes (id bigserial primary key, person_id bigint not null, ts timestamptz not null default now(), kind text not null default 'note', body text not null);
create index if not exists og_notes_p on og_notes(person_id);
alter table og_notes add column if not exists author text;
alter table og_leads add column if not exists person_id bigint;
alter table og_recipients add column if not exists person_id bigint;
alter table og_questions add column if not exists person_id bigint;
alter table og_people add column if not exists edited boolean not null default false;
alter table og_people add column if not exists clients text[] not null default '{}';
alter table og_people add column if not exists clients_seeded boolean not null default false;
alter table og_people add column if not exists unsubscribed_at timestamptz;
alter table og_people add column if not exists consent_basis text;
alter table og_people add column if not exists consent_source text;
alter table og_people add column if not exists consent_date date;
create index if not exists og_leads_person on og_leads(person_id);
create index if not exists og_recipients_person on og_recipients(person_id);
insert into og_versions (slug, agency, agency_short) select 'talon', 'Talon Canada', 'Talon' where not exists (select 1 from og_versions);
`;
export const BACKFILL = `
with src as (
  select lower(email) em, name, company, created_at from og_leads where email is not null and person_id is null
  union all select lower(email), name, company, created_at from og_recipients where email is not null and person_id is null
  union all select lower(email), name, company, created_at from og_questions where email is not null and person_id is null),
first as (select distinct on (em) em, name, company, created_at from src where em not in (select email from og_person_emails) order by em, created_at),
ins as (insert into og_people (name, email, company, created_at) select name, em, company, created_at from first returning id, email)
insert into og_person_emails (email, person_id) select email, id from ins on conflict do nothing;
update og_leads l set person_id = e.person_id from og_person_emails e where l.person_id is null and lower(l.email) = e.email;
update og_recipients r set person_id = e.person_id from og_person_emails e where r.person_id is null and lower(r.email) = e.email;
update og_questions q set person_id = e.person_id from og_person_emails e where q.person_id is null and lower(q.email) = e.email;
-- once per person: brands named at sign-up seed their client list (later edits are never undone)
update og_people p set clients = p.clients || coalesce(array(
    select z.c from (select distinct on (lower(trim(l.client))) trim(l.client) c, l.created_at from og_leads l
      where l.person_id = p.id and nullif(trim(l.client), '') is not null order by lower(trim(l.client)), l.created_at) z
    where not exists (select 1 from unnest(p.clients) x where lower(x) = lower(z.c)) order by z.created_at), '{}'),
  clients_seeded = true
  where not p.clients_seeded;
do $$ declare r record; pid bigint; begin
  for r in select token, name, company, created_at from og_recipients where person_id is null and email is null loop
    insert into og_people (name, company, created_at) values (r.name, r.company, r.created_at) returning id into pid;
    update og_recipients set person_id = pid where token = r.token;
  end loop; end $$;
`;
export async function db() {
  const p = getPool();
  if (!p) return null;
  if (!ready) ready = p.query(SCHEMA).then(() => p.query(BACKFILL)).catch(e => { ready = null; throw e; });
  await ready;
  return p;
}
