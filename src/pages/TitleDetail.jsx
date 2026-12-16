import React, { useEffect, useRef, useState } from "react";
import { useParams, Link, useLocation } from "react-router-dom";
import { Play, Star, Clock, Calendar, Download, Loader2, User } from "lucide-react";
import Navbar from "@/components/Navbar";
import BackButton from "@/components/BackButton";
import WatchlistButton from "@/components/WatchlistButton";
import ShareButton from "@/components/ShareButton";
import VideoPlayer from "@/components/VideoPlayer";
import MovieRow from "@/components/MovieRow";
import OfflineLibraryModal, {
  TelegramAppPromptModal,
  QualityPickerModal,
} from "@/components/OfflineLibraryModal";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { tmdbDetails, tmdbSeason, backdropUrl, imageUrl } from "@/lib/tmdb";
import {
  resolveDownloadSources,
  downloadDirectToVault,
  isNativeAppAvailable,
} from "@/lib/mediaDownload";

export default function TitleDetail() {
  const { type, id } = useParams();
  const location = useLocation();
  const autoplayRef = useRef(false);
  const resumeRef = useRef(null);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [season, setSeason] = useState(1);
  const [episodes, setEpisodes] = useState([]);
  const [seasonLoading, setSeasonLoading] = useState(false);
  const [player, setPlayer] = useState({ open: false, season: null, episode: null });
  const [offlineOpen, setOfflineOpen] = useState(false);
  const [tgPromptOpen, setTgPromptOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerLoading, setPickerLoading] = useState(false);
  const [qualityOptions, setQualityOptions] = useState([]);
  const [pendingTarget, setPendingTarget] = useState(null);
  const [starting, setStarting] = useState(false);

  const activeSeason = type === "tv" ? player.season || season || 1 : null;
  const activeEpisode = type === "tv" ? player.episode || episodes[0]?.episode_number || 1 : null;

  useEffect(() => {
    setPlayer({ open: false, season: null, episode: null });
    setPickerOpen(false);
    setQualityOptions([]);
    setPendingTarget(null);
    autoplayRef.current = !!(location.state && location.state.autoplay);
    resumeRef.current = (location.state && location.state.resume) || null;
  }, [type, id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      setError("");
      try {
        const d = await tmdbDetails(type, id);
        if (!active) return;
        setData(d);
        if (type === "tv" && d?.seasons?.length) {
          const firstReal = d.seasons.find((s) => s.season_number > 0) || d.seasons[0];
          const rs = resumeRef.current && resumeRef.current.season;
          setSeason(rs || firstReal?.season_number || 1);
        }
      } catch (e) {
        setError(e.message || "Failed to load");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [type, id]);

  useEffect(() => {
    if (type !== "tv" || !data) return;
    let active = true;
    (async () => {
      setSeasonLoading(true);
      try {
        const s = await tmdbSeason(id, season);
        if (!active) return;
        setEpisodes(s?.episodes || []);
      } catch {
        if (active) setEpisodes([]);
      } finally {
        if (active) setSeasonLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [type, id, season, data]);

  useEffect(() => {
    if (!autoplayRef.current || !data || String(data.id) !== String(id)) return;
    if (type === "tv") {
      if (!episodes.length) return;
      const r = resumeRef.current;
      if (r && r.season && r.season !== season) return;
      autoplayRef.current = false;
      resumeRef.current = null;
      setPlayer({ open: true, season, episode: (r && r.episode) || episodes[0].episode_number || 1 });
    } else {
      autoplayRef.current = false;
      setPlayer({ open: true, season: null, episode: null });
    }
  }, [data, episodes, type, season, id]);

  useEffect(() => {
    try {
      if (player.open) {
        localStorage.setItem(
          "sx:last-watch",
          JSON.stringify({ type, id: String(id), season: player.season, episode: player.episode, t: Date.now() })
        );
      } else {
        localStorage.removeItem("sx:last-watch");
      }
    } catch {}
  }, [player.open, player.season, player.episode, type, id]);

  if (loading) {
    return (
      <div className="min-h-screen bg-background">
        <Navbar />
        <BackButton />
        <div className="pt-nav px-6">
          <div className="h-72 rounded-2xl bg-muted animate-pulse" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen bg-background">
        <Navbar />
        <BackButton />
        <div className="pt-[calc(8rem+env(safe-area-inset-top,0px))] text-center text-muted-foreground">
          {error || "Title not found."}
        </div>
      </div>
    );
  }

  const title = data.title || data.name;
  const year = (data.release_date || data.first_air_date || "").slice(0, 4);
  const runtime = data.runtime || (data.episode_run_time && data.episode_run_time[0]);
  const cast = (data.credits?.cast || []).slice(0, 12);
  const seen = new Set();
  const similar = [...(data.recommendations?.results || []), ...(data.similar?.results || [])]
    .filter((r) => r.poster_path && !seen.has(r.id) && seen.add(r.id))
    .map((r) => ({ ...r, media_type: r.media_type || type }))
    .slice(0, 24);
  const seasons = (data.seasons || []).filter(
    (s) => s.season_number > 0 || (s.season_number === 0 && s.episode_count > 0)
  );

  const displayLabel =
    type === "tv"
      ? `${title} S${String(activeSeason).padStart(2, "0")}E${String(activeEpisode).padStart(2, "0")}`
      : title;
  const defaultKey =
    type === "tv" ? `tv_${id}_s${activeSeason}e${activeEpisode}` : `movie_${id}`;

  const play = () => {
    if (type === "tv") {
      setPlayer({ open: true, season: activeSeason, episode: activeEpisode });
    } else {
      setPlayer({ open: true, season: null, episode: null });
    }
  };

  const openQualityChoice = async (
    targetSeason = activeSeason,
    targetEpisode = activeEpisode,
    targetTitle = displayLabel,
    targetKey = defaultKey
  ) => {
    if (!isNativeAppAvailable()) {
      setTgPromptOpen(true);
      return;
    }

    setPendingTarget({
      season: targetSeason,
      episode: targetEpisode,
      title: targetTitle,
      key: targetKey,
    });
    setQualityOptions([]);
    setPickerLoading(true);
    setPickerOpen(true);

    try {
      const resolved = await resolveDownloadSources({
        apiBaseUrl: import.meta.env.VITE_API_URL,
        type,
        tmdbId: id,
        title,
        year,
        season: type === "tv" ? targetSeason : null,
        episode: type === "tv" ? targetEpisode : null,
      });

      const opts = [
        ...(resolved.streams || []).map((s) => ({
          title: s.title || `${targetTitle} (${s.quality || "HD"})`,
          quality: s.quality || "HD",
          sizeBytes: Number(s.sizeBytes || 0),
          url: s.url,
        })),
        ...(resolved.magnets || []),
      ];
      setQualityOptions(opts);
    } catch {
      setQualityOptions([]);
    } finally {
      setPickerLoading(false);
    }
  };

  const handleChosenQuality = async (opt) => {
    const bridge = window.SxNative;
    const target = pendingTarget || {
      season: activeSeason,
      episode: activeEpisode,
      title: displayLabel,
      key: defaultKey,
    };

    setPickerOpen(false);
    setStarting(true);

    try {
      if (opt.url && /\.mp4(\?|$)/i.test(opt.url) && bridge?.beginFile) {
        setOfflineOpen(true);
        const safeName = `${target.key}_${Date.now()}.mp4`;
        await downloadDirectToVault({
          url: opt.url,
          fileName: safeName,
        });
        return;
      }

      if (opt.magnet && bridge?.startOfflineSave) {
        bridge.startOfflineSave(target.key, opt.magnet, target.title);
        setOfflineOpen(true);
      }
    } finally {
      setStarting(false);
    }
  };

  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <BackButton />

      {/* Downloads icon left of account button */}
      <div className="fixed top-[calc(0.85rem+env(safe-area-inset-top,0px))] right-4 z-40 flex items-center gap-2">
        <button
          type="button"
          onClick={() => {
            if (!isNativeAppAvailable()) {
              setTgPromptOpen(true);
            } else {
              setOfflineOpen(true);
            }
          }}
          aria-label="Downloads"
          className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/15 border border-border/60 flex items-center justify-center text-foreground backdrop-blur-md transition"
        >
          <Download className="w-4 h-4" />
        </button>
        <Link
          to="/account"
          aria-label="Account"
          className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/15 border border-border/60 flex items-center justify-center text-foreground backdrop-blur-md transition"
        >
          <User className="w-4 h-4" />
        </Link>
      </div>

      <div className="relative h-[52vh] min-h-[360px] w-full overflow-hidden">
        {backdropUrl(data.backdrop_path) && (
          <img src={backdropUrl(data.backdrop_path, "w1280")} alt={title} className="w-full h-full object-cover" />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-background via-background/70 to-background/30" />
        <div className="absolute inset-0 bg-gradient-to-r from-background/80 to-transparent" />
      </div>

      <div className="relative -mt-48 z-10 mx-auto max-w-[1600px] px-4 sm:px-6 lg:px-10 pb-page">
        <div className="flex flex-col md:flex-row gap-6">
          <div className="shrink-0 w-40 sm:w-52 aspect-[2/3] rounded-xl overflow-hidden bg-card border border-border/60 shadow-2xl">
            {imageUrl(data.poster_path, "w500") && (
              <img src={imageUrl(data.poster_path, "w500")} alt={title} className="w-full h-full object-cover" />
            )}
          </div>
          <div className="flex-1 pt-2">
            <h1
              className="font-display font-bold tracking-tight text-balance leading-tight mb-3"
              style={{ fontSize: "clamp(2rem, 5vw, 3.5rem)" }}
            >
              {title}
            </h1>
            <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground mb-4">
              {data.vote_average > 0 && (
                <span className="flex items-center gap-1 text-foreground">
                  <Star className="w-4 h-4 fill-primary text-primary" />
                  {Math.round(data.vote_average * 10) / 10}/10
                </span>
              )}
              {year && (
                <span className="flex items-center gap-1">
                  <Calendar className="w-4 h-4" /> {year}
                </span>
              )}
              {runtime ? (
                <span className="flex items-center gap-1">
                  <Clock className="w-4 h-4" /> {runtime}m
                </span>
              ) : null}
              <span className="uppercase text-xs tracking-wide">{type === "tv" ? "Series" : "Movie"}</span>
            </div>

            <div className="flex flex-wrap items-center gap-3 mb-4">
              <button
                type="button"
                onClick={play}
                className="flex items-center gap-2 h-12 px-7 rounded-full bg-primary text-primary-foreground font-semibold hover:brightness-110 transition"
              >
                <Play className="w-5 h-5 fill-primary-foreground" />
                {type === "tv" ? "Play First Episode" : "Play"}
              </button>
              <WatchlistButton
                item={{
                  id: data.id,
                  media_type: type,
                  title,
                  poster_path: data.poster_path,
                  backdrop_path: data.backdrop_path,
                }}
              />
              <button
                type="button"
                onClick={() => openQualityChoice()}
                disabled={starting}
                className="flex items-center gap-2 h-12 px-6 rounded-full bg-white/10 text-foreground font-semibold border border-border/60 hover:bg-white/15 transition disabled:opacity-60"
              >
                {starting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                <span>Download</span>
              </button>
              <ShareButton title={title} />
            </div>

            {data.genres?.length > 0 && (
              <div className="flex flex-wrap gap-2 mb-4">
                {data.genres.map((g) => (
                  <Link
                    key={g.id}
                    to={`/search?genre=${type}`}
                    className="px-3 h-8 inline-flex items-center rounded-full bg-white/5 border border-border/60 text-xs hover:bg-white/10 transition"
                  >
                    {g.name}
                  </Link>
                ))}
              </div>
            )}

            <p className="text-muted-foreground leading-relaxed max-w-3xl">{data.overview}</p>
          </div>
        </div>

        {type === "tv" && (
          <div className="mt-12">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display font-bold text-xl">Episodes</h2>
              <Select value={String(season)} onValueChange={(v) => setSeason(Number(v))}>
                <SelectTrigger
                  aria-label="Select season"
                  className="h-10 w-auto min-w-[10rem] gap-3 rounded-full border-border/60 bg-white/5 px-4 text-sm shadow-none focus:ring-2 focus:ring-primary/60"
                >
                  <SelectValue placeholder="Season" />
                </SelectTrigger>
                <SelectContent className="rounded-xl border-border/60">
                  {seasons.map((s) => (
                    <SelectItem key={s.id} value={String(s.season_number)}>
                      {s.name || `Season ${s.season_number}`}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-3">
              {seasonLoading ? (
                <div className="text-muted-foreground text-sm">Loading episodes…</div>
              ) : episodes.length === 0 ? (
                <div className="text-muted-foreground text-sm">No episodes found for this season.</div>
              ) : (
                episodes.map((ep) => {
                  const epKey = `tv_${id}_s${season}e${ep.episode_number}`;
                  const epLabel = `${title} S${String(season).padStart(2, "0")}E${String(ep.episode_number).padStart(2, "0")}`;
                  return (
                    <div
                      key={ep.id}
                      className="w-full flex items-center gap-3 p-3 rounded-xl bg-card hover:bg-card/70 border border-border/60 transition group"
                    >
                      <button
                        type="button"
                        onClick={() => setPlayer({ open: true, season, episode: ep.episode_number })}
                        className="flex-1 text-left flex gap-4 min-w-0"
                      >
                        <div className="relative shrink-0 w-36 sm:w-52 aspect-video rounded-lg overflow-hidden bg-muted">
                          {ep.still_path ? (
                            <img src={imageUrl(ep.still_path, "w500")} alt={ep.name} className="w-full h-full object-cover" />
                          ) : null}
                          <div className="absolute inset-0 flex items-center justify-center bg-black/30 opacity-0 group-hover:opacity-100 transition">
                            <span className="w-10 h-10 rounded-full bg-primary text-primary-foreground flex items-center justify-center">
                              <Play className="w-5 h-5 fill-primary-foreground" />
                            </span>
                          </div>
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-1">
                            <span className="text-primary font-semibold text-sm">E{ep.episode_number}</span>
                            <span className="font-medium line-clamp-1">{ep.name}</span>
                          </div>
                          {ep.air_date && <div className="text-xs text-muted-foreground mb-1">{ep.air_date}</div>}
                          <p className="text-sm text-muted-foreground line-clamp-2">{ep.overview}</p>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => openQualityChoice(season, ep.episode_number, epLabel, epKey)}
                        aria-label={`Download ${epLabel}`}
                        className="shrink-0 w-10 h-10 rounded-full bg-white/10 hover:bg-white/15 border border-border/60 flex items-center justify-center text-foreground transition"
                      >
                        <Download className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {cast.length > 0 && (
          <div className="mt-12">
            <h2 className="font-display font-bold text-xl mb-4">Cast</h2>
            <div className="flex gap-4 overflow-x-auto no-scrollbar pb-2">
              {cast.map((c) => (
                <div key={c.id} className="shrink-0 w-24 text-center">
                  <div className="w-24 h-24 rounded-full overflow-hidden bg-muted mb-2">
                    {c.profile_path ? (
                      <img src={imageUrl(c.profile_path, "w185")} alt={c.name} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-muted-foreground text-xs">
                        {c.name?.[0]}
                      </div>
                    )}
                  </div>
                  <div className="text-xs font-medium line-clamp-1">{c.name}</div>
                  <div className="text-xs text-muted-foreground line-clamp-1">{c.character}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {similar.length > 0 && <MovieRow title="More Like This" items={similar} loading={false} />}
      </div>

      <QualityPickerModal
        open={pickerOpen}
        title={pendingTarget?.title || displayLabel}
        options={qualityOptions}
        loading={pickerLoading}
        onSelect={handleChosenQuality}
        onClose={() => setPickerOpen(false)}
      />

      <TelegramAppPromptModal open={tgPromptOpen} onClose={() => setTgPromptOpen(false)} />

      <OfflineLibraryModal
        open={offlineOpen}
        onClose={() => setOfflineOpen(false)}
        onPlayOffline={() => {
          setOfflineOpen(false);
          play();
        }}
      />

      <VideoPlayer
        open={player.open}
        onClose={() => setPlayer((p) => ({ ...p, open: false }))}
        mediaType={type}
        tmdbId={id}
        title={title}
        poster={data.poster_path}
        backdrop={data.backdrop_path}
        season={player.season}
        episode={player.episode}
        overview={data.overview}
        year={year}
        rating={data.vote_average}
        similar={similar}
        episodes={episodes}
        seasons={seasons}
        pageSeason={season}
        onSeasonChange={setSeason}
        onEpisodeChange={(sn, en) => setPlayer({ open: true, season: sn, episode: en })}
      />
    </div>
  );
}