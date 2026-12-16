import React, { useEffect, useMemo, useState } from "react";
import {
  Download,
  Play,
  Pause,
  Trash2,
  X,
  Send,
  Tv,
  Film,
  Gauge,
  Home,
  Search,
  Settings,
} from "lucide-react";
import {
  listOfflineItems,
  removeOfflineItem,
  pauseOfflineItem,
  resumeOfflineItem,
  formatMegabytes,
  formatSpeedMb,
} from "@/lib/mediaDownload";

function formatEta(downloadedBytes, totalBytes, speedBytesPerSec) {
  if (!totalBytes || totalBytes <= downloadedBytes || !speedBytesPerSec || speedBytesPerSec <= 0) {
    return "";
  }
  const sec = Math.ceil((totalBytes - downloadedBytes) / speedBytesPerSec);
  if (sec < 60) return `${sec}s left`;
  const min = Math.floor(sec / 60);
  const rem = sec % 60;
  return rem > 0 ? `${min}m ${rem}s left` : `${min}m left`;
}

export function BottomNavBar({ activeTab = "download", onSelectTab }) {
  const tabs = [
    { id: "home", label: "Home", icon: Home },
    { id: "search", label: "Search", icon: Search },
    { id: "download", label: "Download", icon: Download },
    { id: "settings", label: "Settings", icon: Settings },
  ];

  return (
    <nav
      aria-label="Primary navigation"
      className="fixed bottom-0 inset-x-0 z-40 bg-[#0d1012]/95 backdrop-blur-md border-t border-white/10 pb-[env(safe-area-inset-bottom,0px)]"
    >
      <div className="max-w-3xl mx-auto grid grid-cols-4 h-16 items-center px-2">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelectTab?.(tab.id)}
              className={`flex flex-col items-center justify-center gap-1 py-1.5 rounded-xl transition ${
                isActive ? "text-emerald-400" : "text-zinc-400 hover:text-white"
              }`}
            >
              <Icon className={`w-5 h-5 ${isActive ? "stroke-[2.4]" : "stroke-[1.9]"}`} />
              <span className="text-[11px] font-semibold tracking-tight">{tab.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}

export function TelegramAppPromptModal({ open, onClose }) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-3xl bg-[#111315] border border-emerald-500/30 p-6 text-white shadow-[0_24px_80px_rgba(16,185,129,0.25)] transition-all duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center text-emerald-400 animate-pulse">
            <Send className="w-6 h-6" />
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/15 flex items-center justify-center text-white/80 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <h3 className="mt-4 text-xl font-bold tracking-tight">Download the Sarmaxstream App</h3>
        <p className="mt-2 text-sm text-zinc-300 leading-relaxed">
          Get the app from Telegram{" "}
          <span className="font-semibold text-emerald-400">@sarmaxstreamcommunity</span> to download movies and shows and watch offline.
        </p>

        <div className="mt-5 flex flex-col gap-2.5">
          <a
            href="https://t.me/sarmaxstreamcommunity"
            target="_blank"
            rel="noopener noreferrer"
            className="w-full h-11 rounded-full bg-emerald-500 hover:bg-emerald-400 text-black font-semibold text-sm flex items-center justify-center gap-2 transition active:scale-[0.98]"
          >
            <Send className="w-4 h-4" />
            <span>Open sarmaxstreamcommunity</span>
          </a>
          <button
            type="button"
            onClick={onClose}
            className="w-full h-10 rounded-full bg-white/5 hover:bg-white/10 text-zinc-300 text-xs font-medium transition"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

export function QualityPickerModal({ open, title, options = [], loading = false, onSelect, onClose }) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-t-3xl sm:rounded-2xl bg-[#131619] border border-white/10 p-5 text-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-3 border-b border-white/10">
          <div className="flex items-center gap-2 min-w-0">
            <Gauge className="w-5 h-5 text-emerald-400 shrink-0" />
            <h3 className="font-bold text-base truncate">Choose Quality · {title}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close quality picker"
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/15 flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="mt-4 max-h-[60vh] overflow-y-auto space-y-2.5">
          {loading ? (
            <div className="py-8 text-center text-sm text-zinc-400">Finding best sizes...</div>
          ) : options.length === 0 ? (
            <div className="py-8 text-center text-sm text-zinc-400">No download options available right now.</div>
          ) : (
            options.map((opt, idx) => (
              <button
                key={`${opt.hash || opt.url || idx}`}
                type="button"
                onClick={() => onSelect?.(opt)}
                className="w-full text-left p-3.5 rounded-xl bg-white/5 hover:bg-emerald-500/15 border border-white/10 hover:border-emerald-400/40 transition flex items-center justify-between gap-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 text-xs font-bold">
                      {opt.quality || "HD"}
                    </span>
                    <span className="text-sm font-semibold text-white">
                      {opt.sizeBytes > 0 ? formatMegabytes(opt.sizeBytes) : "Size varies"}
                    </span>
                  </div>
                  <div className="text-xs text-zinc-400 truncate mt-1">{opt.title}</div>
                </div>
                <Download className="w-4 h-4 text-emerald-400 shrink-0" />
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

export default function OfflineLibraryModal({ open, onClose, onPlayOffline, onNavigateTab }) {
  const [items, setItems] = useState([]);
  const [filter, setFilter] = useState("all");

  useEffect(() => {
    if (!open) return;
    const refresh = () => setItems(listOfflineItems());
    refresh();
    const timer = setInterval(refresh, 1000);
    return () => clearInterval(timer);
  }, [open]);

  const { activeList, completedList, groupedShows, standaloneMovies } = useMemo(() => {
    const active = [];
    const done = [];
    for (const item of items) {
      if (item.state === "complete") {
        done.push(item);
      } else {
        active.push(item);
      }
    }

    const showMap = new Map();
    const movies = [];

    for (const item of done) {
      const key = String(item.contentKey || "");
      const tvMatch = key.match(/^tv_(\d+)_s\d+e\d+/i);
      if (tvMatch) {
        const showId = tvMatch[1];
        const baseTitle =
          String(item.title || "Series")
            .replace(/\s*S\d{1,2}E\d{1,2}.*$/i, "")
            .trim() || "Series";
        const current = showMap.get(showId) || {
          id: showId,
          title: baseTitle,
          episodes: [],
          totalBytes: 0,
        };
        current.episodes.push(item);
        current.totalBytes += Number(item.downloadedBytes || item.totalBytes || 0);
        showMap.set(showId, current);
      } else {
        movies.push(item);
      }
    }

    return {
      activeList: active,
      completedList: done,
      groupedShows: Array.from(showMap.values()),
      standaloneMovies: movies,
    };
  }, [items]);

  if (!open) return null;

  const showMovies = filter === "all" || filter === "movies";
  const showSeries = filter === "all" || filter === "series";

  return (
    <div className="fixed inset-0 z-50 bg-[#0b0d0e] text-white flex flex-col pb-16">
      <div className="flex items-center justify-between px-4 sm:px-6 pt-[calc(1rem+env(safe-area-inset-top,0px))] pb-4 border-b border-white/10 bg-[#0b0d0e]/95 backdrop-blur-md">
        <div className="flex items-center gap-2.5">
          <Download className="w-5 h-5 text-emerald-400" />
          <h1 className="text-xl font-bold tracking-tight">Download</h1>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close downloads"
          className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/15 flex items-center justify-center transition"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-7 max-w-4xl w-full mx-auto">
        {activeList.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-base font-bold text-white">Downloading ({activeList.length})</h2>

            <div className="space-y-3">
              {activeList.map((item) => {
                const doneBytes = Number(item.downloadedBytes || 0);
                const totalBytes = Number(item.totalBytes || 0);
                const speed = Number(item.speedBytesPerSec || 0);
                const ratio = totalBytes > 0 ? Math.min(100, Math.max(0, (doneBytes / totalBytes) * 100)) : 0;
                const eta = formatEta(doneBytes, totalBytes, speed);
                const speedText = formatSpeedMb(speed);
                const isPaused = item.state === "paused";

                return (
                  <div
                    key={item.contentKey}
                    className="p-3.5 rounded-2xl bg-[#15181b] border border-white/10 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-sm text-white truncate">
                          {item.title || item.contentKey}
                        </div>
                        <div className="text-xs text-zinc-400 mt-0.5">
                          {item.message || (isPaused ? "Paused" : "Downloading")}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            if (isPaused) resumeOfflineItem(item.contentKey);
                            else pauseOfflineItem(item.contentKey);
                            setItems(listOfflineItems());
                          }}
                          aria-label={isPaused ? "Resume" : "Pause"}
                          className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/15 flex items-center justify-center text-emerald-400 transition"
                        >
                          {isPaused ? <Play className="w-4 h-4 fill-emerald-400" /> : <Pause className="w-4 h-4" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            removeOfflineItem(item.contentKey);
                            setItems(listOfflineItems());
                          }}
                          aria-label="Remove"
                          className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/15 flex items-center justify-center text-zinc-400 hover:text-white transition"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-emerald-400 transition-all duration-300"
                        style={{ width: `${ratio}%` }}
                      />
                    </div>

                    <div className="flex items-center justify-between text-xs text-zinc-400">
                      <span>
                        {totalBytes > 0
                          ? `${formatMegabytes(doneBytes)} / ${formatMegabytes(totalBytes)}`
                          : `${formatMegabytes(doneBytes)} downloaded`}
                        {speedText ? ` · ${speedText}` : ""}
                      </span>
                      <span>{eta}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        <section className="space-y-4">
          <h2 className="text-base font-bold text-white">Downloaded</h2>

          <div className="flex items-center gap-2">
            {[
              { id: "all", label: "All" },
              { id: "movies", label: "Movies" },
              { id: "series", label: "Series" },
            ].map((chip) => {
              const active = filter === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setFilter(chip.id)}
                  className={`h-8 px-4 rounded-full text-xs font-semibold transition ${
                    active
                      ? "bg-white text-black"
                      : "bg-[#171a1d] text-zinc-300 hover:bg-white/10 border border-white/10"
                  }`}
                >
                  {chip.label}
                </button>
              );
            })}
          </div>

          {completedList.length === 0 && activeList.length === 0 ? (
            <div className="py-14 text-center text-sm text-zinc-400 rounded-2xl bg-[#14171a] border border-white/10">
              No downloads yet. Tap Download on any movie or episode to watch offline.
            </div>
          ) : (
            <div className="space-y-3">
              {showSeries &&
                groupedShows.map((show) => {
                  const firstEp = show.episodes[0];
                  return (
                    <div
                      key={`show_${show.id}`}
                      className="flex items-center justify-between gap-4 p-3.5 rounded-2xl bg-[#15181b] border border-white/10"
                    >
                      <div className="flex items-center gap-3.5 min-w-0 flex-1">
                        <div className="w-14 h-14 rounded-xl bg-emerald-500/15 border border-emerald-500/25 flex items-center justify-center shrink-0 text-emerald-400">
                          <Tv className="w-6 h-6" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="font-bold text-sm text-white truncate">{show.title}</div>
                          <div className="text-xs text-zinc-400 mt-1">
                            {show.episodes.length} {show.episodes.length === 1 ? "episode" : "episodes"} ·{" "}
                            <span className="text-zinc-200 font-medium">{formatMegabytes(show.totalBytes)}</span>
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {firstEp && (
                          <button
                            type="button"
                            onClick={() => onPlayOffline?.(firstEp)}
                            className="h-9 px-4 rounded-full bg-emerald-500 hover:bg-emerald-400 text-black text-xs font-bold flex items-center gap-1.5 transition"
                          >
                            <Play className="w-3.5 h-3.5 fill-black" />
                            <span>Play</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            for (const ep of show.episodes) {
                              removeOfflineItem(ep.contentKey);
                            }
                            setItems(listOfflineItems());
                          }}
                          aria-label="Delete series"
                          className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/15 flex items-center justify-center text-zinc-400 hover:text-white transition"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}

              {showMovies &&
                standaloneMovies.map((item) => {
                  const sizeBytes = Number(item.downloadedBytes || item.totalBytes || 0);
                  return (
                    <div
                      key={item.contentKey}
                      className="flex items-center justify-between gap-4 p-3.5 rounded-2xl bg-[#15181b] border border-white/10"
                    >
                      <div className="flex items-center gap-3.5 min-w-0 flex-1">
                        <div className="w-14 h-14 rounded-xl bg-emerald-500/15 border border-emerald-500/25 flex items-center justify-center shrink-0 text-emerald-400">
                          <Film className="w-6 h-6" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="font-bold text-sm text-white truncate">
                            {item.title || item.contentKey}
                          </div>
                          <div className="text-xs text-zinc-400 mt-1">
                            Movie · <span className="text-zinc-200 font-medium">{formatMegabytes(sizeBytes)}</span>
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => onPlayOffline?.(item)}
                          className="h-9 px-4 rounded-full bg-emerald-500 hover:bg-emerald-400 text-black text-xs font-bold flex items-center gap-1.5 transition"
                        >
                          <Play className="w-3.5 h-3.5 fill-black" />
                          <span>Play</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            removeOfflineItem(item.contentKey);
                            setItems(listOfflineItems());
                          }}
                          aria-label="Delete movie"
                          className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/15 flex items-center justify-center text-zinc-400 hover:text-white transition"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
            </div>
          )}
        </section>
      </div>

      <BottomNavBar
        activeTab="download"
        onSelectTab={(tab) => {
          if (tab === "download") return;
          onClose?.();
          onNavigateTab?.(tab);
        }}
      />
    </div>
  );
}