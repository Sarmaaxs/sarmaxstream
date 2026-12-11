# SarmaxStream: Android torrent downloads and rights authorization

## Scope of this implementation

This change adds a native Android BitTorrent download path for **catalogued, authorized content**. It does not add torrent-indexer searching, does not discover a torrent for every TMDB title automatically, and does not replace the existing VidLink/other web playback servers with torrent streaming. A title or individual TV episode is downloadable only after its exact content key is included in the signed rights catalog.

The website remains on its existing deployment. The Android build bundles the existing React app at build time and exposes the native download button only when `window.SxNative` exists. Since ordinary browsers do not expose that Android bridge, the download button is not shown on the normal website.

## File map

| File | Responsibility |
|---|---|
| `mobile/rights/RightsAuthorization.java` | Reads and verifies the signed allowlist; denies missing or invalid records. |
| `mobile/rights/TorrentEngine.java` | Starts libtorrent only after authorization, reports progress, pauses and resumes. |
| `mobile/MainActivity.java` | Exposes narrow JavaScript bridge methods to the bundled app. |
| `mobile/src/main/assets/rights/authorized-torrents.json` | Signed catalog shipped inside the APK. The default catalog is empty. |
| `tools/sign-rights-manifest.py` | Signs a catalog payload using the private signing key kept outside the repository. |
| `tools/rights-payload.example.json` | Example schema only; placeholder hashes are not valid torrents. |
| `src/components/VideoPlayer.jsx` | Adds an Android-only download action and polls native progress. |
| `mobile/patch_android.py` | Adds libtorrent4j dependencies, network-state permission and Android API 28 minimum. |
| `.github/workflows/build-apk.yml` | Builds the React app into `mobile/www`, then builds the native APK. |

## Exact authorization flow

### 1. The UI requests a specific content key

`VideoPlayer.jsx` builds one stable key:

- Movie: `movie:<TMDB_ID>`
- TV episode: `tv:<TMDB_ID>:<SEASON>:<EPISODE>`

It calls `window.SxNative.startAuthorizedTorrent(contentKey)`. The normal website does not have `window.SxNative`, so it does not expose or invoke the native downloader.

### 2. The Android bridge passes only the key

`MainActivity.java` exposes `startAuthorizedTorrent`, `torrentStatus`, `pauseTorrent` and `resumeTorrent` through `@JavascriptInterface` methods. The page does **not** send an arbitrary magnet link to the native engine. That is deliberate: the native side obtains the magnet only from the signed catalog.

### 3. `TorrentEngine.startAuthorized()` checks rights first

The method submits work to a single background executor. It calls:

`RightsAuthorization.authorize(appContext, contentKey)`

If authorization throws, the engine records a denied/error state and never calls `SessionManager.download()`.

Only after authorization succeeds does it:

1. Start the native libtorrent session if it is not already running.
2. Create the app-specific `Movies/Sarmaxstream` directory.
3. Remember the authorized info-hash for status lookups.
4. Pass the catalog magnet to libtorrent for sequential downloading.

### 4. `RightsAuthorization.authorize()` reads the asset

The file path is `rights/authorized-torrents.json` inside Android assets.

- If the file is missing, Android's asset read throws and the download does not start.
- If the JSON is malformed or lacks `payload` / `signature`, verification fails and the download does not start.
- The payload is a compact JSON string. The signature is over the exact UTF-8 bytes of that string.

### 5. The signature is checked

The APK contains an X.509 P-256 ECDSA **public key**. The corresponding private key is not embedded in the APK or source archive.

`verify()` does the following:

1. Base64-decodes the embedded public key.
2. Builds a Java public-key object using `KeyFactory` and `X509EncodedKeySpec`.
3. Creates a `SHA256withECDSA` verifier.
4. Feeds the exact payload string bytes into the verifier.
5. Verifies the Base64-decoded signature.

If any byte of the signed payload changes, the signature check fails. The default catalog has an empty `records` array, so it authorizes no movie or episode.

### 6. The record is validated

After signature verification, the app checks:

- Catalog schema is version `1`.
- A matching `contentKey` exists.
- The record has not expired (`expiresAt` is a Unix timestamp in seconds).
- `mediaType` is exactly `movie` or `tv`.
- The key format is a movie ID or a specific TV episode ID.
- `license` is one of the accepted declarations: `public-domain`, `cc0`, `cc-by`, `cc-by-sa`, `creator-permission`, or `owned-by-publisher`.
- `rightsUrl` is a valid HTTPS URL.
- `magnet` begins with `magnet:?`.
- The magnet's BitTorrent v1 info-hash matches the separately declared 40-character `infoHash`.

The app accepts hexadecimal and Base32 v1 magnet hashes. A mismatch blocks the download.

### 7. Important legal limitation

The cryptographic signature proves that the catalog was signed by the holder of the private key. It does **not** prove that the content is actually public-domain or that a permission document is genuine. The person maintaining the catalog must inspect the rights evidence and retain the actual license/permission before signing. `rightsUrl` is an evidence reference; this code checks that it is HTTPS but does not make a legal determination about the page.

This is a fail-closed application policy, not tamper-proof DRM. Someone who controls the source code or modifies the APK can change application logic. The private signing key should be protected; if exposed, rotate the key and rebuild with a new public key.

## What a catalog record means

A movie record looks like this structurally:

```json
{
  "contentKey": "movie:TMDB_ID",
  "title": "Title",
  "mediaType": "movie",
  "season": 0,
  "episode": 0,
  "magnet": "magnet:?xt=urn:btih:...",
  "infoHash": "40_hex_characters",
  "license": "public-domain",
  "rightsUrl": "https://publisher.example/rights",
  "expiresAt": 1893456000
}
```

A TV episode uses `tv:TMDB_ID:SEASON:EPISODE`, `mediaType: "tv"`, and the actual season and episode numbers. Every episode requires its own entry if it has a different torrent.

The example file in `tools/rights-payload.example.json` contains placeholder values. Do not sign or use it until every placeholder is replaced with a real, verified authorized distribution record.

## Signing a catalog

1. Prepare an unsigned payload JSON with `schema: 1` and a `records` array.
2. Review the rights evidence for every record.
3. Keep the P-256 private key outside the repository and outside the APK.
4. Install the signing helper dependency: `python -m pip install cryptography`.
5. Run:

```bash
python tools/sign-rights-manifest.py \
  --input rights-payload.json \
  --key /secure/path/rights-signing-private.pem \
  --output mobile/src/main/assets/rights/authorized-torrents.json
```

6. Rebuild the APK. The public key in `RightsAuthorization.java` must match the private key used to sign.

Do not put the private key in GitHub, the source ZIP, the APK, or a public build log. If the private key is lost, the existing public key cannot sign new catalog entries; generate a new key pair, update the public key in source, sign a new catalog, and rebuild.

## Download state and storage

The native engine reports `checking-authorization`, `queued`, `downloading`, `paused`, `complete`, `denied` or `error`. The UI polls native status while a job is active.

Files are written to the app-specific external Movies folder (`Android/data/com.sarmaxstream.app/files/Movies/Sarmaxstream`). This initial implementation does not export them to the public Movies/Downloads collection, persist torrent resume state across app restarts, or run a dedicated foreground download service. Keep the app open during a transfer in this iteration.

## Build prerequisites

The workflow now builds the React app locally into the APK, rather than loading the live website URL. It therefore needs the same Supabase public project configuration used by the website:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`

Add these as GitHub Actions repository secrets before running the APK workflow. `VITE_API_URL` and `VITE_SENTRY_DSN` are optional if your deployment uses them. Never use a Supabase `service_role` key in a client build.

The Android native library used here is `org.libtorrent4j:libtorrent4j:2.1.0-39` plus ARM Android binaries. That release requires Android API 28 or later, so the generated Android minimum SDK is raised to 28.

## Separate local torrent URI file and missing-catalog behavior

Torrent URIs are stored separately in `mobile/src/main/assets/torrents/torrent-sources.json`. Each record contains `contentKey`, `magnet`, and the matching 40-character hexadecimal `infoHash`. Replace the sample placeholder with a real source entry for content you have permission to distribute.

Behavior is deliberately conditional:

- If `rights/authorized-torrents.json` exists, the app uses the signed rights catalog and enforces its checks. An invalid, unreadable, expired, or non-matching catalog entry does not trigger fallback.
- If and only if the rights catalog asset is absent from the APK, the app looks up the content key in `torrents/torrent-sources.json` and starts that local source without the rights-catalog checks.
- If the separate source file or matching record is absent/invalid, the download fails.

This is an intentional fail-open switch: removing the rights catalog from the APK build disables that authorization gate. It is not tamper-resistant and does not establish that a torrent is lawful to distribute. Use only sources you are entitled to distribute.
