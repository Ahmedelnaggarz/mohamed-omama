// Vercel serverless function: shared wishes wall stored in Upstash Redis (free).
// Needs env vars KV_REST_API_URL + KV_REST_API_TOKEN (added automatically when you
// connect an Upstash Redis database to the project from Vercel > Storage).
const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const KEY = 'mohamed-omama:wishes';

async function redis(cmd) {
  const r = await fetch(URL_, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(cmd),
  });
  if (!r.ok) throw new Error('redis ' + r.status);
  return (await r.json()).result;
}

const clean = (v, n) => String(v || '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, n);

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!URL_ || !TOKEN) return res.status(503).json({ error: 'storage not connected' });
  try {
    if (req.method === 'GET') {
      const list = await redis(['LRANGE', KEY, '0', '299']);
      return res.status(200).json({ wishes: (list || []).map(x => { try { return JSON.parse(x); } catch { return null; } }).filter(Boolean) });
    }
    if (req.method === 'POST') {
      let body = req.body;
      if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
      const name = clean(body && body.name, 40), wish = clean(body && body.wish, 300);
      if (!name || !wish) return res.status(400).json({ error: 'name and wish required' });
      // light anti-spam: max 5 wishes per IP per 10 minutes
      const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'x';
      const rk = 'mohamed-omama:rl:' + ip;
      const n = await redis(['INCR', rk]);
      if (n === 1) await redis(['EXPIRE', rk, '600']);
      if (n > 5) return res.status(429).json({ error: 'too many' });
      const item = { name, wish, ts: Date.now() };
      await redis(['LPUSH', KEY, JSON.stringify(item)]);
      await redis(['LTRIM', KEY, '0', '999']);
      return res.status(200).json({ wish: item });
    }
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).end();
  } catch (e) {
    return res.status(500).json({ error: 'server error' });
  }
};
