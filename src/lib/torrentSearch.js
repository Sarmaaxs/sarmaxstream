function pad2(n) {
  const num = Number(n);
  return num > 0 ? String(num).padStart(2, "0") : null;
}

function normalizeQueries({ title, year, mediaType = "movie", season, episode }) {
  const cleanTitle = String(title || "").trim();
  const withoutSubtitle = cleanTitle.replace(/[:–—-].*$/, "").trim();
  const titles = Array.from(
    new Set([cleanTitle, withoutSubtitle].filter(Boolean))
  );
  const queries = new Set();

  if (mediaType === "tv") {
    const sPad = pad2(season);
    const ePad = pad2(episode);
    const sNum = Number(season) > 0 ? Number(season) : null;

    for (const t of titles) {
      if (sPad && ePad) {
        queries.add(`${t} S${sPad}E${ePad}`);
        queries.add(`${t} ${sPad}x${ePad}`);
      }
      if (sPad) {
        queries.add(`${t} Season ${sPad}`);
      }
      if (sNum) {
        queries.add(`${t} Season ${sNum}`);
      }
      queries.add(t);
    }
    return Array.from(queries);
  }

  for (const t of titles) {
    if (year) queries.add(`${t} ${year}`);
    queries.add(t);
  }

  return Array.from(queries);
}

async function fetchJsonSafe(url, timeoutMs = 8000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function findBestTorrents({
  title,
  year,
  mediaType = "movie",
  season = null,
  episode = null,
  apiBaseUrl = "",
}) {
  const queries = normalizeQueries({ title, year, mediaType, season, episode });
  const candidates = [];
  const apibayCat = mediaType === "tv" ? "500" : "200";

  for (const q of queries) {
    const enc = encodeURIComponent(q);

    if (apiBaseUrl) {
      const base = apiBaseUrl.replace(/\/+$/, "");
      const params = new URLSearchParams({
        q,
        type: mediaType,
        ...(year ? { year: String(year) } : {}),
        ...(season ? { season: String(season) } : {}),
        ...(episode ? { episode: String(episode) } : {}),
      });
      const custom = await fetchJsonSafe(`${base}/torrents?${params.toString()}`);
      if (Array.isArray(custom?.results)) {
        candidates.push(...custom.results);
      }
    }

    const requests = [
      fetchJsonSafe(`https://apibay.org/q.php?q=${enc}&cat=${apibayCat}`),
    ];

    if (mediaType !== "tv") {
      requests.push(
        fetchJsonSafe(`https://yts.mx/api/v2/list_movies.json?query_term=${enc}&limit=10`)
      );
    }

    const [apibay, yts] = await Promise.all(requests);

    if (Array.isArray(apibay)) {
      for (const item of apibay) {
        if (
          !item.info_hash ||
          item.info_hash === "0000000000000000000000000000000000000000"
        ) {
          continue;
        }
        const hash = item.info_hash.toLowerCase();
        candidates.push({
          title: item.name,
          hash,
          magnet: `magnet:?xt=urn:btih:${hash}&dn=${encodeURIComponent(item.name)}`,
          seeds: Number(item.seeders || 0),
          sizeBytes: Number(item.size || 0),
          source: "apibay",
        });
      }
    }

    if (mediaType !== "tv") {
      for (const m of yts?.data?.movies || []) {
        for (const t of m.torrents || []) {
          if (!t.hash) continue;
          candidates.push({
            title: `${m.title_long || m.title} [${t.quality}]`,
            hash: t.hash.toLowerCase(),
            magnet: `magnet:?xt=urn:btih:${t.hash.toLowerCase()}&dn=${encodeURIComponent(m.title_long || m.title)}`,
            seeds: Number(t.seeds || 0),
            sizeBytes: Number(t.size_bytes || 0),
            source: "yts",
          });
        }
      }
    }

    if (candidates.length > 0) break;
  }

  const byHash = new Map();
  for (const item of candidates) {
    const prev = byHash.get(item.hash);
    if (!prev || item.seeds > prev.seeds) {
      byHash.set(item.hash, item);
    }
  }

  return Array.from(byHash.values()).sort((a, b) => b.seeds - a.seeds);
}