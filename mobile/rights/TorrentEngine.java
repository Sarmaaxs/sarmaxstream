package com.sarmaxstream.app;

import android.content.Context;
import android.os.PowerManager;

import org.json.JSONArray;
import org.json.JSONObject;
import org.libtorrent4j.SessionManager;
import org.libtorrent4j.Sha1Hash;
import org.libtorrent4j.TorrentFlags;
import org.libtorrent4j.TorrentHandle;
import org.libtorrent4j.TorrentStatus;

import java.io.File;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

final class TorrentEngine {

    private static final Pattern BTIH_HEX_PATTERN =
            Pattern.compile("urn:btih:([0-9a-fA-F]{40})");

    private static volatile TorrentEngine instance;

    private final Context appContext;
    private final ExecutorService worker = Executors.newCachedThreadPool();
    private final ScheduledExecutorService poller = Executors.newSingleThreadScheduledExecutor();
    private final Map<String, String> contentHashes = new ConcurrentHashMap<>();
    private final Map<String, String> titles = new ConcurrentHashMap<>();
    private final Map<String, String> states = new ConcurrentHashMap<>();
    private final Map<String, String> messages = new ConcurrentHashMap<>();
    private final Map<String, Long> downloadedBytesMap = new ConcurrentHashMap<>();
    private final Map<String, Long> totalBytesMap = new ConcurrentHashMap<>();
    private final Map<String, Long> speedBytesPerSecMap = new ConcurrentHashMap<>();
    private volatile SessionManager session;
    private PowerManager.WakeLock wakeLock;

    static TorrentEngine get(Context context) {
        if (instance == null) {
            synchronized (TorrentEngine.class) {
                if (instance == null) {
                    instance = new TorrentEngine(context.getApplicationContext());
                }
            }
        }
        return instance;
    }

    private TorrentEngine(Context context) {
        this.appContext = context.getApplicationContext();
        poller.scheduleAtFixedRate(this::pollDownloads, 1000, 1000, TimeUnit.MILLISECONDS);
    }

    private synchronized void updateWakeLock(boolean hasActive) {
        try {
            if (hasActive) {
                if (wakeLock == null) {
                    PowerManager pm = (PowerManager) appContext.getSystemService(Context.POWER_SERVICE);
                    if (pm != null) {
                        wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "sarmaxstream:offline_dl");
                        wakeLock.setReferenceCounted(false);
                    }
                }
                if (wakeLock != null && !wakeLock.isHeld()) {
                    wakeLock.acquire(2L * 60L * 60L * 1000L);
                }
            } else if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
            }
        } catch (Exception ignored) {
        }
    }

    String startAuthorized(String contentKey) {
        return startTorrentDownload(contentKey, null, null);
    }

    String startTorrentDownload(String contentKey, String magnetUri) {
        return startTorrentDownload(contentKey, magnetUri, null);
    }

    String startTorrentDownload(String contentKey, String magnetUri, String displayTitle) {
        if (contentKey == null || contentKey.isEmpty() || contentKey.length() > 180) {
            return error("Invalid item.");
        }
        if (magnetUri == null || !magnetUri.startsWith("magnet:?xt=urn:btih:")) {
            return error("Unavailable for download.");
        }

        String current = states.get(contentKey);
        if ("downloading".equals(current) || "queued".equals(current) || "protecting".equals(current) || "complete".equals(current)) {
            return status(contentKey);
        }

        if (displayTitle != null && !displayTitle.isEmpty()) {
            titles.put(contentKey, displayTitle);
        }
        states.put(contentKey, "queued");
        messages.put(contentKey, "Starting...");
        downloadedBytesMap.put(contentKey, 0L);
        totalBytesMap.put(contentKey, 0L);
        speedBytesPerSecMap.put(contentKey, 0L);
        updateWakeLock(true);

        worker.execute(() -> {
            try {
                ensureSession();
                File stagingDir = ensureStagingDir();

                String infoHash = extractBtihHex(magnetUri);
                if (infoHash != null) {
                    contentHashes.put(contentKey, infoHash);
                }

                session.download(magnetUri, stagingDir, TorrentFlags.SEQUENTIAL_DOWNLOAD);
                states.put(contentKey, "downloading");
                messages.put(contentKey, "Downloading");
            } catch (Exception e) {
                states.put(contentKey, "error");
                messages.put(contentKey, "Download interrupted");
                refreshWakeLockState();
            }
        });

        return status(contentKey);
    }

    private void refreshWakeLockState() {
        boolean anyActive = false;
        for (String st : states.values()) {
            if ("downloading".equals(st) || "queued".equals(st) || "protecting".equals(st)) {
                anyActive = true;
                break;
            }
        }
        updateWakeLock(anyActive);
    }

    private void pollDownloads() {
        if (session == null) return;
        for (Map.Entry<String, String> entry : contentHashes.entrySet()) {
            String contentKey = entry.getKey();
            String hash = entry.getValue();
            String state = states.get(contentKey);
            if ("complete".equals(state) || "protecting".equals(state)) continue;

            try {
                TorrentHandle handle = session.find(Sha1Hash.parseHex(hash));
                if (handle == null || !handle.isValid()) continue;
                TorrentStatus s = handle.status();

                long done = Math.max(0L, s.totalWantedDone());
                long total = Math.max(0L, s.totalWanted());
                long rate = Math.max(0L, s.downloadRate());
                downloadedBytesMap.put(contentKey, done);
                totalBytesMap.put(contentKey, total);
                speedBytesPerSecMap.put(contentKey, rate);
                if (s.name() != null && !s.name().isEmpty() && !titles.containsKey(contentKey)) {
                    titles.put(contentKey, s.name());
                }

                if (s.isFinished() || s.isSeeding()) {
                    downloadedBytesMap.put(contentKey, total > 0 ? total : done);
                    speedBytesPerSecMap.put(contentKey, 0L);
                    states.put(contentKey, "protecting");
                    messages.put(contentKey, "Saving offline...");
                    worker.execute(() -> finalizeAndProtect(contentKey, handle));
                }
            } catch (Exception ignored) {
            }
        }
        refreshWakeLockState();
    }

    private void finalizeAndProtect(String contentKey, TorrentHandle handle) {
        try {
            File stagingDir = ensureStagingDir();
            String torrentName = handle.status().name();
            File target = findLargestMediaFile(stagingDir, torrentName);
            if (target == null || !target.exists()) {
                states.put(contentKey, "error");
                messages.put(contentKey, "Unable to save");
                refreshWakeLockState();
                return;
            }

            long size = target.length();
            EncryptedMediaStore.encryptFileToVault(appContext, contentKey, target);
            deleteRecursive(target);

            downloadedBytesMap.put(contentKey, size);
            totalBytesMap.put(contentKey, size);
            speedBytesPerSecMap.put(contentKey, 0L);
            states.put(contentKey, "complete");
            messages.put(contentKey, "Downloaded");
        } catch (Exception e) {
            states.put(contentKey, "error");
            messages.put(contentKey, "Unable to save");
        } finally {
            refreshWakeLockState();
        }
    }

    String listOfflineItems() {
        JSONArray arr = new JSONArray();
        try {
            File vaultDir = new File(appContext.getFilesDir(), "vault");
            File[] files = vaultDir.listFiles();
            if (files != null) {
                for (File f : files) {
                    if (!f.isFile() || !f.getName().endsWith(".sxenc")) continue;
                    String key = f.getName().substring(0, f.getName().length() - 6);
                    JSONObject item = new JSONObject();
                    item.put("contentKey", key);
                    item.put("title", titles.getOrDefault(key, key));
                    item.put("state", "complete");
                    item.put("downloadedBytes", f.length());
                    item.put("totalBytes", f.length());
                    item.put("speedBytesPerSec", 0L);
                    item.put("message", "Downloaded");
                    arr.put(item);
                }
            }
            for (Map.Entry<String, String> st : states.entrySet()) {
                String key = st.getKey();
                if ("complete".equals(st.getValue())) continue;
                JSONObject item = new JSONObject();
                item.put("contentKey", key);
                item.put("title", titles.getOrDefault(key, key));
                item.put("state", st.getValue());
                item.put("downloadedBytes", downloadedBytesMap.getOrDefault(key, 0L));
                item.put("totalBytes", totalBytesMap.getOrDefault(key, 0L));
                item.put("speedBytesPerSec", speedBytesPerSecMap.getOrDefault(key, 0L));
                item.put("message", messages.getOrDefault(key, ""));
                arr.put(item);
            }
        } catch (Exception ignored) {
        }
        return arr.toString();
    }

    boolean removeOfflineItem(String contentKey) {
        if (contentKey == null || contentKey.isEmpty()) return false;
        states.remove(contentKey);
        messages.remove(contentKey);
        downloadedBytesMap.remove(contentKey);
        totalBytesMap.remove(contentKey);
        speedBytesPerSecMap.remove(contentKey);
        contentHashes.remove(contentKey);
        File f = EncryptedMediaStore.getVaultFile(appContext, contentKey);
        //noinspection ResultOfMethodCallIgnored
        boolean deleted = !f.exists() || f.delete();
        refreshWakeLockState();
        return deleted;
    }

    private File findLargestMediaFile(File root, String preferredName) {
        if (preferredName != null && !preferredName.isEmpty()) {
            File exact = new File(root, preferredName);
            if (exact.isFile()) return exact;
            if (exact.isDirectory()) {
                File best = largestFileIn(exact);
                if (best != null) return best;
            }
        }
        return largestFileIn(root);
    }

    private File largestFileIn(File dir) {
        File[] files = dir.listFiles();
        if (files == null) return null;
        File best = null;
        long bestSize = -1;
        for (File f : files) {
            if (f.isDirectory()) {
                File nested = largestFileIn(f);
                if (nested != null && nested.length() > bestSize) {
                    best = nested;
                    bestSize = nested.length();
                }
            } else if (f.length() > bestSize) {
                best = f;
                bestSize = f.length();
            }
        }
        return best;
    }

    private static void deleteRecursive(File f) {
        if (f == null || !f.exists()) return;
        if (f.isDirectory()) {
            File[] children = f.listFiles();
            if (children != null) {
                for (File c : children) deleteRecursive(c);
            }
        }
        //noinspection ResultOfMethodCallIgnored
        f.delete();
    }

    private synchronized void ensureSession() {
        if (session != null) return;
        SessionManager manager = new SessionManager();
        manager.start();
        manager.startDht();
        manager.startLsd();
        manager.startUpnp();
        manager.startNatpmp();
        session = manager;
    }

    private File ensureStagingDir() {
        File staging = new File(appContext.getFilesDir(), "media_staging");
        if (!staging.exists() && !staging.mkdirs()) {
            throw new IllegalStateException("Could not create folder.");
        }
        return staging;
    }

    String status(String contentKey) {
        JSONObject result = new JSONObject();
        try {
            String state = states.getOrDefault(contentKey, "idle");
            long done = downloadedBytesMap.getOrDefault(contentKey, 0L);
            long total = totalBytesMap.getOrDefault(contentKey, 0L);
            long speed = speedBytesPerSecMap.getOrDefault(contentKey, 0L);

            if (EncryptedMediaStore.existsInVault(appContext, contentKey)) {
                long vSize = EncryptedMediaStore.getVaultFile(appContext, contentKey).length();
                state = "complete";
                done = vSize;
                total = vSize;
                speed = 0L;
            }

            result.put("contentKey", contentKey);
            result.put("title", titles.getOrDefault(contentKey, contentKey));
            result.put("state", state);
            result.put("message", messages.getOrDefault(contentKey, "complete".equals(state) ? "Downloaded" : ""));
            result.put("downloadedBytes", done);
            result.put("totalBytes", total);
            result.put("speedBytesPerSec", speed);
        } catch (Exception e) {
            try {
                result.put("state", "error");
                result.put("message", "Unable to check status");
            } catch (Exception ignored) {
            }
        }
        return result.toString();
    }

    boolean pause(String contentKey) {
        return control(contentKey, false);
    }

    boolean resume(String contentKey) {
        return control(contentKey, true);
    }

    private boolean control(String contentKey, boolean resume) {
        try {
            String hash = contentHashes.get(contentKey);
            if (hash == null || session == null) return false;
            TorrentHandle handle = session.find(Sha1Hash.parseHex(hash));
            if (handle == null || !handle.isValid()) return false;
            if (resume) {
                handle.resume();
                updateWakeLock(true);
            } else {
                handle.pause();
                refreshWakeLockState();
            }
            states.put(contentKey, resume ? "downloading" : "paused");
            messages.put(contentKey, resume ? "Downloading" : "Paused");
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    private static String extractBtihHex(String magnetUri) {
        Matcher m = BTIH_HEX_PATTERN.matcher(magnetUri);
        if (m.find()) {
            return m.group(1).toLowerCase(Locale.ROOT);
        }
        return null;
    }

    private static String error(String message) {
        JSONObject result = new JSONObject();
        try {
            result.put("state", "error");
            result.put("message", message);
        } catch (Exception ignored) {
        }
        return result.toString();
    }
}