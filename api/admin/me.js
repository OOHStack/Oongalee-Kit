import { send, isAdmin } from '../_lib/http.js';
import { dbUrl } from '../_lib/db.js';
export default function handler(req, res) { return send(res, 200, { ok: true, admin: isAdmin(req), db: !!dbUrl(), configured: !!(process.env.ADMIN_PASSWORD && process.env.ADMIN_SESSION_SECRET) }); }
