package com.agentjpaz.honeydew;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.View;
import android.widget.RemoteViews;
import java.util.List;

/**
 * The home screen widget: how much is left, and as many of the items as fit. Each widget has its own
 * choices ({@link WidgetOptions}), set in {@link WidgetSettingsActivity}.
 */
public final class HoneydewWidget extends AppWidgetProvider {
    // Height in dp of the title with the padding.
    private static final int HEADER = 52;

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

    @Override
    public void onDeleted(Context context, int[] ids) {
        Store store = new Store(context);
        for (int id : ids) store.forgetWidget(id);
    }

    static void updateAll(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        for (int id : manager.getAppWidgetIds(new ComponentName(context, HoneydewWidget.class))) {
            update(context, manager, id);
        }
    }

    static void update(Context context, AppWidgetManager manager, int id) {
        // The height in portrait.
        int height = manager.getAppWidgetOptions(id).getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT);
        WidgetOptions options = new Store(context).widget(id);
        manager.updateAppWidget(id, views(context, rowsIn(height, options), options));
    }

    /** Large text makes rows taller; a row that doesn't fit is cut off at the bottom. */
    static int rowsIn(int height, WidgetOptions options) {
        return height == 0 ? 3 : Math.max(0, (height - HEADER) / options.rowHeight());
    }

    static RemoteViews views(Context context, int rows, WidgetOptions options) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget);
        views.setOnClickPendingIntent(android.R.id.background, MainActivity.open(context));
        views.setInt(android.R.id.background, "setBackgroundResource",
                options.clear() ? R.drawable.widget_background_clear : R.drawable.widget_background);
        views.removeAllViews(R.id.rows);

        Store store = new Store(context);
        Outstanding outstanding = store.outstanding();
        if (store.signedOut()) {
            views.setTextViewText(R.id.title, context.getString(R.string.sign_in));
        } else if (outstanding == null) {
            views.setTextViewText(R.id.title, context.getString(R.string.loading));
        } else {
            List<Outstanding.Item> items = outstanding.shown(options);
            int count = items.size();
            views.setTextViewText(R.id.title, title(context, count, options));
            // The last row says how many are left out, unless it is the only row.
            int shown = count <= rows ? count : Math.max(rows - 1, Math.min(rows, 1));
            for (Outstanding.Item item : items.subList(0, shown)) {
                // The title already names the one place, so the rows leave it out.
                String text = options.place().isEmpty() ? item.label(context) : new Outstanding.Item(item.food(), item.name(), "", "").label(context);
                addRow(context, views, options, text, badge(item.icon()));
            }
            int more = count - shown;
            if (more > 0 && rows > 1) {
                addRow(context, views, options, context.getResources().getQuantityString(R.plurals.more, more, more), 0);
            }
        }
        return views;
    }

    private static String title(Context context, int count, WidgetOptions options) {
        int words = options.show().equals(WidgetOptions.TASKS) ? R.plurals.tasks_left
                : options.show().equals(WidgetOptions.GET) ? R.plurals.to_get_left : R.plurals.outstanding;
        int none = options.show().equals(WidgetOptions.TASKS) ? R.string.no_tasks_left
                : options.show().equals(WidgetOptions.GET) ? R.string.nothing_to_get : R.string.nothing_left;
        String what = count == 0 ? context.getString(none) : context.getResources().getQuantityString(words, count, count);
        return options.place().isEmpty() ? what : context.getString(R.string.at_place, what, options.place());
    }

    /** The drawable of a task's badge, or 0. The names are those of src/badges.js in the web app. */
    static int badge(String icon) {
        return switch (icon) {
            case "bulb" -> R.drawable.badge_bulb;
            case "wrench" -> R.drawable.badge_wrench;
            case "home" -> R.drawable.badge_home;
            case "car" -> R.drawable.badge_car;
            case "cart" -> R.drawable.badge_cart;
            case "trash" -> R.drawable.badge_trash;
            case "drop" -> R.drawable.badge_drop;
            case "leaf" -> R.drawable.badge_leaf;
            case "paw" -> R.drawable.badge_paw;
            case "phone" -> R.drawable.badge_phone;
            case "mail" -> R.drawable.badge_mail;
            case "money" -> R.drawable.badge_money;
            case "calendar" -> R.drawable.badge_calendar;
            case "flag" -> R.drawable.badge_flag;
            case "star" -> R.drawable.badge_star;
            case "heart" -> R.drawable.badge_heart;
            case "warning" -> R.drawable.badge_warning;
            default -> 0;
        };
    }

    private static void addRow(Context context, RemoteViews views, WidgetOptions options, String text, int badge) {
        RemoteViews row = new RemoteViews(context.getPackageName(), R.layout.widget_row);
        row.setTextViewText(R.id.row, text);
        row.setTextViewTextSize(R.id.row, TypedValue.COMPLEX_UNIT_SP, options.textSize());
        row.setViewVisibility(R.id.badge, badge == 0 ? View.GONE : View.VISIBLE);
        if (badge != 0) row.setImageViewResource(R.id.badge, badge);
        views.addView(R.id.rows, row);
    }
}
