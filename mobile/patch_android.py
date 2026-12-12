"""Patch mobile/android with permissions, widget/shortcut resources, and libtorrent4j."""

import re
import sys
from pathlib import Path

HOST = "https://sarmaxstreams.vercel.app"
PKG = "com.sarmaxstream.app"

PERMISSIONS = [
    "android.permission.INTERNET",
    "android.permission.ACCESS_NETWORK_STATE",
    "android.permission.FOREGROUND_SERVICE",
    "android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK",
    "android.permission.POST_NOTIFICATIONS",
    "android.permission.WAKE_LOCK",
    "android.permission.USE_BIOMETRIC",
]

SHORTCUTS = [
    ("music", "sx_sc_music", "Music", "/music"),
    ("search", "sx_sc_search", "Search", "/search"),
    ("books", "sx_sc_books", "Books", "/books"),
    ("anime", "sx_sc_anime", "Anime", "/anime"),
]


def write_file(path: Path, content: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8")


def patch_manifest(manifest_text: str) -> str:
    updated = manifest_text

    existing_perms = set(
        re.findall(r'<uses-permission[^>]*android:name="([^"]+)"', updated)
    )
    missing_perms = [p for p in PERMISSIONS if p not in existing_perms]
    if missing_perms:
        perm_block = "\n".join(
            f'    <uses-permission android:name="{p}" />' for p in missing_perms
        )
        updated = updated.replace("</manifest>", f"{perm_block}\n</manifest>", 1)

    if "AudioKeepAliveService" not in updated:
        svc = (
            '        <service android:name=".AudioKeepAliveService" '
            'android:exported="false" '
            'android:foregroundServiceType="mediaPlayback" />\n'
        )
        updated = updated.replace("</application>", svc + "</application>", 1)

    if "SxWidgetProvider" not in updated:
        rcv = (
            '        <receiver android:name=".SxWidgetProvider" android:exported="false">\n'
            "            <intent-filter>\n"
            '                <action android:name="android.appwidget.action.APPWIDGET_UPDATE" />\n'
            "            </intent-filter>\n"
            '            <meta-data android:name="android.appwidget.provider"\n'
            '                android:resource="@xml/sx_widget_info" />\n'
            "        </receiver>\n"
        )
        updated = updated.replace("</application>", rcv + "</application>", 1)

    if "android.app.shortcuts" not in updated:
        meta = (
            '            <meta-data android:name="android.app.shortcuts"\n'
            '                android:resource="@xml/shortcuts" />\n'
        )
        updated = updated.replace("</activity>", meta + "</activity>", 1)

    return updated


def write_widget_and_shortcuts(res_dir: Path, values_dir: Path) -> None:
    shortcut_items = []
    for sid, rid, _label, path in SHORTCUTS:
        shortcut_items.append(
            f'    <shortcut android:shortcutId="{sid}" android:enabled="true" '
            f'android:icon="@mipmap/ic_launcher" '
            f'android:shortcutShortLabel="@string/{rid}">\n'
            f'        <intent android:action="android.intent.action.VIEW" '
            f'android:targetPackage="{PKG}" '
            f'android:targetClass="{PKG}.MainActivity" '
            f'android:data="{HOST}{path}" />\n'
            f"    </shortcut>"
        )

    write_file(
        res_dir / "xml" / "shortcuts.xml",
        '<?xml version="1.0" encoding="utf-8"?>\n'
        '<shortcuts xmlns:android="http://schemas.android.com/apk/res/android">\n'
        + "\n".join(shortcut_items)
        + "\n</shortcuts>\n",
    )

    write_file(
        res_dir / "xml" / "sx_widget_info.xml",
        '<?xml version="1.0" encoding="utf-8"?>\n'
        '<appwidget-provider xmlns:android="http://schemas.android.com/apk/res/android"\n'
        '    android:minWidth="250dp" android:minHeight="110dp"\n'
        '    android:targetCellWidth="4" android:targetCellHeight="2"\n'
        '    android:updatePeriodMillis="0"\n'
        '    android:initialLayout="@layout/sx_widget"\n'
        '    android:resizeMode="horizontal|vertical"\n'
        '    android:widgetCategory="home_screen"\n'
        '    android:description="@string/sx_widget_desc" />\n',
    )

    write_file(
        res_dir / "drawable" / "sx_widget_bg.xml",
        '<?xml version="1.0" encoding="utf-8"?>\n'
        '<shape xmlns:android="http://schemas.android.com/apk/res/android" '
        'android:shape="rectangle">\n'
        '    <solid android:color="#F20B0B0D" />\n'
        '    <corners android:radius="22dp" />\n'
        "</shape>\n",
    )

    write_file(
        res_dir / "drawable" / "sx_widget_btn.xml",
        '<?xml version="1.0" encoding="utf-8"?>\n'
        '<shape xmlns:android="http://schemas.android.com/apk/res/android" '
        'android:shape="rectangle">\n'
        '    <solid android:color="#26FFFFFF" />\n'
        '    <corners android:radius="14dp" />\n'
        "</shape>\n",
    )

    def widget_btn(btn_id: str, text: str, is_last: bool = False) -> str:
        margin_end = "0dp" if is_last else "6dp"
        return (
            f'        <TextView android:id="@+id/{btn_id}" '
            f'android:layout_width="0dp" android:layout_height="40dp" '
            f'android:layout_weight="1" android:layout_marginEnd="{margin_end}" '
            f'android:gravity="center" android:background="@drawable/sx_widget_btn" '
            f'android:text="{text}" android:textColor="#FFFFFF" '
            f'android:textSize="13sp" android:textStyle="bold" '
            f'android:clickable="true" />\n'
        )

    widget_layout = (
        '<?xml version="1.0" encoding="utf-8"?>\n'
        '<LinearLayout xmlns:android="http://schemas.android.com/apk/res/android"\n'
        '    android:layout_width="match_parent" android:layout_height="match_parent"\n'
        '    android:orientation="vertical" android:padding="14dp"\n'
        '    android:background="@drawable/sx_widget_bg">\n'
        '    <TextView android:layout_width="wrap_content" android:layout_height="wrap_content"\n'
        '        android:text="Sarmaxstream" android:textColor="#D4FF1A"\n'
        '        android:textSize="14sp" android:textStyle="bold" />\n'
        '    <TextView android:id="@+id/sx_np" android:layout_width="match_parent"\n'
        '        android:layout_height="wrap_content" android:layout_marginTop="2dp"\n'
        '        android:layout_marginBottom="10dp" android:maxLines="1"\n'
        '        android:ellipsize="end" android:text="Nothing playing"\n'
        '        android:textColor="#CCFFFFFF" android:textSize="13sp" />\n'
        '    <LinearLayout android:layout_width="match_parent"\n'
        '        android:layout_height="wrap_content" android:orientation="horizontal">\n'
        + widget_btn("sx_btn_music", "Music")
        + widget_btn("sx_btn_search", "Search")
        + widget_btn("sx_btn_books", "Books")
        + widget_btn("sx_btn_anime", "Anime", is_last=True)
        + "    </LinearLayout>\n"
        "</LinearLayout>\n"
    )
    write_file(res_dir / "layout" / "sx_widget.xml", widget_layout)

    strings_path = values_dir / "strings.xml"
    if strings_path.exists():
        st = strings_path.read_text(encoding="utf-8")
        wanted = [(rid, label) for _sid, rid, label, _p in SHORTCUTS] + [
            ("sx_widget_desc", "Quick buttons and what is playing")
        ]
        extra = "".join(
            f'    <string name="{rid}">{label}</string>\n'
            for rid, label in wanted
            if f'name="{rid}"' not in st
        )
        if extra and "</resources>" in st:
            st = st.replace("</resources>", extra + "</resources>", 1)
            strings_path.write_text(st, encoding="utf-8")


def patch_gradle_and_proguard(android_dir: Path) -> None:
    gradle_path = android_dir / "app" / "build.gradle"
    if gradle_path.exists():
        gradle_text = gradle_path.read_text(encoding="utf-8")
        if "org.libtorrent4j:libtorrent4j" not in gradle_text:
            deps_block = (
                "\n    implementation 'org.libtorrent4j:libtorrent4j:2.1.0-39'\n"
                "    implementation 'org.libtorrent4j:libtorrent4j-android-arm64:2.1.0-39'\n"
                "    implementation 'org.libtorrent4j:libtorrent4j-android-arm:2.1.0-39'\n"
            )
            patched_gradle, count = re.subn(
                r"(dependencies\s*\{)",
                r"\1" + deps_block,
                gradle_text,
                count=1,
            )
            if count > 0:
                gradle_path.write_text(patched_gradle, encoding="utf-8")

    vars_path = android_dir / "variables.gradle"
    if vars_path.exists():
        v_text = vars_path.read_text(encoding="utf-8")
        v_patched = re.sub(r"minSdkVersion\s*=\s*\d+", "minSdkVersion = 28", v_text)
        if v_patched != v_text:
            vars_path.write_text(v_patched, encoding="utf-8")

    proguard_path = android_dir / "app" / "proguard-rules.pro"
    if proguard_path.exists():
        pr_text = proguard_path.read_text(encoding="utf-8")
        rule = "-keep class org.libtorrent4j.swig.libtorrent_jni { *; }\n"
        if "org.libtorrent4j.swig.libtorrent_jni" not in pr_text:
            proguard_path.write_text(pr_text + "\n" + rule, encoding="utf-8")


def main() -> None:
    mobile_dir = Path(__file__).resolve().parent
    android_dir = mobile_dir / "android"
    manifest_path = android_dir / "app" / "src" / "main" / "AndroidManifest.xml"
    res_dir = android_dir / "app" / "src" / "main" / "res"
    values_dir = res_dir / "values"

    if not manifest_path.exists():
        print(f"Manifest not found: {manifest_path}", file=sys.stderr)
        sys.exit(1)

    original_manifest = manifest_path.read_text(encoding="utf-8")
    patched_manifest = patch_manifest(original_manifest)
    if patched_manifest != original_manifest:
        manifest_path.write_text(patched_manifest, encoding="utf-8")
        print(f"Patched {manifest_path}")

    write_widget_and_shortcuts(res_dir, values_dir)
    patch_gradle_and_proguard(android_dir)
    print(f"Completed Android project patch at {android_dir}")


if __name__ == "__main__":
    main()
