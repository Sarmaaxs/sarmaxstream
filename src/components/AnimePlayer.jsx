import React, { useEffect, useState } from "react";
import { X, Loader2, AlertTriangle, ChevronLeft, ChevronRight } from "lucide-react";
import { recordContinueWatching } from "@/lib/library";
import { AUDIO_OPTIONS, ANIME_SOURCES } from "@/lib/anime";
import { useAutoServer } from "@/lib/useAutoServer";

const SERVER_KEY = "sarmaxstream:anime-server";

const SOURCE_IDS = ANIME_SOURCES.map((x) => x.id);

// Small Sub / Dub switch, used here and on the anime detail page.
export function AudioToggle({ value, onChange, className = "" }) {
  return (
    <div
      role="group"
      aria-label="Audio language"
      className={`inline-flex items-center rounded-full bg-white/5 border border-border/60 p-1 ${className}`}
    >
      {AUDIO_OPTIONS.map((opt) => (
        <button
          key={opt}
          type="button"
          onClick={() => onChange(opt)}
          aria-pressed={value === opt}
          className={`h-8 px-4 rounded-full text-xs font-semibold uppercase tracking-wide transition ${
            value === opt
              ? "bg-primary text-primary-foreground"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          {opt}
        </button>
      ))}
    </div>
  );
}

export default function AnimePlayer({
  open,
  onClose,
  malId,
  title,
  poster,
  backdrop,
  episode,
  totalEpisodes,
  audio,
  onAudioChange,
  onEpisodeChange,
}) {
  const [loading, setLoading] = useState(true);

  const a = AUDIO_OPTIONS.includes(audio) ? audio : AUDIO_OPTIONS[0];
  const urlFor = (i) => ANIME_SOURCES[i].url(encodeURIComponent(malId), encodeURIComponent(episode), a);
  // If a server is down or never loads, the next one is tried automatically.
  const { index, onLoad, failedAll, retry } = useAutoServer({
    ids: SOURCE_IDS,
    storageKey: SERVER_KEY,
    remember: false, // always start on the first server
    resetKey: `${malId}|${episode}|${a}|${open}`,
    getSrc: urlFor,
  });
  const src = urlFor(index);

  // Show the spinner again whenever the episode / audio changes.
  useEffect(() => {
    if (open) setLoading(true);
  }, [open, src]);

  // Save progress for "Continue Watching".
  useEffect(() => {
    if (!open) return;
    recordContinueWatching(
      { id: malId, title, poster_path: poster, backdrop_path: backdrop, media_type: "anime" },
      { season: 1, episode }
    ).catch(() => {});
  }, [open, malId, title, poster, backdrop, episode]);

  // Esc closes the player.
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const hasPrev = episode > 1;
  const hasNext = !totalEpisodes || episode < totalEpisodes;

  return (
    <div className="fixed inset-0 z-[100] bg-black/95 flex flex-col pt-safe pb-safe">
      <div className="h-14 flex items-center justify-between gap-3 px-4 sm:px-6 glass border-b border-border/60">
        <div className="text-sm text-muted-foreground truncate min-w-0">
          {title}
          <span className="ml-2 text-foreground">Ep {episode}</span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <AudioToggle value={audio} onChange={onAudioChange} />
          <button
            onClick={onClose}
            className="flex items-center gap-2 h-10 px-4 rounded-full bg-white/10 border border-white/15 text-sm hover:bg-white/15 transition"
          >
            <X className="w-4 h-4" />
            <span className="hidden sm:inline">Close</span>
          </button>
        </div>
      </div>

      <div className="relative flex-1 w-full bg-black">
        {loading && !failedAll && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-muted-foreground">
            <Loader2 className="w-8 h-8 animate-spin text-primary" />
            <span className="text-sm">Loading stream…</span>
          </div>
        )}
        {failedAll ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-center px-6">
            <span className="text-sm text-muted-foreground">Couldn't load this episode right now.</span>
            <button onClick={retry} className="h-9 px-5 rounded-full bg-primary text-primary-foreground text-xs font-semibold hover:brightness-110 transition">Try again</button>
          </div>
        ) : (
        <iframe
          key={src}
          src={src}
          title={`${title} episode ${episode}`}
          allowFullScreen
          referrerPolicy="origin"
          allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
          className="w-full h-full"
          style={{ border: 0 }}
          onLoad={() => { setLoading(false); onLoad(); }}
        />
        )}
      </div>

      <div className="px-4 sm:px-6 py-2 flex items-center justify-between gap-3 border-t border-border/40">
        <button
          onClick={() => hasPrev && onEpisodeChange(episode - 1)}
          disabled={!hasPrev}
          className="flex items-center gap-1 h-10 px-4 rounded-full bg-white/10 border border-white/15 text-sm hover:bg-white/15 transition disabled:opacity-40 disabled:pointer-events-none"
        >
          <ChevronLeft className="w-4 h-4" />
          Prev
        </button>
        <span className="text-sm text-muted-foreground">
          Episode {episode}
          {totalEpisodes ? ` / ${totalEpisodes}` : ""}
        </span>
        <button
          onClick={() => hasNext && onEpisodeChange(episode + 1)}
          disabled={!hasNext}
          className="flex items-center gap-1 h-10 px-4 rounded-full bg-primary text-primary-foreground text-sm font-semibold hover:brightness-110 transition disabled:opacity-40 disabled:pointer-events-none"
        >
          Next
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      <div className="px-4 sm:px-6 py-2 text-[11px] text-muted-foreground/70 flex items-center gap-2 border-t border-border/40">
        <AlertTriangle className="w-3 h-3" />
        Stream provided by a third-party embed. Sarmaxstream does not host any video files.
      </div>
    </div>
  );
}