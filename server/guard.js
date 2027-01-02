// CORS: lets your own apps call the API from another origin.
// Returns true when the request was a preflight and has already been answered.
const ORIGINS = new Set([
  'https://sarmaxs.dpdns.org',
  'https://sarmaxstreams.vercel.app',
  'https://localhost',
  'capacitor://localhost',
  'http://localhost:5173',
]);

export function cors(req, res) {
  const origin = req.headers && req.headers.origin;
  res.setHeader('Vary', 'Origin');
  if (ORIGINS.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Max-Age', '86400');
  }
  if (req.method !== 'OPTIONS') return false;
  res.status(204).end();
  return true;
}
