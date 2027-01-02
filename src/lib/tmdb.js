import { cachedJson } from "@/lib/cache";
const IMG_BASE = "https://image.tmdb.org/t/p";

const isAbsolute = (p) => /^https?:\/\//i.test(p);

export function imageUrl(path, size = "w500") {
  if (!path) return null;
  if (isAbsolute(path)) return path;
  return `${IMG_BASE}/${size}${path}`;
}

export function backdropUrl(path, size = "original") {
  if (!path) return null;
  if (isAbsolute(path)) return path;
  return `${IMG_BASE}/${size}${path}`;
}

// Use VITE_API_URL if set (Railway), otherwise fall back to same-origin /api (Vercel)
const API_BASE = (import.meta.env.VITE_API_URL || "/api").replace(/\/+$/, "");

export async function tmdb(path, params = {}) {
  const isExternal = /^https?:\/\//i.test(API_BASE);
  const body = isExternal
    ? JSON.stringify({ path, params }) // Railway format
    : JSON.stringify({ path, ...params }); // Vercel api/tmdb.js flat format

  const res = await cachedJson(
    `${API_BASE}/tmdb`,
    { method: "POST", headers: { "Content-Type": "application/json" }, body },
    15 * 60 * 1000
  );

  if (!res || res.error) {
    throw new Error((res && res.error) || "Request failed");
  }
  // Support both { data: ... } (Railway) and raw TMDB JSON (Vercel)
  return res.data !== undefined ? res.data : res;
}

export async function tmdbTrending(window = "week") {
  return tmdb(`trending/all/${window}`);
}

export async function tmdbPopular(type = "movie", page = 1) {
  return tmdb(`${type}/popular`, { page });
}

export async function tmdbTopRated(type = "movie", page = 1) {
  return tmdb(`${type}/top_rated`, { page });
}

export async function tmdbByGenre(type, genreId, page = 1) {
  return tmdb(`discover/${type}`, { with_genres: genreId, sort_by: "popularity.desc", page });
}

export async function tmdbGenres(type = "movie") {
  return tmdb(`genre/${type}/list`);
}

export async function tmdbSearch(query, page = 1) {
  return tmdb("search/multi", { query, page, include_adult: false });
}

export async function tmdbDetails(type, id) {
  const append = type === "movie" ? "videos,similar,credits,release_dates" : "videos,similar,credits";
  return tmdb(`${type}/${id}`, { append_to_response: append });
}

export async function tmdbSeason(tvId, seasonNumber) {
  return tmdb(`tv/${tvId}/season/${seasonNumber}`);
}