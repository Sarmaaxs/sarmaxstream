export async function checkForApkUpdate(currentVersionCode = 0, manifestUrl) {
  const url =
    manifestUrl ||
    `${String(import.meta.env.VITE_API_URL || "https://api.sarmaxstream.pro.et").replace(/\/+$/, "")}/apk-latest.json`;

  try {
    const res = await fetch(`${url}?t=${Date.now()}`, { cache: "no-store" });
    if (!res.ok) return null;
    const data = await res.json();
    const remoteCode = Number(data?.versionCode || 0);
    if (remoteCode > Number(currentVersionCode || 0) && data?.apkUrl) {
      return {
        versionCode: remoteCode,
        versionName: String(data.versionName || `1.0.${remoteCode}`),
        apkUrl: String(data.apkUrl),
      };
    }
    return null;
  } catch {
    return null;
  }
}