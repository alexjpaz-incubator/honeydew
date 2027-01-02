package com.agentjpaz.honeydew;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.service.notification.StatusBarNotification;
import android.view.View;
import android.widget.RemoteViews;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;

/** The daily reminders, what the others send, and the notice about signing in. */
final class Notifications {
    static final int REMINDER = 1;
    static final int SIGN_IN = 2;
    static final int REMINDER_GET = 3;
    private static final String CHANNEL_REMINDER = "reminder";
    private static final String CHANNEL_REMINDER_GET = "reminder_get";
    private static final String CHANNEL_APP = "app";
    private static final String CHANNEL_NUDGES = "nudges";
    private static final String CHANNEL_ADDED = "added";
    private static final int FROM_OTHERS = 4;
    private static final int MAX_LINES = 6;

    private final Context context;
    private final NotificationManager manager;

    Notifications(Context context) {
        this.context = context;
        manager = context.getSystemService(NotificationManager.class);
        manager.createNotificationChannel(new NotificationChannel(
                CHANNEL_REMINDER, context.getString(R.string.channel_reminder), NotificationManager.IMPORTANCE_DEFAULT));
        manager.createNotificationChannel(new NotificationChannel(
                CHANNEL_REMINDER_GET, context.getString(R.string.channel_reminder_get), NotificationManager.IMPORTANCE_DEFAULT));
        manager.createNotificationChannel(new NotificationChannel(
                CHANNEL_NUDGES, context.getString(R.string.channel_nudges), NotificationManager.IMPORTANCE_HIGH));
        manager.createNotificationChannel(new NotificationChannel(
                CHANNEL_ADDED, context.getString(R.string.channel_added), NotificationManager.IMPORTANCE_DEFAULT));
        manager.createNotificationChannel(new NotificationChannel(
                CHANNEL_APP, context.getString(R.string.channel_app), NotificationManager.IMPORTANCE_DEFAULT));
    }

    /**
     * Reminds once a day, at the first refresh after the chosen time: one notification for tasks and one for
     * things to get, each on its own channel, so either can be turned off. Between reminders, one that is
     * still showing is kept up to date without a sound, and goes away when nothing of its kind is left.
     */
    void remind(Outstanding outstanding, LocalDateTime now) {
        Store store = new Store(context);
        String today = now.toLocalDate().toString();
        boolean due = !outstanding.items.isEmpty()
                && now.getHour() * 60 + now.getMinute() >= store.reminderMinute()
                && !today.equals(store.remindedOn());
        // Not counted while notifications are off, so it comes as soon as they are allowed.
        if (due && manager.areNotificationsEnabled()) store.setRemindedOn(today);
        show(REMINDER, outstanding, due);
        show(REMINDER_GET, outstanding, due);
    }

    /** After a task was done from its reminder: what still shows follows the list, without a sound. */
    void update(Outstanding outstanding) {
        show(REMINDER, outstanding, false);
        show(REMINDER_GET, outstanding, false);
    }

    private void show(int id, Outstanding outstanding, boolean due) {
        List<Outstanding.Item> items = outstanding.only(id == REMINDER_GET);
        if (items.isEmpty()) {
            manager.cancel(id);
            return;
        }
        // Without this, yesterday's reminder would be replaced without a sound.
        if (due) manager.cancel(id);
        if (due || isShowing(id)) manager.notify(id, reminder(id, items, outstanding));
    }

    private Notification reminder(int id, List<Outstanding.Item> items, Outstanding outstanding) {
        boolean tasks = id == REMINDER;
        int count = items.size();
        String title = context.getResources().getQuantityString(tasks ? R.plurals.tasks_left : R.plurals.to_get_left, count, count);
        List<String> names = new ArrayList<>();
        for (Outstanding.Item item : items) names.add(item.name());
        String summary = String.join(", ", names);

        // Folded: the count and the names on one line. Opened: a line each, with its badge and its place.
        RemoteViews small = new RemoteViews(context.getPackageName(), R.layout.reminder);
        small.setTextViewText(R.id.title, title);
        small.setTextViewText(R.id.summary, summary);
        small.setViewVisibility(R.id.rows, View.GONE);
        RemoteViews big = new RemoteViews(context.getPackageName(), R.layout.reminder);
        big.setTextViewText(R.id.title, title);
        big.setViewVisibility(R.id.summary, View.GONE);
        big.removeAllViews(R.id.rows);
        int shown = count <= MAX_LINES ? count : MAX_LINES - 1;
        for (Outstanding.Item item : items.subList(0, shown)) {
            int badge = HoneydewWidget.badge(item.icon());
            big.addView(R.id.rows, row(badge != 0 ? badge : tasks ? R.drawable.ic_todo : R.drawable.badge_cart, item.name(), item.place(), outstanding));
        }
        if (count > shown) {
            int more = count - shown;
            big.addView(R.id.rows, row(0, context.getResources().getQuantityString(R.plurals.more, more, more), "", outstanding));
        }

        PendingIntent time = PendingIntent.getActivity(
                context, 0, new Intent(context, ReminderTimeActivity.class), PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder builder = new Notification.Builder(context, tasks ? CHANNEL_REMINDER : CHANNEL_REMINDER_GET)
                .setSmallIcon(R.drawable.ic_notify)
                .setColor(context.getColor(R.color.accent))
                .setContentTitle(title)
                .setContentText(summary)
                .setStyle(new Notification.DecoratedCustomViewStyle())
                .setCustomContentView(small)
                .setCustomBigContentView(big)
                .setNumber(count)
                .setOnlyAlertOnce(true)
                .setContentIntent(MainActivity.open(context, tasks ? "/#tasks" : "/#list"));
        // The first task can be ticked off here. An older saved list has no ids to do that with.
        Outstanding.Item first = items.get(0);
        if (tasks && first.id() != 0) {
            builder.addAction(new Notification.Action.Builder(null, context.getString(R.string.done_task, first.name()), DoneReceiver.done(context, first.id())).build());
        }
        return builder.addAction(new Notification.Action.Builder(null, context.getString(R.string.reminder_time), time).build()).build();
    }

    /** {@code place} is the item's places with ", " between them, or empty. */
    private RemoteViews row(int badge, String name, String place, Outstanding outstanding) {
        RemoteViews row = new RemoteViews(context.getPackageName(), R.layout.reminder_row);
        row.setTextViewText(R.id.row, name);
        row.setViewVisibility(R.id.badge, badge == 0 ? View.INVISIBLE : View.VISIBLE);
        if (badge != 0) row.setImageViewResource(R.id.badge, badge);
        row.removeAllViews(R.id.places);
        // Each place as its icon in its color. One place has room for its name too.
        String[] places = place.isEmpty() ? new String[0] : place.split(", ");
        for (String at : places) {
            RemoteViews mark = new RemoteViews(context.getPackageName(), R.layout.reminder_place);
            mark.setImageViewResource(R.id.place_icon, outstanding.placeIcon(at));
            mark.setInt(R.id.place_icon, "setColorFilter", outstanding.placeColor(at));
            mark.setContentDescription(R.id.place_icon, at);
            mark.setTextViewText(R.id.place, at);
            mark.setViewVisibility(R.id.place, places.length == 1 ? View.VISIBLE : View.GONE);
            row.addView(R.id.places, mark);
        }
        return row;
    }

    /** Whether the person wants to hear from the others in any way. */
    boolean wantsOthers() {
        return manager.areNotificationsEnabled() && (isOn(CHANNEL_NUDGES) || isOn(CHANNEL_ADDED));
    }

    private boolean isOn(String channel) {
        return manager.getNotificationChannel(channel).getImportance() != NotificationManager.IMPORTANCE_NONE;
    }

    /**
     * A message from src/people.js in the web app. One with the same tag replaces the last. Several things
     * added in a row make one sound; every nudge makes its own. {@code path} is the page it is about.
     */
    void fromOthers(String title, String body, String path, String tag) {
        boolean added = tag.equals("added");
        manager.notify(tag, FROM_OTHERS, new Notification.Builder(context, added ? CHANNEL_ADDED : CHANNEL_NUDGES)
                .setSmallIcon(R.drawable.ic_notify)
                .setColor(context.getColor(R.color.accent))
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new Notification.BigTextStyle().bigText(body))
                .setOnlyAlertOnce(added)
                .setContentIntent(MainActivity.open(context, path))
                .setAutoCancel(true)
                .build());
    }

    private boolean isShowing(int id) {
        for (StatusBarNotification shown : manager.getActiveNotifications()) {
            if (shown.getId() == id) return true;
        }
        return false;
    }

    void signedOut() {
        manager.cancel(REMINDER);
        manager.cancel(REMINDER_GET);
        manager.notify(SIGN_IN, notice(R.string.sign_in_title, R.string.sign_in_text, MainActivity.open(context)));
    }

    void signedIn() {
        manager.cancel(SIGN_IN);
    }

    private Notification notice(int title, int text, PendingIntent open) {
        return new Notification.Builder(context, CHANNEL_APP)
                .setSmallIcon(R.drawable.ic_notify)
                .setColor(context.getColor(R.color.accent))
                .setContentTitle(context.getString(title))
                .setContentText(context.getString(text))
                .setStyle(new Notification.BigTextStyle().bigText(context.getString(text)))
                .setContentIntent(open)
                .setAutoCancel(true)
                .build();
    }
}
