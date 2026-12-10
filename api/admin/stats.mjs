import { db } from '../_lib/db.mjs';
import { send, isAdmin } from '../_lib/http.mjs';
import { filters, SESS } from '../_lib/filters.mjs';
export default async function handler(req, res) {
  if (!isAdmin(req)) return send(res, 401, { ok: false, error: 'Sign in required.' });
  const pool = await db().catch(e => { console.error(e.message); return null; });
  if (!pool) return send(res, 503, { ok: false, error: 'The analytics database is not connected yet.' });
  const f = filters(req), P = f.params;
  const q = (sql, p = P) => pool.query(sql, p).then(r => r.rows);
  const S = `select s.* from og_sessions s where ${SESS}`;
  const E = `select e.* from og_events e join og_sessions s on s.sid = e.sid where ${SESS}`;
  try {
    const [k] = await q(`with ss as (${S}), ev as (${E}),
      per as (select sid, count(distinct slide) filter (where name='slide_view') slides from ev group by sid)
      select (select count(distinct vid) from ss)::int visitors, (select count(*) from ss)::int sessions,
        (select coalesce(avg(duration_ms),0) from ss)::float avg_ms,
        (select coalesce(percentile_cont(.5) within group (order by duration_ms),0) from ss)::float median_ms,
        (select count(distinct sid) from ev where name='slide_view' and slide='close')::int completed,
        (select count(*) from (select vid from ss group by vid having count(*)>1) r)::int returning_visitors,
        (select count(distinct sid) from ev where name like 'planner_%')::int planner_sessions,
        (select coalesce(avg(slides),0) from per)::float avg_slides,
        (select count(*) from og_leads l where l.created_at >= $1)::int leads,
        (select count(*) from og_leads l where l.created_at >= $1 and l.draw_entry)::int draw_entries,
        (select count(*) from ev where name='click')::int clicks`);
    const daily = await q(`select to_char(date_trunc('day', s.started_at at time zone 'America/Toronto'),'YYYY-MM-DD') d, count(*)::int sessions, count(distinct s.vid)::int visitors
      from og_sessions s where ${SESS} group by 1 order by 1`);
    const slides = await q(`with ev as (${E}), last as (
        select distinct on (sid) sid, slide from ev where name='slide_view' order by sid, ts desc)
      select e.slide, min(e.idx)::int idx, count(distinct e.sid) filter (where e.name='slide_view')::int reached,
        count(*) filter (where e.name='slide_view')::int views,
        coalesce(avg(e.num) filter (where e.name='slide_dwell'),0)::float avg_dwell,
        coalesce(sum(e.num) filter (where e.name='slide_dwell'),0)::float total_dwell,
        count(*) filter (where e.name='click')::int clicks,
        (select count(*) from last where last.slide=e.slide)::int exits
      from ev e where e.slide is not null group by e.slide order by idx nulls last`);
    const clicks = await q(`with ev as (${E}) select slide, label, count(*)::int n, count(distinct sid)::int sessions from ev where name='click' and label is not null group by 1,2 order by n desc limit 60`);
    const planner = await q(`with ev as (${E}) select name, label, value, count(*)::int n, count(distinct sid)::int sessions from ev where name like 'planner_%' group by 1,2,3 order by n desc limit 80`);
    const eventsByName = await q(`with ev as (${E}) select name, count(*)::int n, count(distinct sid)::int sessions from ev group by 1 order by n desc`);
    const src = col => q(`select coalesce(${col},'(none)') k, count(*)::int n, count(distinct vid)::int visitors from og_sessions s where ${SESS} group by 1 order by n desc limit 20`);
    const [refs, utm, referrers, devices, browsers, oss, countries, regions] = await Promise.all([
      src('ref'), src(`utm_source || coalesce(' / '||utm_medium,'') || coalesce(' / '||utm_campaign,'')`), src('referrer_host'), src('device'), src('browser'), src('os'), src('country'), src(`region || coalesce(', '||country,'')`)]);
    const when = await q(`select extract(dow from s.started_at at time zone 'America/Toronto')::int dow, extract(hour from s.started_at at time zone 'America/Toronto')::int h, count(*)::int n
      from og_sessions s where ${SESS} group by 1,2`);
    const leads = await q(`with g as (
        select lower(email) em, max(id) id, array_agg(vid) vids, bool_or(consent_contact) consent_contact, bool_or(draw_entry) draw_entry,
          min(created_at) created_at, count(*)::int devices_registered from og_leads where email is not null group by lower(email)),
      t as (select array_agg(token) toks, lower(email) em from og_recipients where email is not null group by lower(email))
      select l.id, l.name, l.email, l.company, l.client, g.consent_contact, g.draw_entry, l.ref, g.created_at, g.devices_registered,
        (select count(*) from og_sessions s where (s.vid = any(g.vids) or s.ref = any(coalesce(t.toks,'{}'))) and not s.internal)::int sessions,
        (select count(distinct s.vid) from og_sessions s where (s.vid = any(g.vids) or s.ref = any(coalesce(t.toks,'{}'))) and not s.internal)::int devices,
        (select coalesce(sum(duration_ms),0) from og_sessions s where (s.vid = any(g.vids) or s.ref = any(coalesce(t.toks,'{}'))) and not s.internal)::float total_ms,
        (select max(last_at) from og_sessions s where (s.vid = any(g.vids) or s.ref = any(coalesce(t.toks,'{}'))) and not s.internal) last_seen,
        (select count(*) from og_sessions s where (s.vid = any(g.vids) or s.ref = any(coalesce(t.toks,'{}'))) and not s.internal and s.started_at > g.created_at)::int return_visits,
        (select count(distinct e.slide) from og_events e join og_sessions s on s.sid=e.sid where (s.vid = any(g.vids) or s.ref = any(coalesce(t.toks,'{}'))) and e.name='slide_view')::int slides,
        (select count(*) from og_events e join og_sessions s on s.sid=e.sid where (s.vid = any(g.vids) or s.ref = any(coalesce(t.toks,'{}'))) and e.name like 'planner_%')::int planner_events
      from g join og_leads l on l.id = g.id left join t on t.em = g.em
      where g.created_at >= $1 or exists (select 1 from og_sessions s where (s.vid = any(g.vids) or s.ref = any(coalesce(t.toks,'{}'))) and s.last_at >= $1)
      order by last_seen desc nulls last limit 500`, [P[0]]);
    const searches = await q(`with ev as (${E}) select label q, count(*)::int n, count(distinct sid)::int sessions, min(num)::int results,
      (select count(*) from ev x where x.name='search_select' and x.label=ev.label)::int opened
      from ev where name='search' and label is not null group by label order by n desc limit 60`);
    const errors = await q(`with ev as (${E}) select label, value, count(*)::int n, max(ts) last from ev where name='js_error' group by 1,2 order by n desc limit 20`);
    const recent = await q(`select s.sid, s.vid, s.started_at, s.duration_ms, s.device, s.country, s.region, s.city, s.ref, s.referrer_host, s.max_index, l.name, l.company
      from og_sessions s left join og_leads l on l.vid = s.vid where ${SESS} order by s.started_at desc limit 50`);
    return send(res, 200, { ok: true, days: f.days, internal: f.internal, kpis: k, daily, slides, clicks, planner, eventsByName,
      sources: { refs, utm, referrers }, tech: { devices, browsers, oss }, geo: { countries, regions }, when, leads, errors, recent, searches });
  } catch (e) { console.error('stats', e); return send(res, 500, { ok: false, error: 'Query failed.' }); }
}
