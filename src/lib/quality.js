const HD_WINDOW_DAYS = 60; // fallback estimate when exact TMDB digital date isn't loaded

function formatShortDate(dateStr) {
  if (!dateStr) return null;
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function getExactDigitalDate(item) {
  // Optional direct override from your own API/database
  if (item.hd_release_date) return item.hd_release_date;

  const groups = item.release_dates?.results;
  if (!Array.isArray(groups)) return null;

  // Prefer US digital/physical dates, otherwise take the earliest worldwide type 4/5 date
  const ordered = [
    ...groups.filter((g) => g.iso_3166_1 === "US"),
    ...groups.filter((g) => g.iso_3166_1 !== "US"),
  ];

  let earliest = null;
  for (const g of ordered) {
    for (const r of g.release_dates || []) {
      if (r.type === 4 || r.type === 5) {
        const d = r.release_date?.slice(0, 10);
        if (d && (!earliest || d < earliest)) earliest = d;
      }
    }
    if (g.iso_3166_1 === "US" && earliest) return earliest;
  }
  return earliest;
}

/**
 * Returns { label: "HD" | "CAM" | "SOON", hdDate: string | null, isEstimate: boolean } or null
 */
export function getQualityInfo(item, type = "movie") {
  if (!item) return null;

  // TV shows and anime normally air directly in HD
  if (type === "tv" || type === "anime") {
    return { label: "HD", hdDate: null, isEstimate: false };
  }

  // Optional direct override from your own backend
  if (item.quality) {
    return {
      label: String(item.quality).toUpperCase(),
      hdDate: formatShortDate(item.hd_release_date),
      isEstimate: false,
    };
  }

  const now = new Date();
  now.setHours(0, 0, 0, 0);

  const exactDigital = getExactDigitalDate(item);
  if (exactDigital) {
    const digDate = new Date(exactDigital);
    if (digDate <= now) return { label: "HD", hdDate: null, isEstimate: false };
    const theatrical = item.release_date ? new Date(item.release_date) : null;
    if (theatrical && theatrical > now) {
      return { label: "SOON", hdDate: formatShortDate(exactDigital), isEstimate: false };
    }
    return { label: "CAM", hdDate: formatShortDate(exactDigital), isEstimate: false };
  }

  // Fallback for list cards (no extra API call required)
  const releaseStr = item.release_date || item.first_air_date;
  if (!releaseStr) return null;

  const releaseDate = new Date(releaseStr);
  if (Number.isNaN(releaseDate.getTime())) return null;

  if (releaseDate > now) {
    return { label: "SOON", hdDate: null, isEstimate: true };
  }

  const daysSince = Math.floor((now - releaseDate) / (1000 * 60 * 60 * 24));
  if (daysSince >= HD_WINDOW_DAYS) {
    return { label: "HD", hdDate: null, isEstimate: true };
  }

  const estHd = new Date(releaseDate);
  estHd.setDate(estHd.getDate() + HD_WINDOW_DAYS);
  return { label: "CAM", hdDate: formatShortDate(estHd.toISOString()), isEstimate: true };
}