import {
  getDeviceId,
  readJson,
  writeJson,
  bumpGenreScores,
  HISTORY_KEY,
  WATCHLIST_KEY,
  MAX_HISTORY,
  MAX_WATCHLIST,
} from "@/lib/deviceMemory";

export async function currentUser() {
  return { id: getDeviceId(), local: true };
}

export function normalizeMedia(item) {
  const mediaType = item.media_type || (item.first_air_date ? "tv" : "movie");
  const genreIds = Array.isArray(item.genre_ids)
    ? item.genre_ids
    : Array.isArray(item.genres)
    ? item.genres.map((g) => g?.id ?? g).filter(Boolean)
    : [];

  return {
    id: String(item.tmdb_id || item.id),
    tmdb_id: String(item.tmdb_id || item.id),
    media_type: mediaType,
    title: item.title || item.name || "Untitled",
    poster_path: item.poster_path || "",
    backdrop_path: item.backdrop_path || "",
    overview: item.overview || "",
    release_year: (item.release_date || item.first_air_date || "").slice(0, 4),
    rating: item.vote_average ? Math.round(item.vote_average * 10) / 10 : null,
    genre_ids: genreIds,
    updated_at: new Date().toISOString(),
  };
}

export async function getWatchlist() {
  getDeviceId();
  return readJson(WATCHLIST_KEY, []);
}

export async function findWatchlistItem(tmdb_id, media_type) {
  const list = readJson(WATCHLIST_KEY, []);
  return (
    list.find(
      (i) => String(i.tmdb_id) === String(tmdb_id) && i.media_type === media_type
    ) || null
  );
}

export async function toggleWatchlist(item) {
  const media = normalizeMedia(item);
  const list = readJson(WATCHLIST_KEY, []);
  const idx = list.findIndex(
    (i) => i.tmdb_id === media.tmdb_id && i.media_type === media.media_type
  );

  if (idx >= 0) {
    list.splice(idx, 1);
    writeJson(WATCHLIST_KEY, list);
    return { saved: false };
  }

  const next = [media, ...list].slice(0, MAX_WATCHLIST);
  writeJson(WATCHLIST_KEY, next);
  bumpGenreScores({ ...media, genre_ids: media.genre_ids }, 2);
  return { saved: true };
}

export async function getContinueWatching() {
  getDeviceId();
  return readJson(HISTORY_KEY, []);
}

export async function recordContinueWatching(item, extra = {}) {
  const media = normalizeMedia(item);
  const history = readJson(HISTORY_KEY, []);
  const filtered = history.filter(
    (i) => !(i.tmdb_id === media.tmdb_id && i.media_type === media.media_type)
  );

  const entry = {
    ...media,
    season: extra.season ?? null,
    episode: extra.episode ?? null,
    position: extra.position ?? 0,
    duration: extra.duration ?? 0,
    updated_at: new Date().toISOString(),
  };

  writeJson(HISTORY_KEY, [entry, ...filtered].slice(0, MAX_HISTORY));
  // Watching counts more strongly than saving in the recommendation engine
  bumpGenreScores({ ...media, genre_ids: media.genre_ids }, 3);
}

export async function removeContinueWatching(id) {
  const history = readJson(HISTORY_KEY, []);
  writeJson(
    HISTORY_KEY,
    history.filter((i) => String(i.id) !== String(id) && String(i.tmdb_id) !== String(id))
  );
}