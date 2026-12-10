/* shared date-range and internal-traffic filters for admin queries */
export function filters(req) {
  const u = new URL(req.url, 'http://x');
  let days = parseInt(u.searchParams.get('days') || '30', 10);
  if (![1, 7, 30, 90, 365, 0].includes(days)) days = 30;
  const internal = u.searchParams.get('internal') === '1';
  /* $1 = cutoff timestamp, $2 = include internal */
  const cutoff = days ? new Date(Date.now() - days * 864e5) : new Date(0);
  return { days, internal, params: [cutoff, internal], u };
}
export const SESS = `s.started_at >= $1 and ($2 or not s.internal)`;
