package com.agentjpaz.honeydew;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.os.Bundle;
import android.widget.RemoteViews;
import java.util.List;

/** The home screen widget: how much is left, and as many of the items as fit. */
public final class HoneydewWidget extends AppWidgetProvider {
    // Heights in dp: the title with the padding, and one row.
    private static final int HEADER = 52;
    private static final int ROW = 26;

    @Override
    public void onEnabled(Context context) {
        RefreshWorker.schedule(context);
        RefreshWorker.now(context);
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        for (int id : ids) update(context, manager, id);
    }

    @Override
    public void onAppWidgetOptionsChanged(Context context, AppWidgetManager manager, int id, Bundle options) {
        update(context, manager, id);
    }

    static void updateAll(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        for (int id : manager.getAppWidgetIds(new ComponentName(context, HoneydewWidget.class))) {
            update(context, manager, id);
        }
    }

    private static void update(Context context, AppWidgetManager manager, int id) {
        // The height in portrait.
        int height = manager.getAppWidgetOptions(id).getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT);
        manager.updateAppWidget(id, views(context, rowsIn(height)));
    }

    /** Large text makes rows taller; a row that doesn't fit is cut off at the bottom. */
    static int rowsIn(int height) {
        return height == 0 ? 3 : Math.max(0, (height - HEADER) / ROW);
    }

    static RemoteViews views(Context context, int rows) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget);
        views.setOnClickPendingIntent(android.R.id.background, MainActivity.open(context));
        views.removeAllViews(R.id.rows);

        Store store = new Store(context);
        Outstanding outstanding = store.outstanding();
        if (store.signedOut()) {
            views.setTextViewText(R.id.title, context.getString(R.string.sign_in));
        } else if (outstanding == null) {
            views.setTextViewText(R.id.title, context.getString(R.string.loading));
        } else if (outstanding.items.isEmpty()) {
            views.setTextViewText(R.id.title, context.getString(R.string.nothing_left));
        } else {
            List<Outstanding.Item> items = outstanding.items;
            int count = items.size();
            views.setTextViewText(R.id.title, context.getResources().getQuantityString(R.plurals.outstanding, count, count));
            // The last row says how many are left out, unless it is the only row.
            int shown = count <= rows ? count : Math.max(rows - 1, Math.min(rows, 1));
            for (Outstanding.Item item : items.subList(0, shown)) addRow(context, views, item.label(context));
            int more = count - shown;
            if (more > 0 && rows > 1) {
                addRow(context, views, context.getResources().getQuantityString(R.plurals.more, more, more));
            }
        }
        return views;
    }

    private static void addRow(Context context, RemoteViews views, String text) {
        RemoteViews row = new RemoteViews(context.getPackageName(), R.layout.widget_row);
        row.setTextViewText(R.id.row, text);
        views.addView(R.id.rows, row);
    }
}
