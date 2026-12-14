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
    throw new Error(`Resolver failed (${res.status})`);
  }
  return res.json();
}

function bytesToBase64(uint8Array) {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < uint8Array.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, uint8Array.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export async function downloadDirectMp4ToNative({ url, fileName, onProgress }) {
  const bridge = window.SxNative;
  if (!bridge?.beginFile || !bridge?.appendFile || !bridge?.endFile) {
    throw new Error("Native file bridge unavailable");
  }

  const res = await fetch(url);
  if (!res.ok || !res.body) {
    throw new Error(`Direct stream download failed (${res.status})`);
  }

  const total = Number(res.headers.get("content-length") || 0);
  const handleId = bridge.beginFile(fileName, "video/mp4", "video");
  if (handleId < 0) {
    throw new Error("Could not open private file handle");
  }

  const reader = res.body.getReader();
  let received = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.length;
      const ok = bridge.appendFile(handleId, bytesToBase64(value));
      if (!ok) {
        throw new Error("Failed writing chunk to app storage");
      }
      if (total > 0 && onProgress) {
        onProgress(Math.min(99, Math.round((received / total) * 100)));
      }
    }
    const saved = bridge.endFile(handleId, true);
    if (!saved) {
      throw new Error("Failed finalizing encrypted file");
    }
    onProgress?.(100);
    return saved;
  } catch (err) {
    try {
      bridge.endFile(handleId, false);
    } catch {}
    throw err;
  }
}