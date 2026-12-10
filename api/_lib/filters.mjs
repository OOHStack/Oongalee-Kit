/* shared date-range and internal-traffic filters for admin queries */
export function filters(req) {
  const u = new URL(req.url, 'http://x');
  let days = parseInt(u.searchParams.get('days') || '30', 10);
  if (![1, 7, 30, 90, 365, 0].includes(days)) days = 30;
  const internal = u.searchParams.get('internal') === '1';
  const v = u.searchParams.get('v');
  const version = v === '_generic' ? '' : (/^[a-z0-9-]{1,40}$/.test(v || '') ? v : null);
  /* $1 = cutoff timestamp, $2 = include internal */
  const cutoff = days ? new Date(Date.now() - days * 864e5) : new Date(0);
  return { days, internal, version, params: [cutoff, internal, version], u };
}
export const SESS = `s.started_at >= $1 and ($2 or not s.internal) and ($3::text is null or coalesce(s.version,'') = $3)`;
