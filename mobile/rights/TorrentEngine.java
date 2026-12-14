package com.sarmaxstream.app;

import android.content.Context;

import org.json.JSONObject;
import org.libtorrent4j.SessionManager;
import org.libtorrent4j.Sha1Hash;
import org.libtorrent4j.TorrentFlags;
import org.libtorrent4j.TorrentHandle;
import org.libtorrent4j.TorrentStatus;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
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
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final ScheduledExecutorService poller = Executors.newSingleThreadScheduledExecutor();
    private final Map<String, String> contentHashes = new ConcurrentHashMap<>();
    private final Map<String, String> states = new ConcurrentHashMap<>();
    private final Map<String, String> messages = new ConcurrentHashMap<>();
    private final Map<String, Integer> progressMap = new ConcurrentHashMap<>();
    private volatile SessionManager session;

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
        poller.scheduleAtFixedRate(this::pollDownloads, 2, 2, TimeUnit.SECONDS);
    }

    String startAuthorized(String contentKey) {
        return startTorrentDownload(contentKey, null);
    }

    String startTorrentDownload(String contentKey, String magnetUri) {
        if (contentKey == null || contentKey.isEmpty() || contentKey.length() > 180) {
            return error("Invalid content identifier.");
        }
        if (magnetUri == null || !magnetUri.startsWith("magnet:?xt=urn:btih:")) {
            return error("Invalid magnet URI.");
        }

        String current = states.get(contentKey);
        if ("downloading".equals(current) || "queued".equals(current) || "encrypting".equals(current) || "complete".equals(current)) {
            return status(contentKey);
        }

        states.put(contentKey, "queued");
        messages.put(contentKey, "Queued");
        progressMap.put(contentKey, 0);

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
                messages.put(contentKey, "Downloading to private vault...");
            } catch (Exception e) {
                states.put(contentKey, "error");
                messages.put(contentKey, e.getMessage() != null ? e.getMessage() : "Download failed");
            }
        });

        return status(contentKey);
    }

    private void pollDownloads() {
        if (session == null) return;
        for (Map.Entry<String, String> entry : contentHashes.entrySet()) {
            String contentKey = entry.getKey();
            String hash = entry.getValue();
            String state = states.get(contentKey);
            if ("complete".equals(state) || "encrypting".equals(state)) continue;

            try {
                TorrentHandle handle = session.find(Sha1Hash.parseHex(hash));
                if (handle == null || !handle.isValid()) continue;
                TorrentStatus s = handle.status();
                int pct = Math.max(0, Math.min(100, Math.round(s.progress() * 100f)));
                progressMap.put(contentKey, pct);

                if (s.isFinished() || s.isSeeding()) {
                    states.put(contentKey, "encrypting");
                    messages.put(contentKey, "Encrypting in app storage...");
                    worker.execute(() -> finalizeAndEncrypt(contentKey, handle));
                }
            } catch (Exception ignored) {
            }
        }
    }

    private void finalizeAndEncrypt(String contentKey, TorrentHandle handle) {
        try {
            File stagingDir = ensureStagingDir();
            String torrentName = handle.status().name();
            File target = findLargestMediaFile(stagingDir, torrentName);
            if (target == null || !target.exists()) {
                states.put(contentKey, "error");
                messages.put(contentKey, "Downloaded file not found for encryption");
                return;
            }

            byte[] plainBytes = readAllBytes(target);
            EncryptedMediaStore.encryptToVault(appContext, contentKey, plainBytes);
            deleteRecursive(target);

            progressMap.put(contentKey, 100);
            states.put(contentKey, "complete");
            messages.put(contentKey, "Saved encrypted in app vault");
        } catch (Exception e) {
            states.put(contentKey, "error");
            messages.put(contentKey, "Encryption failed");
        }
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

    private static byte[] readAllBytes(File file) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[65536];
        try (InputStream in = new FileInputStream(file)) {
            int r;
            while ((r = in.read(buf)) != -1) {
                out.write(buf, 0, r);
            }
        }
        return out.toByteArray();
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
        session = manager;
    }

    private File ensureStagingDir() {
        // Strictly inside app-private internal storage (never Gallery / MediaStore / /sdcard)
        File staging = new File(appContext.getFilesDir(), "torrent_staging");
        if (!staging.exists() && !staging.mkdirs()) {
            throw new IllegalStateException("Could not create private staging folder.");
        }
        return staging;
    }

    String status(String contentKey) {
        JSONObject result = new JSONObject();
        try {
            String state = states.getOrDefault(contentKey, "not-started");
            result.put("contentKey", contentKey);
            result.put("state", state);
            result.put("message", messages.getOrDefault(contentKey, ""));
            result.put("progress", progressMap.getOrDefault(contentKey, 0));

            String hash = contentHashes.get(contentKey);
            if (hash != null && session != null && !"complete".equals(state) && !"encrypting".equals(state)) {
                TorrentHandle handle = session.find(Sha1Hash.parseHex(hash));
                if (handle != null && handle.isValid()) {
                    TorrentStatus s = handle.status();
                    int pct = Math.max(0, Math.min(100, Math.round(s.progress() * 100f)));
                    progressMap.put(contentKey, pct);
                    result.put("progress", pct);
                    result.put("downloadRate", s.downloadRate());
                    result.put("downloadedBytes", s.totalWantedDone());
                    result.put("totalBytes", s.totalWanted());
                    result.put("peers", s.numPeers());
                    result.put("name", s.name() == null ? "" : s.name());
                }
            }
        } catch (Exception e) {
            try {
                result.put("state", "error");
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
            } else {
                handle.pause();
            }
            states.put(contentKey, resume ? "downloading" : "paused");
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