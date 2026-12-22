import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { pushBackHandler } from "@/lib/backStack";
import {
  ArrowLeft,
  Loader2,
  SkipBack,
  SkipForward,
  Star,
  Play,
  RefreshCw,
  Download,
} from "lucide-react";
import { useAutoServer } from "@/lib/useAutoServer";
import { recordContinueWatching } from "@/lib/library";
import { imageUrl } from "@/lib/tmdb";
import { isNative } from "@/lib/native";

const SERVER_KEY = "sarmaxstream:movie-server";
const VL =
  "primaryColor=e5484d&secondaryColor=a2a2a2&iconColor=ffffff&title=true&poster=true&autoplay=true";
const VC = "autoPlay=true&title=true&poster=true&theme=e5484d";
const VIDCORE_BASE =
  (typeof import.meta !== "undefined" && import.meta.env?.VITE_VIDCORE_URL) ||
  "https://vidcore.io";

const SERVERS = [
  {
    id: "vl1",
    label: "Server 1",
    url: (tv, id, s, e) =>
      tv
        ? `https://vidlink.pro/tv/${id}/${s}/${e}?${VL}&icons=vid&player=default&nextbutton=true`
        : `https://vidlink.pro/movie/${id}?${VL}&icons=vid&player=default`,
  },
  {
    id: "vl2",
    label: "Server 2",
    url: (tv, id, s, e) =>
      tv
        ? `https://vidlink.pro/tv/${id}/${s}/${e}?${VL}&player=jw&nextbutton=true`
        : `https://vidlink.pro/movie/${id}?${VL}&player=jw`,
  },
  {
    id: "vs1",
    label: "Server 3",
    url: (tv, id, s, e) =>
      tv
        ? `https://vidsrc.to/embed/tv/${id}/${s}/${e}`
        : `https://vidsrc.to/embed/movie/${id}`,
  },
  {
    id: "vs2",
    label: "Server 4",
    url: (tv, id, s, e) =>
      tv
        ? `https://vidsrc.xyz/embed/tv?tmdb=${id}&season=${s}&episode=${e}`
        : `https://vidsrc.xyz/embed/movie?tmdb=${id}`,
  },
  {
    id: "vc1",
    label: "Server 5",
    url: (tv, id, s, e) =>
      tv
        ? `${VIDCORE_BASE}/embed/tv/${id}/${s}/${e}?${VC}`
        : `${VIDCORE_BASE}/movie/${id}?${VC}`,
  },
];

const SERVER_IDS = SERVERS.map((x) => x.id);

export default function VideoPlayer({
  open,
  onClose,
  mediaType,
  tmdbId,
  title,
  poster,
  backdrop,
  season,
  episode,
  overview = "",
  year = "",
  rating = 0,
  similar = [],
  episodes = [],
  seasons = [],
  pageSeason,
  onSeasonChange,
  onEpisodeChange,
}) {
  const navigate = useNavigate();
  const tv = mediaType === "tv";
  const s = Number(season) > 0 ? Number(season) : 1;
  const e = Number(episode) > 0 ? Number(episode) : 1;
  const hasId = tmdbId !== undefined && tmdbId !== null && String(tmdbId).trim() !== "";
  const id = hasId ? encodeURIComponent(String(tmdbId).trim()) : "";

  const resetTimerRef = useRef(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (resetTimerRef.current) {
        window.clearTimeout(resetTimerRef.current);
        resetTimerRef.current = null;
      }
    };
  }, []);

  const scheduleStatusReset = (nextState, nextJob = null, ms = 2500) => {
    if (resetTimerRef.current) window.clearTimeout(resetTimerRef.current);
    resetTimerRef.current = window.setTimeout(() => {
      if (!mountedRef.current) return;
      setTorrentState(nextState);
      setTorrentJob(nextJob);
    }, ms);
  };

  const { index, onLoad, failedAll, retry, switchServer } = useAutoServer({
    ids: SERVER_IDS,
    storageKey: SERVER_KEY,
    resetKey: `${tmdbId}|${mediaType}|${s}|${e}|${open}`,
    getSrc: (i) => (hasId ? SERVERS[i].url(tv, id, s, e) : ""),
  });

  const safeIndex = index >= 0 && index < SERVERS.length ? index : 0;
  const src = hasId ? SERVERS[safeIndex].url(tv, id, s, e) : "";
  const [loading, setLoading] = useState(true);
  const [torrentState, setTorrentState] = useState("idle");
  const [torrentJob, setTorrentJob] = useState(null);

  const contentKey = tv ? `tv:${tmdbId}:${s}:${e}` : `movie:${tmdbId}`;

  // Reset spinner when the movie, episode, or server changes
  useEffect(() => {
    if (!open || !hasId) {
      setLoading(false);
      return;
    }
    setLoading(true);
  }, [open, hasId, src]);

  // Reset torrent state when switching titles/episodes or reopening
  useEffect(() => {
    if (resetTimerRef.current) {
      window.clearTimeout(resetTimerRef.current);
      resetTimerRef.current = null;
    }
    setTorrentJob(null);
    setTorrentState("idle");
  }, [contentKey, open]);

  // Poll native torrent status when active
  useEffect(() => {
    if (
      !open ||
      !isNative ||
      !hasId ||
      !torrentJob ||
      !["checking-torrent", "queued", "downloading", "paused"].includes(
        torrentJob.state
      )
    ) {
      return undefined;
    }

    const native = typeof window !== "undefined" ? window.SxNative : null;
    const statusFn = native?.torrentStatus || native?.getDownloadStatus;
    if (typeof statusFn !== "function") return undefined;

    const timer = window.setInterval(() => {
      try {
        const raw = statusFn.call(native, contentKey);
        if (!raw || !mountedRef.current) return;
        const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
        if (parsed && typeof parsed === "object") {
          setTorrentJob(parsed);
          if (parsed.state) setTorrentState(parsed.state);
        } else if (typeof parsed === "string") {
          setTorrentState(parsed);
        }
      } catch {
        // Best-effort status polling
      }
    }, 1400);

    return () => window.clearInterval(timer);
  }, [open, hasId, contentKey, torrentJob?.state]);

  const findTorrentMagnet = async (movieTitle, releaseYear) => {
    if (!movieTitle) return null;
    try {
      const yts = await searchYTS(movieTitle, releaseYear);
      if (yts) return yts;
    } catch (err) {
      console.warn("YTS miss:", err);
    }

    try {
      const apibay = await searchApibay(movieTitle, releaseYear);
      if (apibay) return apibay;
    } catch (err) {
      console.warn("apibay miss:", err);
    }

    return null;
  };

  const searchYTS = async (movieTitle, releaseYear) => {
    const q = releaseYear ? `${movieTitle} ${releaseYear}` : movieTitle;
    const url = `https://yts.mx/api/v2/list_movies.json?query_term=${encodeURIComponent(
      q
    )}&limit=1&sort_by=seeds`;
    const ctrl = new AbortController();
    const t = window.setTimeout(() => ctrl.abort(), 7000);
    try {
      const res = await fetch(url, { signal: ctrl.signal });
      if (!res.ok) return null;
      const json = await res.json();
      const movie = json?.data?.movies?.[0];
      const torrents = Array.isArray(movie?.torrents) ? [...movie.torrents] : [];
      const best = torrents.sort((a, b) => (b.seeds || 0) - (a.seeds || 0))[0];
      if (!best?.hash) return null;
      return `magnet:?xt=urn:btih:${best.hash}&dn=${encodeURIComponent(
        movie.title_long || movieTitle
      )}&tr=udp%3A%2F%2Ftracker.opentrackr.org%3A1337%2Fannounce&tr=udp%3A%2F%2Fopen.tracker.cl%3A1337%2Fannounce`;
    } finally {
      window.clearTimeout(t);
    }
  };

  const searchApibay = async (movieTitle, releaseYear) => {
    const q = releaseYear ? `${movieTitle} ${releaseYear}` : movieTitle;
    const url = `https://apibay.org/q.php?q=${encodeURIComponent(q)}&cat=200`;
    const ctrl = new AbortController();
    const t = window.setTimeout(() => ctrl.abort(), 7000);
    try {
      const res = await fetch(url, { signal: ctrl.signal });
      if (!res.ok) return null;
      const json = await res.json();
      if (!Array.isArray(json)) return null;
      const hit = json
        .filter(
          (r) =>
            r.info_hash &&
            r.info_hash !== "0000000000000000000000000000000000000000"
        )
        .sort((a, b) => Number(b.seeders || 0) - Number(a.seeders || 0))[0];
      if (!hit) return null;
      return `magnet:?xt=urn:btih:${hit.info_hash}&dn=${encodeURIComponent(
        hit.name
      )}&tr=udp%3A%2F%2Ftracker.opentrackr.org%3A1337%2Fannounce`;
    } finally {
      window.clearTimeout(t);
    }
  };

  const handleTorrentDownload = async () => {
    const native = typeof window !== "undefined" ? window.SxNative : null;
    if (typeof native?.startTorrentDownload !== "function") {
      console.warn("SxNative.startTorrentDownload not available");
      setTorrentState("error");
      scheduleStatusReset("idle", null, 2500);
      return;
    }

    setTorrentState("searching");
    setTorrentJob({ state: "searching" });

    try {
      const magnet = await findTorrentMagnet(title, year);
      if (!mountedRef.current) return;
      if (!magnet) {
        setTorrentState("notfound");
        setTorrentJob({ state: "notfound" });
        scheduleStatusReset("idle", null, 2500);
        return;
      }

      const raw = native.startTorrentDownload(contentKey, magnet);
      const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
      if (!mountedRef.current) return;
      if (parsed && typeof parsed === "object") {
        setTorrentJob(parsed);
        setTorrentState(parsed.state || "queued");
      } else {
        setTorrentJob({ state: "queued" });
        setTorrentState("queued");
      }
    } catch (err) {
      console.error("Torrent download failed:", err);
      if (!mountedRef.current) return;
      setTorrentState("error");
      setTorrentJob({ state: "error" });
      scheduleStatusReset("idle", null, 2500);
    }
  };

  // Remember for "Continue Watching"
  useEffect(() => {
    if (!open || !hasId) return;
    recordContinueWatching(
      {
        id: tmdbId,
        title,
        poster_path: poster,
        backdrop_path: backdrop,
        media_type: mediaType,
      },
      { season: s, episode: e }
    ).catch(() => {});
  }, [open, hasId, tmdbId, mediaType, title, poster, backdrop, s, e]);

  // Lock background scroll while player is open
  useEffect(() => {
    if (!open) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  // Keep screen awake on Android while watching
  useEffect(() => {
    if (!open) return undefined;
    const n = typeof window !== "undefined" ? window.SxNative : null;
    try {
      if (n && typeof n.keepScreenOn === "function") n.keepScreenOn(true);
    } catch {
      // ignore
    }
    return () => {
      try {
        if (n && typeof n.keepScreenOn === "function") n.keepScreenOn(false);
      } catch {
        // ignore
      }
    };
  }, [open]);

  // Android Back button closes the player first
  useEffect(() => {
    if (!open) return undefined;
    return pushBackHandler(() => onClose?.());
  }, [open, onClose]);

  // Escape key closes player
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (ev) => {
      if (ev.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const moreItems = useMemo(
    () =>
      similar.map((it) => ({
        ...it,
        _type: it.media_type || (it.first_air_date ? "tv" : "movie"),
      })),
    [similar]
  );

  if (!open) return null;

  const openTitle = (it) => {
    navigate(`/title/${it._type}/${it.id}`, { state: { autoplay: true } });
  };

  const sameSeason = pageSeason === s;
  const lastEp =
    sameSeason && episodes.length
      ? episodes[episodes.length - 1].episode_number
      : null;
  const goEp = (n) => onEpisodeChange && onEpisodeChange(s, n);

  const isBusyDownloading = [
    "searching",
    "checking-torrent",
    "queued",
    "downloading",
    "complete",
  ].includes(torrentState);

  const downloadButtonLabel = (() => {
    if (torrentState === "searching") return "Searching…";
    if (torrentState === "checking-torrent" || torrentState === "queued")
      return "Preparing…";
    if (torrentState === "downloading") {
      return typeof torrentJob?.progress === "number"
        ? `Downloading ${torrentJob.progress}%`
        : "Downloading…";
    }
    if (torrentState === "complete") return "Downloaded";
    if (torrentState === "notfound") return "No torrent found";
    if (torrentState === "error") return "Download error";
    return "Download Torrent";
  })();

  const episodesBlock = tv && (
    <section>
      <div className="flex items-center justify-between gap-3 mb-3">
        <h2 className="font-display font-bold text-lg">Episodes</h2>
        {seasons.length > 1 && (
          <select
            value={pageSeason}
            onChange={(ev) =>
              onSeasonChange && onSeasonChange(Number(ev.target.value))
            }
            aria-label="Season"
            className="h-9 rounded-full bg-white/5 border border-border/60 px-3 text-sm"
          >
            {seasons.map((x) => (
              <option
                key={x.id}
                value={x.season_number}
                className="bg-card"
              >
                {x.name || `Season ${x.season_number}`}
              </option>
            ))}
          </select>
        )}
      </div>
      <div className="space-y-2 lg:max-h-[70vh] lg:overflow-y-auto no-scrollbar pr-0.5">
        {episodes.length === 0 && (
          <div className="text-sm text-muted-foreground">
            Loading episodes...
          </div>
        )}
        {episodes.map((ep) => {
          const playing = sameSeason && ep.episode_number === e;
          return (
            <button
              key={ep.id}
              onClick={() =>
                onEpisodeChange && onEpisodeChange(pageSeason, ep.episode_number)
              }
              className={`w-full flex gap-3 p-2 rounded-xl text-left border transition ${
                playing
                  ? "bg-primary/15 border-primary/60"
                  : "bg-card border-border/60 hover:bg-white/5"
              }`}
            >
              <div className="relative shrink-0 w-28 aspect-video rounded-lg overflow-hidden bg-muted">
                {ep.still_path && (
                  <img
                    src={imageUrl(ep.still_path, "w300")}
                    alt=""
                    loading="lazy"
                    className="w-full h-full object-cover"
                  />
                )}
                {playing && (
                  <span className="absolute inset-0 flex items-center justify-center bg-black/50">
                    <Play className="w-5 h-5 fill-white text-white" />
                  </span>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium line-clamp-1">
                  <span className="text-primary mr-1.5">
                    E{ep.episode_number}
                  </span>
                  {ep.name}
                </div>
                {ep.overview && (
                  <p className="text-xs text-muted-foreground line-clamp-2 mt-0.5">
                    {ep.overview}
                  </p>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );

  const moreList = moreItems.length > 0 && !tv && (
    <section className="hidden lg:block">
      <h2 className="font-display font-bold text-lg mb-3">More like this</h2>
      <div className="space-y-2 max-h-[75vh] overflow-y-auto no-scrollbar pr-0.5">
        {moreItems.map((it) => (
          <button
            key={`${it._type}-${it.id}`}
            onClick={() => openTitle(it)}
            className="w-full flex gap-3 p-2 rounded-xl bg-card border border-border/60 hover:bg-white/5 text-left transition"
          >
            <img
              src={imageUrl(it.poster_path, "w185")}
              alt=""
              loading="lazy"
              className="w-14 aspect-[2/3] rounded-md object-cover bg-muted shrink-0"
            />
            <div className="min-w-0">
              <div className="text-sm font-medium line-clamp-2">
                {it.title || it.name}
              </div>
              <div className="text-xs text-muted-foreground mt-1 flex items-center gap-2">
                {it.vote_average > 0 && (
                  <span className="flex items-center gap-0.5 text-foreground">
                    <Star className="w-3 h-3 fill-primary text-primary" />
                    {Math.round(it.vote_average * 10) / 10}
                  </span>
                )}
                <span>
                  {(it.release_date || it.first_air_date || "").slice(0, 4)}
                </span>
                <span>{it._type === "tv" ? "Series" : "Movie"}</span>
              </div>
            </div>
          </button>
        ))}
      </div>
    </section>
  );

  const moreGrid = moreItems.length > 0 && (
    <section className={tv ? "" : "lg:hidden"}>
      <h2 className="font-display font-bold text-lg mb-3">More like this</h2>
      <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 xl:grid-cols-6 gap-3">
        {moreItems.map((it) => (
          <button
            key={`${it._type}-${it.id}`}
            onClick={() => openTitle(it)}
            className="text-left group"
          >
            <div className="aspect-[2/3] rounded-lg overflow-hidden bg-muted">
              <img
                src={imageUrl(it.poster_path, "w342")}
                alt=""
                loading="lazy"
                className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
              />
            </div>
            <div className="text-xs mt-1.5 line-clamp-2 font-medium">
              {it.title || it.name}
            </div>
          </button>
        ))}
      </div>
    </section>
  );

  return (
    <div className="fixed inset-0 z-[100] bg-background overflow-y-auto pt-safe pb-safe">
      {/* top bar */}
      <div className="sticky top-0 z-20 h-14 flex items-center gap-3 px-3 sm:px-6 glass-strong border-b border-border/60">
        <button
          onClick={() => onClose?.()}
          aria-label="Back"
          className="w-10 h-10 shrink-0 rounded-full bg-white/10 border border-white/15 flex items-center justify-center hover:bg-white/15 transition"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="min-w-0 text-sm">
          <div className="font-semibold truncate">{title}</div>
          {tv && (
            <div className="text-xs text-muted-foreground">
              Season {s} • Episode {e}
            </div>
          )}
        </div>
      </div>

      <div className="mx-auto max-w-[1600px] px-0 sm:px-4 lg:px-6 py-0 sm:py-4 lg:grid lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-6">
        {/* left: player + info */}
        <div className="min-w-0">
          <div className="relative w-full aspect-video bg-black sm:rounded-xl overflow-hidden">
            {loading && !failedAll && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-muted-foreground pointer-events-none">
                <Loader2 className="w-8 h-8 animate-spin text-primary" />
                <span className="text-sm">Loading stream...</span>
              </div>
            )}

            {!hasId || failedAll ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-center px-6">
                <span className="text-sm text-muted-foreground">
                  {hasId
                    ? "Couldn't load the stream right now."
                    : "Missing media ID for playback."}
                </span>
                {hasId && (
                  <button
                    onClick={retry}
                    className="h-9 px-5 rounded-full bg-primary text-primary-foreground text-xs font-semibold hover:brightness-110 transition"
                  >
                    Try again
                  </button>
                )}
              </div>
            ) : (
              <iframe
                key={src}
                src={src}
                title={title}
                allowFullScreen
                referrerPolicy="strict-origin-when-cross-origin"
                allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
                className="absolute inset-0 w-full h-full"
                style={{ border: 0 }}
                onLoad={() => {
                  setLoading(false);
                  onLoad();
                }}
                onError={() => {
                  setLoading(false);
                  switchServer();
                }}
              />
            )}
          </div>

          {/* controls under the player */}
          <div className="px-3 sm:px-0 pt-3 flex flex-wrap items-center gap-2">
            {isNative && (
              <button
                onClick={handleTorrentDownload}
                disabled={isBusyDownloading}
                className="h-9 px-3 rounded-full bg-white/10 border border-white/15 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50 hover:bg-white/15 transition"
                aria-label={`Download torrent for ${title}`}
              >
                {torrentState === "searching" ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Download className="w-4 h-4" />
                )}
                {downloadButtonLabel}
              </button>
            )}

            {tv && (
              <>
                <button
                  onClick={() => goEp(e - 1)}
                  disabled={e <= 1}
                  className="h-9 px-3 rounded-full bg-white/10 border border-white/15 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-40 disabled:pointer-events-none hover:bg-white/15 transition"
                >
                  <SkipBack className="w-4 h-4" /> Prev
                </button>
                <button
                  onClick={() => goEp(e + 1)}
                  disabled={lastEp !== null && e >= lastEp}
                  className="h-9 px-3 rounded-full bg-white/10 border border-white/15 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-40 disabled:pointer-events-none hover:bg-white/15 transition"
                >
                  Next <SkipForward className="w-4 h-4" />
                </button>
              </>
            )}
          </div>

          <div className="px-3 sm:px-0 pt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
            <button
              onClick={switchServer}
              className="flex items-center gap-1 hover:text-foreground transition"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Not playing? Try another
              server (now: Server {safeIndex + 1})
            </button>
          </div>

          {/* info */}
          <div className="px-3 sm:px-0 pt-5">
            <h1 className="font-display font-bold text-xl sm:text-2xl leading-tight">
              {title}
            </h1>
            <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground mt-1.5">
              {rating > 0 && (
                <span className="flex items-center gap-1 text-foreground">
                  <Star className="w-4 h-4 fill-primary text-primary" />
                  {Math.round(rating * 10) / 10}
                </span>
              )}
              {year && <span>{year}</span>}
              <span className="uppercase text-xs tracking-wide">
                {tv ? "Series" : "Movie"}
              </span>
            </div>
            {overview && (
              <p className="text-sm text-muted-foreground leading-relaxed mt-3 max-w-3xl">
                {overview}
              </p>
            )}
          </div>

          {/* small screens: episodes + more like this */}
          <div className="px-3 sm:px-0 pt-8 pb-10 space-y-8">
            {tv && <div className="lg:hidden">{episodesBlock}</div>}
            {moreGrid}
          </div>
        </div>

        {/* right (desktop): episodes or more like this */}
        <aside className="hidden lg:block min-w-0 pb-10">
          {tv ? episodesBlock : moreList}
        </aside>
      </div>
    </div>
  );
}
