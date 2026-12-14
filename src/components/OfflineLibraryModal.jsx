import React, { useEffect, useState } from "react";
import { Download, Play, Trash2, X } from "lucide-react";
import { listOfflineItems, removeOfflineItem, formatMegabytes, formatSpeedMb } from "@/lib/mediaDownload";

export default function OfflineLibraryModal({ open, onClose, onPlayOffline }) {
  const [items, setItems] = useState([]);

  useEffect(() => {
    if (!open) return;
    const refresh = () => setItems(listOfflineItems());
    refresh();
    const t = setInterval(refresh, 1500);
    return () => clearInterval(t);
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4">
      <div className="w-full max-w-lg rounded-t-3xl sm:rounded-2xl bg-card border border-border/70 p-5 text-foreground shadow-2xl max-h-[82vh] flex flex-col">
        <div className="flex items-center justify-between pb-3 border-b border-border/60">
          <div className="flex items-center gap-2">
            <Download className="w-5 h-5 text-primary" />
            <h2 className="font-display font-bold text-lg">Offline</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close offline library"
            className="w-9 h-9 rounded-full bg-white/10 flex items-center justify-center hover:bg-white/15 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="mt-4 overflow-y-auto space-y-3 pr-1">
          {items.length === 0 ? (
            <div className="py-10 text-center text-sm text-muted-foreground">
              No saved movies or episodes yet. Tap Download on any title to watch offline.
            </div>
          ) : (
            items.map((item) => {
              const done = item.state === "complete";
              const mbLine =
                item.totalBytes > 0
                  ? `${formatMegabytes(item.downloadedBytes)} / ${formatMegabytes(item.totalBytes)}`
                  : `${formatMegabytes(item.downloadedBytes)} saved`;
              const speed = formatSpeedMb(item.speedBytesPerSec);

              return (
                <div
                  key={item.contentKey}
                  className="flex items-center justify-between gap-3 p-3 rounded-xl bg-white/5 border border-border/60"
                >
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-sm truncate">{item.title}</div>
                    <div className="text-xs text-muted-foreground mt-0.5">
                      {done ? `Saved · ${formatMegabytes(item.downloadedBytes)}` : `${mbLine}${speed ? ` · ${speed}` : ""}`}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {done && (
                      <button
                        type="button"
                        onClick={() => onPlayOffline?.(item)}
                        className="h-9 px-3.5 rounded-full bg-primary text-primary-foreground text-xs font-semibold flex items-center gap-1.5"
                      >
                        <Play className="w-3.5 h-3.5 fill-primary-foreground" />
                        <span>Watch</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        removeOfflineItem(item.contentKey);
                        setItems(listOfflineItems());
                      }}
                      aria-label="Remove offline item"
                      className="w-9 h-9 rounded-full bg-white/10 flex items-center justify-center text-muted-foreground hover:text-foreground transition"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}