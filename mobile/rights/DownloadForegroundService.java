package com.sarmaxstream.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;

import androidx.core.app.NotificationCompat;

public final class DownloadForegroundService extends Service {

    public static final String CHANNEL_ID = "sarmaxstream_downloads_channel";
    public static final int NOTIFICATION_ID = 4081;
    public static final String EXTRA_TITLE = "dl_title";
    public static final String EXTRA_TEXT = "dl_text";
    public static final String EXTRA_PROGRESS = "dl_progress";
    public static final String EXTRA_INDETERMINATE = "dl_indeterminate";

    public static void updateProgress(
            Context context,
            String title,
            String statusText,
            int progressPercent,
            boolean indeterminate
    ) {
        if (context == null) return;
        try {
            Context app = context.getApplicationContext();
            Intent intent = new Intent(app, DownloadForegroundService.class);
            intent.putExtra(EXTRA_TITLE, title != null ? title : "Sarmaxstream");
            intent.putExtra(EXTRA_TEXT, statusText != null ? statusText : "Downloading...");
            intent.putExtra(EXTRA_PROGRESS, Math.max(0, Math.min(100, progressPercent)));
            intent.putExtra(EXTRA_INDETERMINATE, indeterminate);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                app.startForegroundService(intent);
            } else {
                app.startService(intent);
            }
        } catch (Exception ignored) {
        }
    }

    public static void stopService(Context context) {
        if (context == null) return;
        try {
            Context app = context.getApplicationContext();
            app.stopService(new Intent(app, DownloadForegroundService.class));
        } catch (Exception ignored) {
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        createChannel();
        startForegroundCompat("Sarmaxstream", "Starting download...", 0, true);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String title = "Sarmaxstream";
        String text = "Downloading in background...";
        int progress = 0;
        boolean indeterminate = true;

        if (intent != null) {
            if (intent.getStringExtra(EXTRA_TITLE) != null) {
                title = intent.getStringExtra(EXTRA_TITLE);
            }
            if (intent.getStringExtra(EXTRA_TEXT) != null) {
                text = intent.getStringExtra(EXTRA_TEXT);
            }
            progress = intent.getIntExtra(EXTRA_PROGRESS, 0);
            indeterminate = intent.getBooleanExtra(EXTRA_INDETERMINATE, false);
        }

        startForegroundCompat(title, text, progress, indeterminate);
        return START_STICKY;
    }

    private void startForegroundCompat(String title, String text, int progress, boolean indeterminate) {
        Notification notification = buildNotification(title, text, progress, indeterminate);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
    }

    private Notification buildNotification(String title, String text, int progress, boolean indeterminate) {
        Intent launchIntent = new Intent(this, MainActivity.class);
        launchIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT |
                (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent pi = PendingIntent.getActivity(this, 0, launchIntent, flags);

        return new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(android.R.drawable.stat_sys_download)
                .setContentTitle(title)
                .setContentText(text)
                .setProgress(100, progress, indeterminate)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setContentIntent(pi)
                .build();
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel ch = new NotificationChannel(
                    CHANNEL_ID,
                    "Download Progress",
                    NotificationManager.IMPORTANCE_LOW
            );
            ch.setDescription("Shows background download progress");
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null) {
                nm.createNotificationChannel(ch);
            }
        }
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}