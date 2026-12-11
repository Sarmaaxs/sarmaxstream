# SarmaxStream rights gate

`authorized-torrents.json` is the app's signed allowlist. The Android downloader
will not add a torrent unless this file exists, its P-256 ECDSA signature verifies,
and the requested movie/episode has a matching, unexpired record.

The signature authenticates the catalog issuer; it does not prove that a rights
claim is true. The operator must review the rights evidence URL and retain the
underlying permission/license record before signing a catalog entry.

## Record identity

- Movie: `movie:<TMDB_ID>`
- TV episode: `tv:<TMDB_ID>:<SEASON>:<EPISODE>`

The signed record binds the content key to one magnet info-hash, a declared
rights basis, an HTTPS evidence URL, and an expiry timestamp. The app checks
that the magnet's BitTorrent v1 info-hash exactly matches the signed hash.

If the asset is missing, malformed, expired, unsigned, has an unsupported
rights basis, or does not contain the exact title/episode key, the download is
denied. Removing the Java verifier also breaks the Android build because the
native engine depends on it. This is a fail-closed guard, not tamper-proof DRM:
a person who controls a modified APK can change its code. Server-side catalog
signing and audit logs are stronger for a production service.

## Signing

Keep the P-256 ECDSA private key outside the repository and never put it in the APK.
Use `tools/sign-rights-manifest.py` to sign the payload. The matching public key
is embedded in `RightsAuthorization.java`. If you rotate the key, replace the
public key there and rebuild the APK.

The sample payload in `tools/rights-payload.example.json` is a template only;
its placeholder magnet hashes are invalid and must not be signed or used.
