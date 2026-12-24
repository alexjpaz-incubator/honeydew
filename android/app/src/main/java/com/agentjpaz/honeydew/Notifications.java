package com.agentjpaz.honeydew;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.service.notification.StatusBarNotification;
import java.time.LocalDateTime;

/** The daily reminder, and the notices about signing in and updates. */
final class Notifications {
    static final int REMINDER = 1;
    static final int SIGN_IN = 2;
    static final int UPDATE = 3;
    private static final String CHANNEL_REMINDER = "reminder";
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
                CHANNEL_NUDGES, context.getString(R.string.channel_nudges), NotificationManager.IMPORTANCE_HIGH));
        manager.createNotificationChannel(new NotificationChannel(
                CHANNEL_ADDED, context.getString(R.string.channel_added), NotificationManager.IMPORTANCE_DEFAULT));
        manager.createNotificationChannel(new NotificationChannel(
                CHANNEL_APP, context.getString(R.string.channel_app), NotificationManager.IMPORTANCE_DEFAULT));
    }

    /**
     * Reminds once a day, at the first refresh after the chosen time. Between reminders, one that is
     * still showing is kept up to date without a sound, and goes away when nothing is left.
     */
    void remind(Outstanding outstanding, LocalDateTime now) {
        if (outstanding.items.isEmpty()) {
            manager.cancel(REMINDER);
            return;
        }
        Store store = new Store(context);
        String today = now.toLocalDate().toString();
        boolean due = now.getHour() * 60 + now.getMinute() >= store.reminderMinute()
                && !today.equals(store.remindedOn());
        if (due) {
            // Without this, yesterday's reminder would be replaced without a sound.
            manager.cancel(REMINDER);
            // Not counted while notifications are off, so it comes as soon as they are allowed.
            if (manager.areNotificationsEnabled()) store.setRemindedOn(today);
        }
        if (due || isShowing(REMINDER)) manager.notify(REMINDER, reminder(outstanding));
    }

    private Notification reminder(Outstanding outstanding) {
        int count = outstanding.items.size();
        Notification.InboxStyle lines = new Notification.InboxStyle();
        for (Outstanding.Item item : outstanding.items.subList(0, Math.min(count, MAX_LINES))) {
            lines.addLine(item.label(context));
        }
        if (count > MAX_LINES) {
            int more = count - MAX_LINES;
            lines.setSummaryText(context.getResources().getQuantityString(R.plurals.more, more, more));
        }
        PendingIntent time = PendingIntent.getActivity(
                context, 0, new Intent(context, ReminderTimeActivity.class), PendingIntent.FLAG_IMMUTABLE);
        return new Notification.Builder(context, CHANNEL_REMINDER)
                .setSmallIcon(R.drawable.ic_notify)
                .setColor(context.getColor(R.color.accent))
                .setContentTitle(context.getResources().getQuantityString(R.plurals.outstanding, count, count))
                .setContentText(outstanding.items.get(0).label(context))
                .setStyle(lines)
                .setNumber(count)
                .setOnlyAlertOnce(true)
                .setContentIntent(MainActivity.open(context))
                .addAction(new Notification.Action.Builder(null, context.getString(R.string.reminder_time), time).build())
                .build();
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
        manager.notify(SIGN_IN, notice(R.string.sign_in_title, R.string.sign_in_text, MainActivity.open(context)));
    }

    void signedIn() {
        manager.cancel(SIGN_IN);
    }

    /** Opens the browser, which is already signed in and allowed to install from the first time. */
    void update() {
        Intent download = new Intent(Intent.ACTION_VIEW, Uri.parse(BuildConfig.BASE_URL + "/android/honeydew.apk"));
        manager.notify(UPDATE, notice(R.string.update_title, R.string.update_text,
                PendingIntent.getActivity(context, 0, download, PendingIntent.FLAG_IMMUTABLE)));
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
