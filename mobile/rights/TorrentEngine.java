package com.sarmaxstream.app;

import android.content.Context;
import android.os.Environment;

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
import java.util.regex.Matcher;
import java.util.regex.Pattern;

final class TorrentEngine {

    private static final Pattern BTIH_HEX_PATTERN =
            Pattern.compile("urn:btih:([0-9a-fA-F]{40})");

    private static volatile TorrentEngine instance;

    private final Context appContext;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final Map<String, String> contentHashes = new ConcurrentHashMap<>();
    private final Map<String, String> states = new ConcurrentHashMap<>();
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
    }

    // Compatibility entry point if MainActivity calls startAuthorized(contentKey)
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
        if ("downloading".equals(current) || "queued".equals(current) || "complete".equals(current)) {
            return status(contentKey);
        }

        states.put(contentKey, "queued");

        worker.execute(() -> {
            try {
                ensureSession();
                File destination = ensureDestination();

                String infoHash = extractBtihHex(magnetUri);
                if (infoHash != null) {
                    contentHashes.put(contentKey, infoHash);
                }

                session.download(magnetUri, destination, TorrentFlags.SEQUENTIAL_DOWNLOAD);
                states.put(contentKey, "downloading");
            } catch (Exception e) {
                states.put(contentKey, "error");
            }
        });

        return status(contentKey);
    }

    private synchronized void ensureSession() {
        if (session != null) return;
        SessionManager manager = new SessionManager();
        manager.start();
        manager.startDht();
        session = manager;
    }

    private File ensureDestination() {
        File base = appContext.getExternalFilesDir(Environment.DIRECTORY_MOVIES);
        if (base == null) {
            throw new IllegalStateException("Android storage is unavailable.");
        }
        File destination = new File(base, "Sarmaxstream");
        if (!destination.exists() && !destination.mkdirs()) {
            throw new IllegalStateException("Could not create the movie download folder.");
        }
        return destination;
    }

    String status(String contentKey) {
        JSONObject result = new JSONObject();
        try {
            String state = states.getOrDefault(contentKey, "not-started");
            result.put("contentKey", contentKey);
            result.put("state", state);

            String hash = contentHashes.get(contentKey);
            if (hash != null && session != null) {
                TorrentHandle handle = session.find(Sha1Hash.parseHex(hash));
                if (handle != null && handle.isValid()) {
                    TorrentStatus s = handle.status();
                    if (s.isFinished() || s.isSeeding()) {
                        state = "complete";
                        states.put(contentKey, state);
                    } else if (!"paused".equals(state)) {
                        state = "downloading";
                        states.put(contentKey, state);
                    }
                    result.put("state", state);
                    result.put("progress", Math.max(0, Math.min(100, Math.round(s.progress() * 100f))));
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
