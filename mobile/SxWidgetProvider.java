package com.sarmaxstream.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.widget.RemoteViews;

public class SxWidgetProvider extends AppWidgetProvider {
  private static final String HOST = "https://sarmaxs.dpdns.org";

  private static PendingIntent link(Context ctx, String path, int reqCode) {
    Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(HOST + path), ctx, MainActivity.class);
    i.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
    int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
    return PendingIntent.getActivity(ctx, reqCode, i, flags);
  }

  static void updateAll(Context ctx, AppWidgetManager mgr, int[] ids) {
    if (ids == null || ids.length == 0) return;
    SharedPreferences sp = ctx.getSharedPreferences("sx_state", Context.MODE_PRIVATE);
    String np = sp.getString("np", "");

    for (int id : ids) {
      RemoteViews rv = new RemoteViews(ctx.getPackageName(), R.layout.sx_widget);
      rv.setTextViewText(R.id.sx_np, np != null && !np.isEmpty() ? np : "Ready");
      rv.setOnClickPendingIntent(R.id.sx_btn_search, link(ctx, "/search", 2));
      rv.setOnClickPendingIntent(R.id.sx_btn_anime, link(ctx, "/anime", 4));
      rv.setOnClickPendingIntent(R.id.sx_np, link(ctx, "/search", 5));
      mgr.updateAppWidget(id, rv);
    }
  }

  static void refresh(Context ctx) {
    try {
      AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
      int[] ids = mgr.getAppWidgetIds(new ComponentName(ctx, SxWidgetProvider.class));
      updateAll(ctx, mgr, ids);
    } catch (Exception ignored) { }
  }

  @Override
  public void onUpdate(Context ctx, AppWidgetManager mgr, int[] appWidgetIds) {
    updateAll(ctx, mgr, appWidgetIds);
  }
}
