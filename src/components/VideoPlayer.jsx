import React, { useEffect, useMemo, useRef, useState } from "react";
import { X, Tv, Film } from "lucide-react";
import { getEmbedServers } from "@/lib/embedServers";

export default function VideoPlayer({
  open,
  onClose,
  mediaType,
  tmdbId,
  title,
  poster,
  season,
  episode,
  startAt = 0,
  episodes = [],
  seasons = [],
  pageSeason = 1,
  onSeasonChange,
  onEpisodeChange,
  server4Magnet = "",
}) {
  const [serverId, setServerId] = useState("vidcore");
  const [server4Url, setServer4Url] = useState("");
  const [server4Loading, setServer4Loading] = useState(false);
  const [server4Error, setServer4Error] = useState("");
  const videoRef = useRef(null);

  useEffect(() => {
    if (!open) {
      setServerId("vidcore");
      setServer4Url("");
      setServer4Error("");
      setServer4Loading(false);
      try {
        window.SxNative?.stopServer4Stream?.();
      } catch {}
    }
  }, [open]);

  useEffect(() => {
    let cancelled = false;
    if (!open || serverId !== "server4") return;

    const bridge = window.SxNative;
    if (!server4Magnet || !bridge?.startServer4Stream) {
      setServer4Error("Server 4 stream unavailable for this title.");
      return;
    }

    setServer4Loading(true);
    setServer4Error("");
    try {
      const raw = bridge.startServer4Stream(server4Magnet);
      const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
      if (!cancelled) {
        if (parsed?.ok && parsed?.url) {
          setServer4Url(parsed.url);
        } else {
          setServer4Error(parsed?.error || "Unable to start Server 4.");
        }
      }
    } catch {
      if (!cancelled) setServer4Error("Unable to start Server 4.");
    } finally {
      if (!cancelled) setServer4Loading(false);
    }

    return () => {
      cancelled = true;
    };
  }, [open, serverId, server4Magnet]);

  const servers = useMemo(
    () =>
      getEmbedServers({
        mediaType,
        tmdbId,
        season,
        episode,
        autoplay: true,
        startAt,
        title,
        poster,
        server4Url,
      }),
    [mediaType, tmdbId, season, episode, startAt, title, poster, server4Url]
  );

  if (!open) return null;

  const activeServer = servers.find((s) => s.id === serverId) || servers[0];

  const handleClose = () => {
    try {
      window.SxNative?.stopServer4Stream?.();
    } catch {}
    onClose?.();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black flex flex-col text-white">
      <div className="flex items-center justify-between gap-3 px-4 py-2.5 bg-[#0b0d0e] border-b border-white/10">
        <div className="flex items-center gap-2 min-w-0">
          {mediaType === "tv" ? (
            <Tv className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : (
            <Film className="w-4 h-4 text-emerald-400 shrink-0" />
          )}
          <span className="text-sm font-semibold truncate">
            {title}
            {mediaType === "tv" && season && episode
              ? ` · S${String(season).padStart(2, "0")}E${String(episode).padStart(2, "0")}`
              : ""}
          </span>
        </div>

        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
          {servers.map((srv) => {
            const active = srv.id === activeServer.id;
            return (
              <button
                key={srv.id}
                type="button"
                onClick={() => setServerId(srv.id)}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 transition ${
                  active
                    ? "bg-emerald-500 text-black"
                    : "bg-white/10 text-zinc-200 hover:bg-white/15"
                }`}
              >
                {srv.label}
              </button>
            );
          })}

          {server4Magnet && serverId !== "server4" && (
            <button
              type="button"
              onClick={() => setServerId("server4")}
              className="px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 bg-white/10 text-zinc-200 hover:bg-white/15 transition"
            >
              Server 4 (Local Stream)
            </button>
          )}

          <button
            type="button"
            onClick={handleClose}
            aria-label="Close player"
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/15 flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {mediaType === "tv" && episodes.length > 0 && (
        <div className="flex items-center gap-2 px-4 py-2 bg-[#101316] border-b border-white/10 overflow-x-auto no-scrollbar">
          {seasons.length > 1 && (
            <select
              value={pageSeason}
              onChange={(e) => onSeasonChange?.(Number(e.target.value))}
              className="h-8 px-3 rounded-full bg-white/10 text-xs font-semibold text-white border border-white/10"
            >
              {seasons.map((s) => (
                <option key={s.id || s.season_number} value={s.season_number} className="bg-[#101316]">
                  {s.name || `Season ${s.season_number}`}
                </option>
              ))}
            </select>
          )}
          {episodes.map((ep) => {
            const isCurrent = Number(ep.episode_number) === Number(episode);
            return (
              <button
                key={ep.id || ep.episode_number}
                type="button"
                onClick={() => onEpisodeChange?.(pageSeason, ep.episode_number)}
                className={`h-8 px-3 rounded-full text-xs font-semibold shrink-0 ${
                  isCurrent ? "bg-emerald-500 text-black" : "bg-white/5 text-zinc-300 hover:bg-white/10"
                }`}
              >
                E{ep.episode_number}
              </button>
            );
          })}
        </div>
      )}

      <div className="relative flex-1 bg-black">
        {activeServer.kind === "video" ? (
          server4Loading ? (
            <div className="h-full flex items-center justify-center text-sm text-zinc-400">
              Starting Server 4 stream...
            </div>
          ) : server4Error ? (
            <div className="h-full flex items-center justify-center text-sm text-red-400 px-4 text-center">
              {server4Error}
            </div>
          ) : (
            <video
              ref={videoRef}
              src={activeServer.url}
              controls
              autoPlay
              playsInline
              className="w-full h-full object-contain bg-black"
            />
          )
        ) : (
          <iframe
            key={activeServer.url}
            src={activeServer.url}
            title={title || "Video player"}
            className="w-full h-full border-0"
            allowFullScreen
            allow="autoplay; encrypted-media; fullscreen"
          />
        )}
      </div>
    </div>
  );
}