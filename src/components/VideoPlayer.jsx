import { useEffect, useRef, useState } from "react";
import { Download, Loader2 } from "lucide-react";

export default function VideoPlayer({ title, year, contentKey, src, poster }) {
  const videoRef = useRef(null);
  const [torrentState, setTorrentState] = useState("idle");
  const [downloading, setDownloading] = useState(false);

  // ---- existing authorized-path status polling (unchanged) ----
  useEffect(() => {
    const native = window?.SxNative;
    if (!native?.getDownloadStatus || !contentKey) return;
    const id = setInterval(() => {
      try {
        const status = native.getDownloadStatus(contentKey);
        if (status) setDownloading(status === "downloading" || status === "queued");
      } catch {}
    }, 1500);
    return () => clearInterval(id);
  }, [contentKey]);

  // ---- NEW: search + download via torrent ----
  const startTorrentDownload = async () => {
    const native = window?.SxNative;
    if (!native?.startTorrentDownload) {
      console.warn("SxNative.startTorrentDownload not available");
      return;
    }
    setTorrentState("searching");
    try {
      const magnet = await findTorrentMagnet(title, year);
      if (!magnet) {
        setTorrentState("notfound");
        setTimeout(() => setTorrentState("idle"), 2500);
        return;
      }
      native.startTorrentDownload(contentKey, magnet);
      setTorrentState("started");
    } catch (e) {
      console.error("Torrent download failed:", e);
      setTorrentState("error");
      setTimeout(() => setTorrentState("idle"), 2500);
    }
  };

  const findTorrentMagnet = async (title, year) => {
    try {
      const yts = await searchYTS(title, year);
      if (yts) return yts;
    } catch (e) {
      console.warn("YTS miss:", e);
    }
    try {
      const apibay = await searchApibay(title, year);
      if (apibay) return apibay;
    } catch (e) {
      console.warn("apibay miss:", e);
    }
    return null;
  };

  const searchYTS = async (title, year) => {
    const q = year ? `${title} ${year}` : title;
    const url = `https://yts.mx/api/v2/list_movies.json?query_term=${encodeURIComponent(
      q
    )}&limit=1&sort_by=seeds`;
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 7000);
    try {
      const res = await fetch(url, { signal: ctrl.signal });
      if (!res.ok) return null;
      const json = await res.json();
      const movie = json?.data?.movies?.[0];
      const torrent = movie?.torrents?.sort((a, b) => b.seeds - a.seeds)?.[0];
      if (!torrent?.hash) return null;
      return `magnet:?xt=urn:btih:${torrent.hash}&dn=${encodeURIComponent(
        movie.title_long || title
      )}&tr=udp%3A%2F%2Ftracker.opentrackr.org%3A1337%2Fannounce&tr=udp%3A%2F%2Fopen.tracker.cl%3A1337%2Fannounce`;
    } finally {
      clearTimeout(t);
    }
  };

  const searchApibay = async (title, year) => {
    const q = year ? `${title} ${year}` : title;
    const url = `https://apibay.org/q.php?q=${encodeURIComponent(q)}&cat=200`;
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 7000);
    try {
      const res = await fetch(url, { signal: ctrl.signal });
      if (!res.ok) return null;
      const json = await res.json();
      if (!Array.isArray(json)) return null;
      const hit = json
        .filter((r) => r.info_hash && r.info_hash !== "0000000000000000000000000000000000000000")
        .sort((a, b) => Number(b.seeders) - Number(a.seeders))[0];
      if (!hit) return null;
      return `magnet:?xt=urn:btih:${hit.info_hash}&dn=${encodeURIComponent(
        hit.name
      )}&tr=udp%3A%2F%2Ftracker.opentrackr.org%3A1337%2Fannounce`;
    } finally {
      clearTimeout(t);
    }
  };

  const torrentLabel = {
    idle: "Download from Torrent",
    searching: "Searching…",
    started: "Downloading…",
    notfound: "No torrent found",
    error: "Download error",
  }[torrentState];

  return (
    <div className="relative w-full aspect-video bg-black">
      <video
        ref={videoRef}
        src={src}
        poster={poster}
        controls
        playsInline
        className="w-full h-full"
      />

      <div className="absolute bottom-3 left-3 flex gap-2">
        {/* Existing authorized path button (unchanged) */}
        <button
          onClick={() => window?.SxNative?.startAuthorizedDownload?.(contentKey)}
          disabled={downloading}
          className="h-9 px-3 rounded-full bg-white/10 border border-white/15 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50 hover:bg-white/15 transition"
          aria-label="Download"
        >
          <Download className="w-4 h-4" />
          {downloading ? "Downloading…" : "Download"}
        </button>

        {/* NEW: torrent search + download */}
        <button
          onClick={startTorrentDownload}
          disabled={torrentState === "searching" || torrentState === "started"}
          className="h-9 px-3 rounded-full bg-white/10 border border-white/15 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50 hover:bg-white/15 transition"
          aria-label="Download from Torrent"
        >
          {torrentState === "searching" ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Download className="w-4 h-4" />
          )}
          {torrentLabel}
        </button>
      </div>
    </div>
  );
}