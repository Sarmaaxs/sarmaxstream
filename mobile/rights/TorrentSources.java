package com.sarmaxstream.app;

import android.content.Context;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.Locale;

/** Loads local torrent URIs only when the signed rights catalog asset is absent. */
final class TorrentSources {
    private static final String ASSET_PATH = "torrents/torrent-sources.json";

    static final class SourceEntry {
        final String magnet;
        final String infoHash;

        SourceEntry(String magnet, String infoHash) {
            this.magnet = magnet;
            this.infoHash = infoHash;
        }
    }

    private TorrentSources() { }

    static SourceEntry find(Context context, String contentKey) throws Exception {
        String json = readAsset(context);
        JSONObject catalog = new JSONObject(json);
        if (catalog.optInt("schema", -1) != 1) {
            throw new IllegalStateException("Unsupported local torrent source catalog version.");
        }
        JSONArray records = catalog.optJSONArray("records");
        if (records == null) throw new IllegalStateException("Local torrent source catalog has no records.");

        for (int i = 0; i < records.length(); i++) {
            JSONObject row = records.optJSONObject(i);
            if (row == null || !contentKey.equals(row.optString("contentKey", ""))) continue;

            String magnet = row.optString("magnet", "").trim();
            String infoHash = row.optString("infoHash", "").toLowerCase(Locale.ROOT);
            if (!magnet.startsWith("magnet:?")) throw new IllegalArgumentException("Invalid local magnet URI.");
            if (!infoHash.matches("[a-f0-9]{40}")) throw new IllegalArgumentException("Local infoHash must be 40 hexadecimal characters.");
            String actualHash = RightsAuthorization.extractV1Hash(magnet);
            if (actualHash == null || !actualHash.equals(infoHash)) {
                throw new IllegalArgumentException("Local magnet info-hash does not match the source record.");
            }
            return new SourceEntry(magnet, infoHash);
        }
        throw new IllegalStateException("No local torrent URI exists for this content identifier.");
    }

    private static String readAsset(Context context) throws Exception {
        try (InputStream in = context.getAssets().open(ASSET_PATH);
             ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8192];
            int count;
            while ((count = in.read(buffer)) != -1) out.write(buffer, 0, count);
            return out.toString("UTF-8");
        }
    }
}
