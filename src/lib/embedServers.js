const DEFAULT_VIDCORE_BASE =
  import.meta.env.VITE_VIDCORE_BASE_URL || "https://vidcore.io";
const DEFAULT_VIDLINK_BASE =
  import.meta.env.VITE_VIDLINK_BASE_URL || "https://vidlink.pro";

function cleanHex(value) {
  if (!value) return "";
  return String(value).replace(/^#/, "").trim();
}

export function buildVidCoreUrl({
  mediaType,
  tmdbId,
  season,
  episode,
  autoplay = false,
  startAt = 0,
  title,
  poster,
  themeColor = "10b981",
  lang,
  baseUrl = DEFAULT_VIDCORE_BASE,
}) {
  const root = String(baseUrl).replace(/\/+$/, "");
  const path =
    mediaType === "tv"
      ? `/embed/tv/${encodeURIComponent(tmdbId)}/${Number(season || 1)}/${Number(episode || 1)}`
      : `/embed/movie/${encodeURIComponent(tmdbId)}`;

  const params = new URLSearchParams();
  if (autoplay) params.set("autoplay", "true");
  if (Number(startAt) > 0) params.set("startAt", String(Math.floor(Number(startAt))));
  if (title) params.set("title", title);
  if (poster) params.set("poster", poster);
  if (lang) params.set("lang", lang);

  const hex = cleanHex(themeColor);
  if (hex) {
    params.set("theme", hex);
    params.set("color", hex);
  }

  const qs = params.toString();
  return qs ? `${root}${path}?${qs}` : `${root}${path}`;
}

export function buildVidLinkUrl({
  mediaType,
  tmdbId,
  season,
  episode,
  autoplay = false,
  startAt = 0,
  primaryColor = "10b981",
  baseUrl = DEFAULT_VIDLINK_BASE,
}) {
  const root = String(baseUrl).replace(/\/+$/, "");
  const path =
    mediaType === "tv"
      ? `/tv/${encodeURIComponent(tmdbId)}/${Number(season || 1)}/${Number(episode || 1)}`
      : `/movie/${encodeURIComponent(tmdbId)}`;

  const params = new URLSearchParams();
  params.set("autoplay", autoplay ? "true" : "false");
  if (Number(startAt) > 0) params.set("startAt", String(Math.floor(Number(startAt))));

  const hex = cleanHex(primaryColor);
  if (hex) params.set("primaryColor", hex);

  return `${root}${path}?${params.toString()}`;
}

export function getEmbedServers({
  mediaType,
  tmdbId,
  season,
  episode,
  autoplay = true,
  startAt = 0,
  title,
  poster,
  themeColor = "10b981",
  lang,
  server4Url = "",
}) {
  const servers = [
    {
      id: "vidcore",
      label: "Server 1 (VidCore)",
      kind: "iframe",
      url: buildVidCoreUrl({
        mediaType,
        tmdbId,
        season,
        episode,
        autoplay,
        startAt,
        title,
        poster,
        themeColor,
        lang,
      }),
    },
    {
      id: "vidlink",
      label: "Server 2 (VidLink)",
      kind: "iframe",
      url: buildVidLinkUrl({
        mediaType,
        tmdbId,
        season,
        episode,
        autoplay,
        startAt,
        primaryColor: themeColor,
      }),
    },
  ];

  if (server4Url) {
    servers.push({
      id: "server4",
      label: "Server 4 (Local Stream)",
      kind: "video",
      url: server4Url,
    });
  }

  return servers;
}