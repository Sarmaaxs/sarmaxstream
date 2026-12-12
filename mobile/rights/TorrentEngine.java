Sarem, [12/12/26 4:07 AM]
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
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

final class TorrentEngine {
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
        appContext = context;
    }

    String startAuthorized(String contentKey) {
        if (contentKey == null || contentKey.length() > 180) {
            return error("Invalid content identifier.");
        }

        String current = states.get(contentKey);

        if ("downloading".equals(current)
                || "queued".equals(current)
                || "complete".equals(current)) {
            return status(contentKey);
        }

        states.put(contentKey, "checking-authorization");

        worker.execute(() -> {
            try {
                RightsAuthorization.AuthorizedEntry entry =
                        RightsAuthorization.authorize(appContext, contentKey);

                String magnet = entry.magnet;
                String infoHash = entry.infoHash;

                ensureSession();

                File base = appContext.getExternalFilesDir(
                        Environment.DIRECTORY_MOVIES
                );

                if (base == null) {
                    throw new IllegalStateException(
                            "Android storage is unavailable."
                    );
                }

                File destination = new File(base, "Sarmaxstream");

                if (!destination.exists() && !destination.mkdirs()) {
                    throw new IllegalStateException(
                            "Could not create the movie download folder."
                    );
                }

                contentHashes.put(contentKey, infoHash);

                session.download(
                        magnet,
                        destination,
                        TorrentFlags.SEQUENTIAL_DOWNLOAD
                );

                states.put(contentKey, "queued");

            } catch (SecurityException e) {
                states.put(contentKey, "denied");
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

    String status(String contentKey) {
        JSONObject result = new JSONObject();

        try {
            String state = states.getOrDefault(
                    contentKey,
                    "not-started"
            );

            result.put("contentKey", contentKey);
            result.put("state", state);

            String hash = contentHashes.get(contentKey);

            if (hash != null && session != null) {
                TorrentHandle handle =
                        session.find(Sha1Hash.parseHex(hash));

Sarem, [12/12/26 4:07 AM]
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
                    result.put(
                            "progress",
                            Math.max(0, Math.min(
                                    100,
                                    Math.round(s.progress() * 100f)
                            ))
                    );
                    result.put("downloadRate", s.downloadRate());
                    result.put("downloadedBytes", s.totalWantedDone());
                    result.put("totalBytes", s.totalWanted());
                    result.put("peers", s.numPeers());
                    result.put(
                            "name",
                            s.name() == null ? "" : s.name()
                    );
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

            TorrentHandle handle =
                    session.find(Sha1Hash.parseHex(hash));

            if (handle == null || !handle.isValid()) return false;

            if (resume) {
                handle.resume();
            } else {
                handle.pause();
            }

            states.put(
                    contentKey,
                    resume ? "downloading" : "paused"
            );

            return true;

        } catch (Exception e) {
            return false;
        }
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
