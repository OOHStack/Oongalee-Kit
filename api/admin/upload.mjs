/* Client uploads to Vercel Blob: the browser sends the file straight to storage with a short-lived token issued here. */
import { handleUpload } from '@vercel/blob/client';
import { send, readJson, requireAdmin } from '../_lib/http.mjs';
export default async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { ok: false });
  if (!process.env.BLOB_READ_WRITE_TOKEN) return send(res, 503, { ok: false, error: 'File storage is not connected.' });
  let body; try { body = await readJson(req, 16 * 1024); } catch { return send(res, 400, { ok: false }); }
  try {
    const out = await handleUpload({
      body, request: req,
      onBeforeGenerateToken: async (pathname) => {
        if (!(await requireAdmin(req))) throw new Error('Sign in required.');
        if (!/^creative\/[a-z0-9-]+\/[a-z0-9-]+\.[a-z0-9]+$/i.test(pathname)) throw new Error('Bad file name.');
        return { allowedContentTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/webm'], maximumSizeInBytes: 60 * 1024 * 1024, addRandomSuffix: true };
      },
      onUploadCompleted: async () => {}
    });
    return send(res, 200, out);
  } catch (e) { return send(res, 400, { ok: false, error: e.message }); }
}
