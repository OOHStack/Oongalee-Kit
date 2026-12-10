import { db } from '../_lib/db.mjs';
import { send, requireAdmin } from '../_lib/http.mjs';
import { filters, SESS } from '../_lib/filters.mjs';
import { PEOPLE_STATS, PEOPLE_SELECT, PEOPLE_JOINS } from '../_lib/person.mjs';
export default async function handler(req, res) {
  const ADM = await requireAdmin(req);
  if (!ADM) return send(res, 401, { ok: false, error: 'Sign in required.' });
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
    const leads = await q(`with ${PEOPLE_STATS},
      ev as (select ps.pid, count(distinct e.slide) filter (where e.name='slide_view')::int slides, count(*) filter (where e.name like 'planner_%')::int planner_events
        from ps join og_events e on e.sid = ps.sid group by ps.pid)
      select ${PEOPLE_SELECT}, coalesce(ev.slides,0) slides, coalesce(ev.planner_events,0) planner_events,
        coalesce(sa.visits,0) sessions, coalesce(sa.ms,0) total_ms, sa.last_active last_seen, coalesce(la.consent,false) consent_contact, coalesce(la.draw,false) draw_entry,
        (select max(id) from og_leads where person_id = p.id) lead_id
      from og_people p ${PEOPLE_JOINS} left join ev on ev.pid = p.id
      where la.signed_up is not null and (la.signed_up >= $1 or sa.last_active >= $1)
      order by coalesce(sa.last_active, la.signed_up) desc nulls last limit 500`, [P[0]]);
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
