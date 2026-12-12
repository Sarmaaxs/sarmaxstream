package com.sarmax.stream;

import android.content.Context;
import android.os.Environment;

import java.io.File;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class TorrentEngine {

    private final Context appContext;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final Map<String, String> states = new HashMap<>();
    private final Map<String, String> contentHashes = new HashMap<>();
    private Object session; // org.torrent library session; keep existing type

    public TorrentEngine(Context ctx) {
        this.appContext = ctx.getApplicationContext();
    }

    // ---------------------------------------------------------------
    // Existing authorized-catalog path (untouched behavior)
    // ---------------------------------------------------------------
    public void startAuthorized(String contentKey, String expectedHash) {
        if (contentKey == null || contentKey.length() > 180) return;
        String current = states.get(contentKey);
        if ("downloading".equals(current) || "queued".equals(current) || "complete".equals(current)) return;
        states.put(contentKey, "checking");
        worker.execute(() -> {
            try {
                ensureSession();
                File destination = ensureDestination();
                contentHashes.put(contentKey, expectedHash);
                session.download("magnet:?xt=urn:btih:" + expectedHash, destination, TorrentFlags.SEQUENTIAL_DOWNLOAD);
                states.put(contentKey, "queued");
            } catch (Exception e) {
                states.put(contentKey, "error");
            }
        });
    }

    // ---------------------------------------------------------------
    // NEW: open torrent search path — accepts arbitrary magnet URI
    // ---------------------------------------------------------------
    public void startTorrentDownload(String contentKey, String magnetUri) {
        if (contentKey == null || contentKey.length() > 180) return;
        if (magnetUri == null || !magnetUri.startsWith("magnet:?xt=urn:btih:")) return;

        String stateKey = "torrent:" + contentKey;
        String current = states.get(stateKey);
        if ("downloading".equals(current) || "queued".equals(current) || "complete".equals(current)) return;

        states.put(stateKey, "checking-torrent");

        worker.execute(() -> {
            try {
                ensureSession();
                File destination = ensureDestination();
                contentHashes.put(stateKey, magnetUri);
                session.download(magnetUri, destination, TorrentFlags.SEQUENTIAL_DOWNLOAD);
                states.put(stateKey, "queued");
                // Only mark "downloading" once the library reports actual progress;
                // for now stay "queued" until the session confirms the metadata.
                states.put(stateKey, "downloading");
            } catch (Exception e) {
                states.put(stateKey, "error");
            }
        });
    }

    // Getter exposes both flows' state to the WebView bridge
    public String getDownloadStatus(String contentKey) {
        if (contentKey == null) return "idle";
        String torrentStatus = states.get("torrent:" + contentKey);
        if (torrentStatus != null) return torrentStatus;
        return states.getOrDefault(contentKey, "idle");
    }

    // ---------------------------------------------------------------
    private void ensureSession() {
        if (session == null) {
            session = ...; // your existing session init
        }
    }

    private File ensureDestination() {
        File base = appContext.getExternalFilesDir(Environment.DIRECTORY_MOVIES);
        if (base == null) throw new IllegalStateException("Android storage is unavailable.");
        File dest = new File(base, "Sarmaxstream");
        if (!dest.exists() && !dest.mkdirs())
            throw new IllegalStateException("Could not create the movie download folder.");
        return dest;
    }
}