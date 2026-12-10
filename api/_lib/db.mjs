/* Postgres access. Uses DATABASE_URL (Neon via the Vercel integration) or POSTGRES_URL. */
import pg from 'pg';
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
create table if not exists og_questions (
  id bigserial primary key, created_at timestamptz not null default now(), vid text, sid text, slide text, version text, ref text,
  name text, email text, company text, question text not null, status text not null default 'open', notes text, answered_at timestamptz, internal boolean not null default false);
create index if not exists og_questions_created on og_questions(created_at);
insert into og_versions (slug, agency, agency_short) select 'talon', 'Talon Canada', 'Talon' where not exists (select 1 from og_versions);
`;
export async function db() {
  const p = getPool();
  if (!p) return null;
  if (!ready) ready = p.query(SCHEMA).catch(e => { ready = null; throw e; });
  await ready;
  return p;
}
