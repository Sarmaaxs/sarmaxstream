"""Patch the generated AndroidManifest.xml with the permissions SarmaxStream needs."""

import re
import sys
from pathlib import Path

PERMISSIONS = [
    "android.permission.INTERNET",
    "android.permission.ACCESS_NETWORK_STATE",
    "android.permission.FOREGROUND_SERVICE",
    "android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK",
    "android.permission.POST_NOTIFICATIONS",
    "android.permission.WAKE_LOCK",
    "android.permission.USE_BIOMETRIC",
]


def add_permissions(manifest_text: str) -> str:
    existing = set(
        re.findall(
            r'<uses-permission[^>]*android:name="([^"]+)"',
            manifest_text
        )
    )
    missing = [p for p in PERMISSIONS if p not in existing]

    if not missing:
        return manifest_text

    block = "\n".join(
        f'    <uses-permission android:name="{p}" />'
        for p in missing
    )
    return manifest_text.replace("</manifest>", f"{block}\n</manifest>")


def main():
    mobile_dir = Path(__file__).resolve().parent
    manifest_path = (
        mobile_dir
        / "android"
        / "app"
        / "src"
        / "main"
        / "AndroidManifest.xml"
    )

    if not manifest_path.exists():
        print(f"Manifest not found: {manifest_path}", file=sys.stderr)
        sys.exit(1)

    original = manifest_path.read_text(encoding="utf-8")
    patched = add_permissions(original)

    if patched != original:
        manifest_path.write_text(patched, encoding="utf-8")
        print(f"Patched {manifest_path}")
    else:
        print("No changes needed")

if __name__ == "__main__":
    main()
