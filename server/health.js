// server/health.js — private health check. Served at /api/health through a rewrite to /api/events?__h=1
// (see vercel.json) so it does not count as its own serverless function on the Hobby plan.
// Shows which env vars exist (never their values) and live-tests each music source.
import { rateLimit } from './guard.js';
import { searchAudius, searchJamendo } from './free.js';

export default async function handler(req, res) {
  // Private: set HEALTH_KEY in Vercel, then open /api/health?key=YOURKEY. Without it this page does not exist.
  const hk = process.env.HEALTH_KEY;
  if (!hk || (req.query && req.query.key) !== hk) return res.status(404).json({ error: 'Not found' });
  if (!(await rateLimit(req, res, { name: 'health', max: 10, windowMs: 60 * 1000 }))) return undefined;
  const env = {
    AUDIUS_API_KEY: !!process.env.AUDIUS_API_KEY,
    JAMENDO_CLIENT_ID: !!process.env.JAMENDO_CLIENT_ID,
    YOUTUBE_API_KEY: !!process.env.YOUTUBE_API_KEY,
  };
  const q = 'love';
  const [a, j] = await Promise.all([
    searchAudius(q, 5).catch((e) => ({ items: [], why: e.message })),
    searchJamendo(q, 5).catch((e) => ({ items: [], why: e.message })),
  ]);
  let youtube = 'no YOUTUBE_API_KEY';
  if (process.env.YOUTUBE_API_KEY) {
    try {
      const r = await fetch(`https://www.googleapis.com/youtube/v3/videos?part=id&id=dQw4w9WgXcQ&key=${process.env.YOUTUBE_API_KEY}`);
      const d = await r.json();
      youtube = r.ok ? 'ok' : `HTTP ${r.status}: ${(d.error && d.error.message) || 'error'}`;
    } catch (e) { youtube = 'network error'; }
  }
  // Can an Audius song actually be streamed? Test the first result.
  let audiusStream = 'no Audius track to test';
  if (a.items[0]) {
    const id = a.items[0].videoId.replace('aud_', '');
    try {
      const key = process.env.AUDIUS_API_KEY;
      const r = await fetch(`https://api.audius.co/v1/tracks/${id}/stream?app_name=sarmaxstream${key ? `&api_key=${encodeURIComponent(key)}` : ''}`, { redirect: 'manual' });
      let loc = r.headers.get('location') || '';
      try { loc = new URL(loc).host; } catch {}
      audiusStream = `HTTP ${r.status}${loc ? ' -> ' + loc : ''}`;
    } catch (e) { audiusStream = `failed: ${e.message}`; }
  }
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json({
    audiusStream,
    env,
    audius: `${a.why} (${a.items.length} found)`,
    jamendo: `${j.why} (${j.items.length} found)`,
    youtube,
  });
}
