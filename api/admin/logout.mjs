import { send } from '../_lib/http.mjs';
export default function handler(req, res) {
  res.setHeader('Set-Cookie', 'og_admin=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0');
  return send(res, 200, { ok: true });
}
