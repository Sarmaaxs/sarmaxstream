const DEVICE_COOKIE = "sx_device_id";
const HISTORY_KEY = "sx_watch_history_v1";
const WATCHLIST_KEY = "sx_watchlist_v1";
const GENRE_SCORES_KEY = "sx_genre_scores_v1";
const MAX_HISTORY = 30;
const MAX_WATCHLIST = 100;

function readCookie(name) {
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

function writeCookie(name, value, days = 365) {
  const maxAge = days * 24 * 60 * 60;
  document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=${maxAge}; SameSite=Lax`;
}

// Persistent anonymous device ID stored in both cookie and localStorage
export function getDeviceId() {
  try {
    let id = readCookie(DEVICE_COOKIE) || localStorage.getItem(DEVICE_COOKIE);
    if (!id) {
      id = `sx_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    }
    writeCookie(DEVICE_COOKIE, id, 365);
    localStorage.setItem(DEVICE_COOKIE, id);
    return id;
  } catch {
    return "sx_local";
  }
}

export function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

export function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or blocked */
  }
}

// Extract TMDB genre IDs whether passed as item.genre_ids ([28, 12]) or item.genres ([{ id: 28 }])
function extractGenreIds(item) {
  if (Array.isArray(item?.genre_ids) && item.genre_ids.length) {
    return item.genre_ids.map(Number).filter(Boolean);
  }
  if (Array.isArray(item?.genres) && item.genres.length) {
    return item.genres.map((g) => Number(g?.id ?? g)).filter(Boolean);
  }
  return [];
}

export function bumpGenreScores(item, weight = 1) {
  const ids = extractGenreIds(item);
  if (!ids.length) return;
  const scores = readJson(GENRE_SCORES_KEY, {});
  const mediaType = item.media_type === "tv" ? "tv" : "movie";
  for (const id of ids) {
    const key = `${mediaType}:${id}`;
    scores[key] = (Number(scores[key]) || 0) + weight;
  }
  writeJson(GENRE_SCORES_KEY, scores);
}

// Returns top genres sorted by score, e.g. [{ type: "movie", id: 28, score: 5 }]
export function getTopGenres(limit = 3) {
  const scores = readJson(GENRE_SCORES_KEY, {});
  return Object.entries(scores)
    .map(([key, score]) => {
      const [type, id] = key.split(":");
      return { type, id: Number(id), score: Number(score) || 0 };
    })
    .filter((g) => g.id > 0 && g.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

export { HISTORY_KEY, WATCHLIST_KEY, MAX_HISTORY, MAX_WATCHLIST };