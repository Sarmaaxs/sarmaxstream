export function formatMegabytes(bytes = 0) {
  const b = Math.max(0, Number(bytes) || 0);
  const mb = b / (1024 * 1024);
  if (mb >= 1024) {
    return `${(mb / 1024).toFixed(2)} GB`;
  }
  return `${mb.toFixed(1)} MB`;
}

export function formatSpeedMb(bytesPerSec = 0) {
  const s = Math.max(0, Number(bytesPerSec) || 0);
  if (s <= 0) return "";
  return `${(s / (1024 * 1024)).toFixed(1)} MB/s`;
}

export function isNativeAppAvailable() {
  const bridge = window.SxNative;
  return Boolean(bridge && (bridge.startOfflineSave || bridge.beginFile));
}

export async function resolveDownloadSources({
  apiBaseUrl,
  type = "movie",
  tmdbId,
  title,
  year,
  season,
  episode,
}) {
  const base = String(apiBaseUrl || "https://api.sarmaxstream.pro.et").replace(/\/+$/, "");
  const params = new URLSearchParams({
    type,
    ...(tmdbId ? { tmdbId: String(tmdbId) } : {}),
    ...(title ? { title: String(title) } : {}),
    ...(year ? { year: String(year) } : {}),
    ...(season ? { season: String(season) } : {}),
    ...(episode ? { episode: String(episode) } : {}),
  });

  const res = await fetch(`${base}/resolve-download?${params.toString()}`);
  if (!res.ok) {
    throw new Error("Unable to prepare offline download");
  }
  return res.json();
}

export function getOfflineStatus(contentKey) {
  const bridge = window.SxNative;
  if (!bridge?.offlineStatus) return null;
  try {
    const raw = bridge.offlineStatus(contentKey);
    return typeof raw === "string" ? JSON.parse(raw) : raw;
  } catch {
    return null;
  }
}

export function listOfflineItems() {
  const bridge = window.SxNative;
  if (!bridge?.listOfflineItems) return [];
  try {
    const raw = bridge.listOfflineItems();
    const list = typeof raw === "string" ? JSON.parse(raw) : raw;
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function removeOfflineItem(contentKey) {
  const bridge = window.SxNative;
  if (!bridge?.removeOfflineItem) return false;
  try {
    return Boolean(bridge.removeOfflineItem(contentKey));
  } catch {
    return false;
  }
}

export function pauseOfflineItem(contentKey) {
  const bridge = window.SxNative;
  if (!bridge?.pauseOfflineSave) return false;
  try {
    return Boolean(bridge.pauseOfflineSave(contentKey));
  } catch {
    return false;
  }
}

export function resumeOfflineItem(contentKey) {
  const bridge = window.SxNative;
  if (!bridge?.resumeOfflineSave) return false;
  try {
    return Boolean(bridge.resumeOfflineSave(contentKey));
  } catch {
    return false;
  }
}

function bytesToBase64(uint8Array) {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < uint8Array.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, uint8Array.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export async function downloadDirectToVault({
  url,
  fileName,
  onBytesProgress,
}) {
  const bridge = window.SxNative;
  if (!bridge?.beginFile || !bridge?.appendFile || !bridge?.endFile) {
    throw new Error("Download the app from Telegram @sarmaxstreamcommunity for offline saving");
  }

  const res = await fetch(url);
  if (!res.ok || !res.body) {
    throw new Error("Unable to download media");
  }

  const total = Number(res.headers.get("content-length") || 0);
  const handleId = bridge.beginFile(fileName, "video/mp4", "video");
  if (handleId < 0) {
    throw new Error("Unable to open offline storage");
  }

  const reader = res.body.getReader();
  let received = 0;
  let lastTime = Date.now();
  let lastBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.length;
      const ok = bridge.appendFile(handleId, bytesToBase64(value));
      if (!ok) {
        throw new Error("Failed saving offline media");
      }
      const now = Date.now();
      const dt = Math.max(0.25, (now - lastTime) / 1000);
      const speed = (received - lastBytes) / dt;
      if (now - lastTime >= 350) {
        lastTime = now;
        lastBytes = received;
      }
      onBytesProgress?.({ downloadedBytes: received, totalBytes: total, speedBytesPerSec: speed });
    }
    const saved = bridge.endFile(handleId, true);
    if (!saved) {
      throw new Error("Unable to finish offline save");
    }
    onBytesProgress?.({ downloadedBytes: received, totalBytes: total || received, speedBytesPerSec: 0 });
    return saved;
  } catch (err) {
    try {
      bridge.endFile(handleId, false);
    } catch {}
    throw err;
  }
}