package com.sarmaxstream.app;

import android.content.Context;
import android.util.Base64;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.URI;
import java.security.KeyFactory;
import java.security.Signature;
import java.security.spec.X509EncodedKeySpec;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Fail-closed authorization gate for torrent downloads.
 *
 * The app accepts only entries in the signed rights catalog shipped in assets.
 * The signature authenticates the catalog issuer; it does NOT independently
 * prove that a copyright claim is true. The issuer must review the evidence URL
 * before signing an entry.
 */
final class RightsAuthorization {
    private static final String ASSET_PATH = "rights/authorized-torrents.json";
    // X.509 SubjectPublicKeyInfo DER for the P-256 public key generated for this project.
    private static final String PUBLIC_KEY_X509_B64 = "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE9BmNsYm2XjbLAZIoxQTCzK2NtEKDbseBuGPhQzGQeLGgKz9d9iN63x1FPSikYRiAZkRXlXV+5cs0q+atCqFK3A==";
    private static final Pattern HEX_HASH = Pattern.compile("(?i)urn:btih:([a-f0-9]{40})(?:&|$)");
    private static final Pattern BASE32_HASH = Pattern.compile("(?i)urn:btih:([a-z2-7]{32})(?:&|$)");

    static final class AuthorizedEntry {
        final String contentKey;
        final String magnet;
        final String infoHash;
        final String title;
        final String mediaType;
        final String rightsUrl;

        AuthorizedEntry(JSONObject row) {
            contentKey = row.optString("contentKey", "");
            magnet = row.optString("magnet", "");
            infoHash = row.optString("infoHash", "").toLowerCase(Locale.ROOT);
            title = row.optString("title", "Authorized media");
            mediaType = row.optString("mediaType", "");
            rightsUrl = row.optString("rightsUrl", "");
        }
    }

    private RightsAuthorization() { }

    static AuthorizedEntry authorize(Context context, String requestedContentKey) throws Exception {
        if (requestedContentKey == null || requestedContentKey.trim().isEmpty()) {
            throw new SecurityException("Missing content identifier.");
        }

        // Missing, unreadable or malformed catalog means NO authorization.
        String envelopeText = readAsset(context, ASSET_PATH);
        JSONObject envelope = new JSONObject(envelopeText);
        String payload = envelope.getString("payload");
        String signature = envelope.getString("signature");
        if (!verify(payload, signature)) {
            throw new SecurityException("The rights catalog signature is invalid.");
        }

        JSONObject catalog = new JSONObject(payload);
        if (catalog.optInt("schema", -1) != 1) {
            throw new SecurityException("Unsupported rights catalog version.");
        }

        JSONArray records = catalog.optJSONArray("records");
        if (records == null) throw new SecurityException("The rights catalog has no records.");

        for (int i = 0; i < records.length(); i++) {
            JSONObject row = records.optJSONObject(i);
            if (row == null || !requestedContentKey.equals(row.optString("contentKey", ""))) continue;

            long now = System.currentTimeMillis() / 1000L;
            long expiresAt = row.optLong("expiresAt", 0L);
            if (expiresAt <= now) throw new SecurityException("This authorization has expired.");

            String mediaType = row.optString("mediaType", "");
            if (!("movie".equals(mediaType) || "tv".equals(mediaType))) {
                throw new SecurityException("Unsupported media type in rights catalog.");
            }
            if ("movie".equals(mediaType) && !requestedContentKey.matches("^movie:[0-9]+$")) {
                throw new SecurityException("Movie authorization key is malformed.");
            }
            if ("tv".equals(mediaType) && !requestedContentKey.matches("^tv:[0-9]+:[1-9][0-9]*:[1-9][0-9]*$")) {
                throw new SecurityException("TV episode authorization key is malformed.");
            }

            String license = row.optString("license", "");
            if (!("public-domain".equals(license) || "cc0".equals(license)
                    || "cc-by".equals(license) || "cc-by-sa".equals(license)
                    || "creator-permission".equals(license) || "owned-by-publisher".equals(license))) {
                throw new SecurityException("The catalog entry does not declare an accepted rights basis.");
            }

            String rightsUrl = row.optString("rightsUrl", "");
            try {
                URI uri = URI.create(rightsUrl);
                if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getHost() == null) {
                    throw new IllegalArgumentException();
                }
            } catch (Exception e) {
                throw new SecurityException("A valid HTTPS rights-evidence URL is required.");
            }

            String magnet = row.optString("magnet", "");
            String expectedHash = row.optString("infoHash", "").toLowerCase(Locale.ROOT);
            if (!magnet.startsWith("magnet:?")) throw new SecurityException("Invalid magnet URI.");
            String actualHash = extractV1Hash(magnet);
            if (actualHash == null || !actualHash.equals(expectedHash)) {
                throw new SecurityException("The magnet info-hash does not match the signed catalog.");
            }

            return new AuthorizedEntry(row);
        }
        throw new SecurityException("No signed authorization exists for this movie or episode.");
    }

    private static boolean verify(String payload, String signatureB64) throws Exception {
        byte[] keyBytes = Base64.decode(PUBLIC_KEY_X509_B64, Base64.DEFAULT);
        X509EncodedKeySpec keySpec = new X509EncodedKeySpec(keyBytes);
        java.security.PublicKey publicKey = KeyFactory.getInstance("EC").generatePublic(keySpec);
        Signature verifier = Signature.getInstance("SHA256withECDSA");
        verifier.initVerify(publicKey);
        verifier.update(payload.getBytes(java.nio.charset.StandardCharsets.UTF_8));
        return verifier.verify(Base64.decode(signatureB64, Base64.DEFAULT));
    }

    private static String readAsset(Context context, String path) throws Exception {
        try (InputStream in = context.getAssets().open(path);
             ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8192];
            int count;
            while ((count = in.read(buffer)) != -1) out.write(buffer, 0, count);
            return out.toString("UTF-8");
        }
    }

    static String extractV1Hash(String magnet) {
        Matcher hex = HEX_HASH.matcher(magnet);
        if (hex.find()) return hex.group(1).toLowerCase(Locale.ROOT);
        Matcher b32 = BASE32_HASH.matcher(magnet);
        if (!b32.find()) return null;
        final String alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
        String value = b32.group(1).toUpperCase(Locale.ROOT);
        StringBuilder out = new StringBuilder(40);
        int buffer = 0, bits = 0;
        for (int i = 0; i < value.length(); i++) {
            int v = alphabet.indexOf(value.charAt(i));
            if (v < 0) return null;
            buffer = (buffer << 5) | v;
            bits += 5;
            if (bits >= 8) {
                bits -= 8;
                int b = (buffer >> bits) & 0xff;
                out.append(String.format(Locale.ROOT, "%02x", b));
            }
        }
        return out.length() == 40 ? out.toString() : null;
    }
}
