package com.sarmaxstream.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.PowerManager;

import org.json.JSONArray;
import org.json.JSONObject;
import org.libtorrent4j.Priority;
import org.libtorrent4j.SessionManager;
import org.libtorrent4j.Sha1Hash;
import org.libtorrent4j.TorrentFlags;
import org.libtorrent4j.TorrentHandle;
import org.libtorrent4j.TorrentInfo;
import org.libtorrent4j.TorrentStatus;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.Iterator;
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
    private static final String PREFS_NAME = "sx_downloads_state";
    private static final String PREFS_JOBS_KEY = "active_jobs_json";

    private static volatile TorrentEngine instance;

    private final Context appContext;
    private final SharedPreferences prefs;
    private final ExecutorService worker = Executors.newCachedThreadPool();
    private final ScheduledExecutorService poller = Executors.newSingleThreadScheduledExecutor();
    private final Map<String, String> contentMagnets = new ConcurrentHashMap<>();
    private final Map<String, String> contentHashes = new ConcurrentHashMap<>();
    private final Map<String, String> titles = new ConcurrentHashMap<>();
    private final Map<String, String> states = new ConcurrentHashMap<>();
    private final Map<String, String> messages = new ConcurrentHashMap<>();
    private final Map<String, Long> downloadedBytesMap = new ConcurrentHashMap<>();
    private final Map<String, Long> totalBytesMap = new ConcurrentHashMap<>();
    private final Map<String, Long> speedBytesPerSecMap = new ConcurrentHashMap<>();
    private volatile SessionManager session;
    private PowerManager.WakeLock wakeLock;

    private ServerSocket streamServer;
    private volatile String activeStreamHash;
    private volatile boolean streamingActive;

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
        this.prefs = this.appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        restorePersistedJobs();
        poller.scheduleAtFixedRate(this::pollDownloads, 1000, 1000, TimeUnit.MILLISECONDS);
    }

    private void restorePersistedJobs() {
        String raw = prefs.getString(PREFS_JOBS_KEY, null);
        if (raw == null || raw.isEmpty()) return;
        try {
            JSONObject root = new JSONObject(raw);
            Iterator<String> keys = root.keys();
            boolean anyToResume = false;
            while (keys.hasNext()) {
                String key = keys.next();
                JSONObject job = root.optJSONObject(key);
                if (job == null) continue;
                String magnet = job.optString("magnet", "");
                String title = job.optString("title", key);
                String st = job.optString("state", "downloading");
                long done = job.optLong("downloadedBytes", 0L);
                long total = job.optLong("totalBytes", 0L);

                if (EncryptedMediaStore.existsInVault(appContext, key)) {
                    long vSize = EncryptedMediaStore.getVaultFile(appContext, key).length();
                    states.put(key, "complete");
                    titles.put(key, title);
                    downloadedBytesMap.put(key, vSize);
                    totalBytesMap.put(key, vSize);
                    messages.put(key, "Downloaded");
                    continue;
                }

                if (!magnet.startsWith("magnet:?xt=urn:btih:")) continue;
                contentMagnets.put(key, magnet);
                titles.put(key, title);
                downloadedBytesMap.put(key, done);
                totalBytesMap.put(key, total);
                speedBytesPerSecMap.put(key, 0L);

                if ("paused".equals(st)) {
                    states.put(key, "paused");
                    messages.put(key, "Paused");
                } else {
                    states.put(key, "downloading");
                    messages.put(key, "Resuming...");
                    anyToResume = true;
                }
            }
            persistJobs();
            if (anyToResume) {
                updateWakeLock(true);
                DownloadForegroundService.updateProgress(appContext, "Sarmaxstream", "Resuming download...", 0, true);
                worker.execute(() -> {
                    ensureSession();
                    for (Map.Entry<String, String> e : contentMagnets.entrySet()) {
                        String k = e.getKey();
                        if ("downloading".equals(states.get(k))) {
                            enqueueMagnet(k, e.getValue());
                        }
                    }
                });
            }
        } catch (Exception ignored) {
        }
    }

    private void persistJobs() {
        try {
            JSONObject root = new JSONObject();
            for (Map.Entry<String, String> entry : contentMagnets.entrySet()) {
                String key = entry.getKey();
                String st = states.get(key);
                if ("complete".equals(st) || st == null) continue;
                JSONObject job = new JSONObject();
                job.put("magnet", entry.getValue());
                job.put("title", titles.getOrDefault(key, key));
                job.put("state", st);
                job.put("downloadedBytes", downloadedBytesMap.getOrDefault(key, 0L));
                job.put("totalBytes", totalBytesMap.getOrDefault(key, 0L));
                root.put(key, job);
            }
            prefs.edit().putString(PREFS_JOBS_KEY, root.toString()).apply();
        } catch (Exception ignored) {
        }
    }

    private synchronized void updateWakeLock(boolean hasActive) {
        try {
            if (hasActive) {
                if (wakeLock == null) {
                    PowerManager pm = (PowerManager) appContext.getSystemService(Context.POWER_SERVICE);
                    if (pm != null) {
                        wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "sarmaxstream:bg_dl");
                        wakeLock.setReferenceCounted(false);
                    }
                }
                if (wakeLock != null && !wakeLock.isHeld()) {
                    wakeLock.acquire(4L * 60L * 60L * 1000L);
                }
            } else if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
            }
        } catch (Exception ignored) {
        }
    }

    synchronized String startServer4Stream(String magnetUri) {
        JSONObject out = new JSONObject();
        try {
            if (magnetUri == null || !magnetUri.startsWith("magnet:?xt=urn:btih:")) {
                out.put("ok", false);
                out.put("error", "Stream unavailable");
                return out.toString();
            }

            ensureSession();
            File cacheDir = new File(appContext.getCacheDir(), "server4_stream");
            if (!cacheDir.exists()) //noinspection ResultOfMethodCallIgnored
                cacheDir.mkdirs();

            String hash = extractBtihHex(magnetUri);
            if (hash == null) {
                out.put("ok", false);
                out.put("error", "Stream unavailable");
                return out.toString();
            }

            activeStreamHash = hash;
            streamingActive = true;
            session.download(magnetUri, cacheDir, TorrentFlags.SEQUENTIAL_DOWNLOAD);

            if (streamServer == null || streamServer.isClosed()) {
                streamServer = new ServerSocket(0, 16, InetAddress.getByName("127.0.0.1"));
                final ServerSocket srv = streamServer;
                worker.execute(() -> acceptLoop(srv, cacheDir));
            }

            int port = streamServer.getLocalPort();
            out.put("ok", true);
            out.put("url", "http://127.0.0.1:" + port + "/stream.mp4");
        } catch (Exception e) {
            try {
                out.put("ok", false);
                out.put("error", "Unable to start Server 4");
            } catch (Exception ignored) {
            }
        }
        return out.toString();
    }

    synchronized void stopServer4Stream() {
        streamingActive = false;
        activeStreamHash = null;
    }

    private void acceptLoop(ServerSocket server, File cacheDir) {
        while (!server.isClosed()) {
            try {
                Socket client = server.accept();
                worker.execute(() -> handleHttpStream(client, cacheDir));
            } catch (Exception e) {
                if (server.isClosed()) break;
            }
        }
    }

    private void handleHttpStream(Socket socket, File cacheDir) {
        try (Socket s = socket;
             InputStream rawIn = new BufferedInputStream(s.getInputStream());
             OutputStream rawOut = new BufferedOutputStream(s.getOutputStream())) {

            String req = readHttpHeaders(rawIn);
            if (req.isEmpty()) return;

            long rangeStart = 0;
            long rangeEnd = -1;
            for (String line : req.split("\r\n")) {
                if (line.toLowerCase(Locale.ROOT).startsWith("range:")) {
                    String val = line.substring(6).trim();
                    if (val.startsWith("bytes=")) {
                        String[] parts = val.substring(6).split("-", 2);
                        if (!parts[0].isEmpty()) rangeStart = Long.parseLong(parts[0].trim());
                        if (parts.length > 1 && !parts[1].isEmpty()) rangeEnd = Long.parseLong(parts[1].trim());
                    }
                }
            }

            TorrentHandle handle = null;
            TorrentInfo ti = null;
            for (int i = 0; i < 60 && streamingActive; i++) {
                String h = activeStreamHash;
                if (h != null && session != null) {
                    handle = session.find(Sha1Hash.parseHex(h));
                    if (handle != null && handle.isValid()) {
                        ti = handle.torrentFile();
                        if (ti != null && ti.numFiles() > 0) break;
                    }
                }
                Thread.sleep(250);
            }

            if (handle == null || ti == null) {
                rawOut.write("HTTP/1.1 503 Service Unavailable\r\nContent-Length: 0\r\n\r\n".getBytes(StandardCharsets.US_ASCII));
                rawOut.flush();
                return;
            }

            int bestIdx = 0;
            long bestSize = -1;
            for (int i = 0; i < ti.numFiles(); i++) {
                long sz = ti.files().fileSize(i);
                String name = ti.files().fileName(i).toLowerCase(Locale.ROOT);
                if (name.endsWith(".mp4") || name.endsWith(".mkv") || name.endsWith(".webm")) {
                    if (sz > bestSize) {
                        bestSize = sz;
                        bestIdx = i;
                    }
                } else if (bestSize < 0 && sz > bestSize) {
                    bestSize = sz;
                    bestIdx = i;
                }
            }

            Priority selectedPriority = Priority.fromSwig(1);
            for (int i = 0; i < ti.numFiles(); i++) {
                handle.filePriority(i, i == bestIdx ? selectedPriority : Priority.IGNORE);
            }

            long totalSize = ti.files().fileSize(bestIdx);
            if (rangeEnd < 0 || rangeEnd >= totalSize) {
                rangeEnd = totalSize - 1;
            }
            long contentLength = Math.max(0, rangeEnd - rangeStart + 1);
            File mediaFile = new File(cacheDir, ti.files().filePath(bestIdx));

            int pieceLen = ti.pieceLength();
            int numPieces = ti.numPieces();
            long fileOffset = ti.files().fileOffset(bestIdx);

            String headers =
                    "HTTP/1.1 206 Partial Content\r\n" +
                    "Content-Type: video/mp4\r\n" +
                    "Accept-Ranges: bytes\r\n" +
                    "Content-Range: bytes " + rangeStart + "-" + rangeEnd + "/" + totalSize + "\r\n" +
                    "Content-Length: " + contentLength + "\r\n" +
                    "Connection: close\r\n\r\n";
            rawOut.write(headers.getBytes(StandardCharsets.US_ASCII));
            rawOut.flush();

            byte[] buf = new byte[64 * 1024];
            long pos = rangeStart;
            while (pos <= rangeEnd && streamingActive && handle.isValid()) {
                int piece = (int) ((fileOffset + pos) / pieceLen);
                if (piece >= 0 && piece < numPieces && !handle.havePiece(piece)) {
                    for (int p = piece; p < Math.min(numPieces, piece + 8); p++) {
                        if (!handle.havePiece(p)) {
                            handle.piecePriority(p, Priority.TOP_PRIORITY);
                            handle.setPieceDeadline(p, (p - piece) * 150);
                        }
                    }
                    Thread.sleep(150);
                    continue;
                }

                if (!mediaFile.exists()) {
                    Thread.sleep(150);
                    continue;
                }

                try (RandomAccessFile raf = new RandomAccessFile(mediaFile, "r")) {
                    raf.seek(pos);
                    int toRead = (int) Math.min(buf.length, rangeEnd - pos + 1);
                    int n = raf.read(buf, 0, toRead);
                    if (n <= 0) {
                        Thread.sleep(100);
                        continue;
                    }
                    rawOut.write(buf, 0, n);
                    rawOut.flush();
                    pos += n;
                }
            }
        } catch (Exception ignored) {
        }
    }

    private static String readHttpHeaders(InputStream in) throws Exception {
        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        int curr;
        int state = 0;
        while ((curr = in.read()) != -1) {
            baos.write(curr);
            if (state == 0 && curr == '\r') state = 1;
            else if (state == 1 && curr == '\n') state = 2;
            else if (state == 2 && curr == '\r') state = 3;
            else if (state == 3 && curr == '\n') break;
            else state = 0;
            if (baos.size() > 16384) break;
        }
        return baos.toString(StandardCharsets.UTF_8.name());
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

        String label = (displayTitle != null && !displayTitle.isEmpty()) ? displayTitle : contentKey;
        titles.put(contentKey, label);
        contentMagnets.put(contentKey, magnetUri);
        states.put(contentKey, "queued");
        messages.put(contentKey, "Starting...");
        downloadedBytesMap.put(contentKey, 0L);
        totalBytesMap.put(contentKey, 0L);
        speedBytesPerSecMap.put(contentKey, 0L);
        persistJobs();
        updateWakeLock(true);
        DownloadForegroundService.updateProgress(appContext, label, "Starting download...", 0, true);

        worker.execute(() -> enqueueMagnet(contentKey, magnetUri));

        return status(contentKey);
    }

    private void enqueueMagnet(String contentKey, String magnetUri) {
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
            persistJobs();
        } catch (Exception e) {
            states.put(contentKey, "error");
            messages.put(contentKey, "Download interrupted");
            persistJobs();
            refreshBackgroundState();
        }
    }

    private void refreshBackgroundState() {
        String activeKey = null;
        for (Map.Entry<String, String> e : states.entrySet()) {
            String st = e.getValue();
            if ("downloading".equals(st) || "queued".equals(st) || "protecting".equals(st)) {
                activeKey = e.getKey();
                break;
            }
        }
        if (activeKey == null) {
            updateWakeLock(false);
            DownloadForegroundService.stopService(appContext);
            return;
        }
        updateWakeLock(true);
        String title = titles.getOrDefault(activeKey, "Sarmaxstream");
        long done = downloadedBytesMap.getOrDefault(activeKey, 0L);
        long total = totalBytesMap.getOrDefault(activeKey, 0L);
        long speed = speedBytesPerSecMap.getOrDefault(activeKey, 0L);
        int pct = total > 0 ? (int) Math.max(0, Math.min(100, (done * 100L) / total)) : 0;
        String doneMb = String.format(Locale.US, "%.1f MB", done / (1024.0 * 1024.0));
        String totalMb = total > 0 ? String.format(Locale.US, "%.1f MB", total / (1024.0 * 1024.0)) : "";
        String speedStr = speed > 0 ? String.format(Locale.US, " · %.1f MB/s", speed / (1024.0 * 1024.0)) : "";
        String detail = total > 0 ? (doneMb + " / " + totalMb + speedStr) : (doneMb + speedStr);
        DownloadForegroundService.updateProgress(appContext, title, detail, pct, total <= 0);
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
                    persistJobs();
                    worker.execute(() -> finalizeAndProtect(contentKey, handle));
                }
            } catch (Exception ignored) {
            }
        }
        persistJobs();
        refreshBackgroundState();
    }

    private void finalizeAndProtect(String contentKey, TorrentHandle handle) {
        try {
            File stagingDir = ensureStagingDir();
            String torrentName = handle.status().name();
            File target = findLargestMediaFile(stagingDir, torrentName);
            if (target == null || !target.exists()) {
                states.put(contentKey, "error");
                messages.put(contentKey, "Unable to save");
                persistJobs();
                refreshBackgroundState();
                return;
            }

            long size = target.length();
            EncryptedMediaStore.encryptFileToVault(appContext, contentKey, target);
            deleteRecursive(target);

            contentMagnets.remove(contentKey);
            downloadedBytesMap.put(contentKey, size);
            totalBytesMap.put(contentKey, size);
            speedBytesPerSecMap.put(contentKey, 0L);
            states.put(contentKey, "complete");
            messages.put(contentKey, "Downloaded");
            persistJobs();
        } catch (Exception e) {
            states.put(contentKey, "error");
            messages.put(contentKey, "Unable to save");
            persistJobs();
        } finally {
            refreshBackgroundState();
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
        contentMagnets.remove(contentKey);
        persistJobs();
        File f = EncryptedMediaStore.getVaultFile(appContext, contentKey);
        //noinspection ResultOfMethodCallIgnored
        boolean deleted = !f.exists() || f.delete();
        refreshBackgroundState();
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
            if (hash != null && session != null) {
                TorrentHandle handle = session.find(Sha1Hash.parseHex(hash));
                if (handle != null && handle.isValid()) {
                    if (resume) handle.resume();
                    else handle.pause();
                }
            } else if (resume && contentMagnets.containsKey(contentKey)) {
                worker.execute(() -> enqueueMagnet(contentKey, contentMagnets.get(contentKey)));
            }
            states.put(contentKey, resume ? "downloading" : "paused");
            messages.put(contentKey, resume ? "Downloading" : "Paused");
            persistJobs();
            refreshBackgroundState();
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
