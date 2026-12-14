package com.sarmaxstream.app;

import android.app.KeyguardManager;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ActivityInfo;
import android.graphics.Color;
import android.hardware.biometrics.BiometricManager;
import android.hardware.biometrics.BiometricPrompt;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.util.Base64;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.activity.OnBackPressedCallback;
import androidx.annotation.RequiresApi;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import com.getcapacitor.BridgeWebViewClient;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.HashMap;

public class MainActivity extends BridgeActivity {
  private static final String[] OWN_HOSTS = {
      "sarmaxs.dpdns.org",
      "sarmaxstreams.vercel.app",
      "localhost"
  };
  private static final long RESTORE_MAX_AGE = 7L * 24 * 60 * 60 * 1000;
  private static final long LOCK_AFTER_MS = 30L * 1000;
  private static final int REQ_UNLOCK = 4711;

  static volatile MainActivity current;
  private String pendingIntentUrl = null;
  private View customView = null;
  private WebChromeClient.CustomViewCallback customCallback = null;
  private String restoreUrl = null;
  private boolean restoreDone = false;

  // app lock
  private View lockView = null;
  private boolean authInProgress = false;
  private long pausedAt = 0;

  // files being written for the web page
  private static class SxFile {
    OutputStream os;
    File file;
    String label = "";
  }
  private final HashMap<Integer, SxFile> openFiles = new HashMap<Integer, SxFile>();
  private int nextFileId = 1;

  private static boolean isOwnHost(String host) {
    if (host == null) return true;
    for (String h : OWN_HOSTS) {
      if (host.equals(h) || host.endsWith("." + h)) return true;
    }
    return false;
  }

  private static boolean isOwnUrl(String url) {
    try {
      Uri u = Uri.parse(url);
      String s = u.getScheme();
      return ("https".equals(s) || "http".equals(s)) && isOwnHost(u.getHost());
    } catch (Exception e) { return false; }
  }

  private static boolean isRoot(String url) {
    try {
      String p = Uri.parse(url).getPath();
      return p == null || p.isEmpty() || "/".equals(p);
    } catch (Exception e) { return true; }
  }

  static void callJs(final String js) {
    final MainActivity a = current;
    if (a == null) return;
    a.runOnUiThread(new Runnable() {
      @Override public void run() {
        try { a.getBridge().getWebView().evaluateJavascript(js, null); } catch (Exception ignored) { }
      }
    });
  }

  private SharedPreferences prefs() { return getSharedPreferences("sx_state", MODE_PRIVATE); }

  // ---------------------------------------------------------------- full-screen video

  private void sxShowCustom(View view, WebChromeClient.CustomViewCallback cb) {
    if (customView != null) { cb.onCustomViewHidden(); return; }
    customView = view;
    customCallback = cb;
    ((ViewGroup) getWindow().getDecorView()).addView(view,
        new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    getWindow().getDecorView().setSystemUiVisibility(
        View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
            | View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN);
    setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
  }

  private void sxHideCustom() {
    if (customView == null) return;
    ((ViewGroup) getWindow().getDecorView()).removeView(customView);
    customView = null;
    getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_VISIBLE);
    setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
    if (customCallback != null) {
      try { customCallback.onCustomViewHidden(); } catch (Exception ignored) { }
      customCallback = null;
    }
  }

  // ---------------------------------------------------------------- app lock

  private boolean lockEnabled() { return prefs().getBoolean("applock", false); }

  private boolean deviceSecure() {
    try {
      KeyguardManager km = (KeyguardManager) getSystemService(KEYGUARD_SERVICE);
      return km != null && km.isDeviceSecure();
    } catch (Exception e) { return false; }
  }

  private void sxShowLock() {
    if (lockView != null) return;
    FrameLayout f = new FrameLayout(this);
    f.setBackgroundColor(Color.parseColor("#0B0B0D"));
    f.setClickable(true);
    LinearLayout box = new LinearLayout(this);
    box.setOrientation(LinearLayout.VERTICAL);
    box.setGravity(Gravity.CENTER);
    TextView t = new TextView(this);
    t.setText("Sarmaxstream is locked");
    t.setTextColor(Color.WHITE);
    t.setTextSize(18f);
    t.setGravity(Gravity.CENTER);
    t.setPadding(0, 0, 0, 32);
    Button b = new Button(this);
    b.setText("Unlock");
    b.setOnClickListener(new View.OnClickListener() {
      @Override public void onClick(View v) { sxAuthenticate(); }
    });
    box.addView(t);
    box.addView(b);
    f.addView(box, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER));
    ((ViewGroup) getWindow().getDecorView()).addView(f,
        new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    lockView = f;
    sxAuthenticate();
  }

  private void sxUnlock() {
    authInProgress = false;
    pausedAt = 0;
    if (lockView != null) {
      try { ((ViewGroup) getWindow().getDecorView()).removeView(lockView); } catch (Exception ignored) { }
      lockView = null;
    }
  }

  private void sxAuthenticate() {
    if (authInProgress) return;
    if (!deviceSecure()) { sxUnlock(); return; }
    authInProgress = true;
    try {
      if (Build.VERSION.SDK_INT >= 30) {
        BiometricPrompt prompt = new BiometricPrompt.Builder(this)
            .setTitle("Unlock Sarmaxstream")
            .setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG | BiometricManager.Authenticators.DEVICE_CREDENTIAL)
            .build();
        prompt.authenticate(new CancellationSignal(), getMainExecutor(), new BiometricPrompt.AuthenticationCallback() {
          @Override public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) { sxUnlock(); }
          @Override public void onAuthenticationError(int code, CharSequence msg) { authInProgress = false; }
        });
      } else {
        KeyguardManager km = (KeyguardManager) getSystemService(KEYGUARD_SERVICE);
        Intent i = km != null ? km.createConfirmDeviceCredentialIntent("Unlock Sarmaxstream", null) : null;
        if (i == null) { sxUnlock(); return; }
        startActivityForResult(i, REQ_UNLOCK);
      }
    } catch (Exception e) {
      authInProgress = false;
    }
  }

  @Override
  public void onActivityResult(int requestCode, int resultCode, Intent data) {
    if (requestCode == REQ_UNLOCK) {
      authInProgress = false;
      if (resultCode == RESULT_OK) sxUnlock();
      return;
    }
    super.onActivityResult(requestCode, resultCode, data);
  }

  // ---------------------------------------------------------------- what the web page can call

  private class SxNative {
    @JavascriptInterface
    public void keepScreenOn(final boolean on) {
      MainActivity.this.runOnUiThread(new Runnable() {
        @Override public void run() {
          if (on) MainActivity.this.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
          else MainActivity.this.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        }
      });
    }

    @JavascriptInterface
    public String startTorrentDownload(String contentKey, String magnetUri) {
      return TorrentEngine.get(MainActivity.this).startTorrentDownload(contentKey, magnetUri);
    }

    @JavascriptInterface
    public String torrentStatus(String contentKey) {
      return TorrentEngine.get(MainActivity.this).status(contentKey);
    }

    @JavascriptInterface
    public boolean pauseTorrent(String contentKey) {
      return TorrentEngine.get(MainActivity.this).pause(contentKey);
    }

    @JavascriptInterface
    public boolean resumeTorrent(String contentKey) {
      return TorrentEngine.get(MainActivity.this).resume(contentKey);
    }

    // ----- private app-only vault files -----

    @JavascriptInterface
    public synchronized int beginFile(String name, String mime, String kind) {
      try {
        String safe = (name == null || name.isEmpty() ? "file" : name).replaceAll("[\\\\/:*?\"<>|]", "_");
        File dir = new File(getFilesDir(), "vault_direct");
        if (!dir.exists() && !dir.mkdirs()) return -1;
        File outFile = new File(dir, safe);
        SxFile f = new SxFile();
        f.file = outFile;
        f.label = "private_vault";
        f.os = new FileOutputStream(outFile);
        int id = nextFileId++;
        openFiles.put(id, f);
        return id;
      } catch (Exception e) {
        return -1;
      }
    }

    @JavascriptInterface
    public synchronized boolean appendFile(int id, String base64) {
      SxFile f = openFiles.get(id);
      if (f == null) return false;
      try {
        f.os.write(Base64.decode(base64, Base64.DEFAULT));
        return true;
      } catch (Exception e) {
        return false;
      }
    }

    @JavascriptInterface
    public synchronized String endFile(int id, boolean ok) {
      SxFile f = openFiles.remove(id);
      if (f == null) return "";
      try { f.os.close(); } catch (Exception ignored) { ok = false; }
      if (!ok && f.file != null && f.file.exists()) {
        //noinspection ResultOfMethodCallIgnored
        f.file.delete();
        return "";
      }
      return ok ? f.label : "";
    }

    // ----- app lock -----

    @JavascriptInterface
    public boolean setAppLock(final boolean on) {
      if (on && !deviceSecure()) return false;
      prefs().edit().putBoolean("applock", on).apply();
      MainActivity.this.runOnUiThread(new Runnable() {
        @Override public void run() {
          if (on) MainActivity.this.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
          else MainActivity.this.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
        }
      });
      return true;
    }

    @JavascriptInterface
    public boolean isAppLockEnabled() { return lockEnabled(); }

    // ----- share sheet -----

    @JavascriptInterface
    public void share(final String text) {
      MainActivity.this.runOnUiThread(new Runnable() {
        @Override public void run() {
          try {
            Intent s = new Intent(Intent.ACTION_SEND);
            s.setType("text/plain");
            s.putExtra(Intent.EXTRA_TEXT, text);
            MainActivity.this.startActivity(Intent.createChooser(s, "Share"));
          } catch (Exception ignored) { }
        }
      });
    }
  }

  // ---------------------------------------------------------------- lifecycle

  @Override
  public void onCreate(Bundle savedInstanceState) {
    super.onCreate(savedInstanceState);
    current = this;

    final WebView webView = getBridge().getWebView();
    final WebSettings settings = webView.getSettings();
    settings.setSupportMultipleWindows(false);
    settings.setJavaScriptCanOpenWindowsAutomatically(false);
    settings.setMediaPlaybackRequiresUserGesture(false);

    try {
      String u = prefs().getString("url", null);
      long t = prefs().getLong("t", 0);
      if (u != null && System.currentTimeMillis() - t < RESTORE_MAX_AGE && isOwnUrl(u) && !isRoot(u)) restoreUrl = u;
    } catch (Exception ignored) { }

    try {
      Uri d = getIntent() != null ? getIntent().getData() : null;
      if (d != null && isOwnUrl(d.toString())) pendingIntentUrl = d.toString();
    } catch (Exception ignored) { }

    webView.addJavascriptInterface(new SxNative(), "SxNative");

    webView.setWebChromeClient(new BridgeWebChromeClient(getBridge()) {
      @Override
      public void onShowCustomView(View view, WebChromeClient.CustomViewCallback callback) { sxShowCustom(view, callback); }

      @Override
      public void onHideCustomView() { sxHideCustom(); }
    });

    webView.setWebViewClient(new BridgeWebViewClient(getBridge()) {
      @Override
      public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
        Uri u = request.getUrl();
        String scheme = u.getScheme();
        boolean isHttp = "http".equals(scheme) || "https".equals(scheme);
        if (isHttp && request.isForMainFrame() && !isOwnHost(u.getHost())) {
          return true;
        }
        return super.shouldOverrideUrlLoading(view, request);
      }

      @Override
      @SuppressWarnings("deprecation")
      public boolean shouldOverrideUrlLoading(WebView view, String url) {
        Uri u = Uri.parse(url);
        String scheme = u.getScheme();
        boolean isHttp = "http".equals(scheme) || "https".equals(scheme);
        if (isHttp && !isOwnHost(u.getHost())) return true;
        return super.shouldOverrideUrlLoading(view, url);
      }

      @Override
      public void onPageFinished(WebView view, String url) {
        super.onPageFinished(view, url);
        if (pendingIntentUrl != null && url != null && isOwnUrl(url)) {
          String target = pendingIntentUrl;
          pendingIntentUrl = null;
          restoreDone = true;
          view.loadUrl(target);
          return;
        }
        if (restoreUrl != null && !restoreDone && url != null && isOwnUrl(url) && isRoot(url)) {
          restoreDone = true;
          final String target = restoreUrl;
          view.postDelayed(new Runnable() {
            @Override public void run() {
              String cur = view.getUrl();
              if (cur != null && isRoot(cur)) view.loadUrl(target);
            }
          }, 1500);
        }
      }

      @Override
      @RequiresApi(api = Build.VERSION_CODES.O)
      public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
        runOnUiThread(new Runnable() { @Override public void run() { recreate(); } });
        return true;
      }
    });

    getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
      @Override
      public void handleOnBackPressed() {
        if (lockView != null) { moveTaskToBack(true); return; }
        if (customView != null) { sxHideCustom(); return; }
        webView.evaluateJavascript("(function(){return window.__sxBack?window.__sxBack():'minimize'})()", value -> {
          if (value == null || value.contains("minimize") || value.contains("null")) moveTaskToBack(true);
        });
      }
    });

    if (lockEnabled()) {
      getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
      sxShowLock();
    }
  }

  @Override
  public void onNewIntent(Intent intent) {
    super.onNewIntent(intent);
    try {
      Uri d = intent != null ? intent.getData() : null;
      if (d != null && isOwnUrl(d.toString())) getBridge().getWebView().loadUrl(d.toString());
    } catch (Exception ignored) { }
  }

  @Override
  public void onDestroy() {
    if (current == this) current = null;
    super.onDestroy();
  }

  private void saveState() {
    try {
      String u = getBridge().getWebView().getUrl();
      if (u != null && isOwnUrl(u) && !u.contains("/login") && !u.contains("/register") && !u.contains("/reset-password")) {
        prefs().edit().putString("url", u).putLong("t", System.currentTimeMillis()).apply();
      }
    } catch (Exception ignored) { }
  }

  @Override
  public void onResume() {
    super.onResume();
    if (lockEnabled() && lockView == null && !authInProgress && pausedAt > 0
        && System.currentTimeMillis() - pausedAt > LOCK_AFTER_MS) {
      sxShowLock();
    }
  }

  @Override
  public void onPause() {
    super.onPause();
    if (!authInProgress && lockView == null) pausedAt = System.currentTimeMillis();
    saveState();
  }

  @Override
  public void onStop() {
    super.onStop();
    saveState();
  }
}