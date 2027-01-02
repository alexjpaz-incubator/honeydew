package com.agentjpaz.honeydew;

import android.content.Context;
import android.content.SharedPreferences;
import org.json.JSONException;

/** What the app remembers between refreshes. */
final class Store {
    private static final String ITEMS = "items";
    private static final String SIGNED_OUT = "signed_out";
    private static final String REMINDER_MINUTE = "reminder_minute";
    private static final String REMINDED_ON = "reminded_on";
    private static final String SUBSCRIPTION = "subscription";
    private static final String SUBSCRIPTION_KEY = "subscription_key";
    private static final String PUSH_SAVED_ON = "push_saved_on";
    private static final String WIDGET = "widget_";
    private static final int NINE_AM = 9 * 60;

    private final SharedPreferences prefs;

    Store(Context context) {
        prefs = context.getSharedPreferences("honeydew", Context.MODE_PRIVATE);
    }

    /** The last list that was read, or null before the first one. */
    Outstanding outstanding() {
        String saved = prefs.getString(ITEMS, null);
        try {
            return saved == null ? null : Outstanding.restore(saved);
        } catch (JSONException e) {
            return null;
        }
    }

    void setOutstanding(Outstanding outstanding) {
        prefs.edit().putString(ITEMS, outstanding.save()).putBoolean(SIGNED_OUT, false).apply();
    }

    /** What the widget with this id shows. */
    WidgetOptions widget(int id) {
        return WidgetOptions.restore(prefs.getString(WIDGET + id, null));
    }

    void setWidget(int id, WidgetOptions options) {
        prefs.edit().putString(WIDGET + id, options.save()).apply();
    }

    void forgetWidget(int id) {
        prefs.edit().remove(WIDGET + id).apply();
    }

    boolean signedOut() {
        return prefs.getBoolean(SIGNED_OUT, false);
    }

    void setSignedOut() {
        prefs.edit().putBoolean(SIGNED_OUT, true).apply();
    }

    /** Minutes after midnight. */
    int reminderMinute() {
        return prefs.getInt(REMINDER_MINUTE, NINE_AM);
    }

    /** A new time counts from now, so today's reminder can still come. */
    void setReminderMinute(int minute) {
        prefs.edit().putInt(REMINDER_MINUTE, minute).remove(REMINDED_ON).apply();
    }

    /** The day of the last reminder, as yyyy-mm-dd, or empty. */
    String remindedOn() {
        return prefs.getString(REMINDED_ON, "");
    }

    void setRemindedOn(String day) {
        prefs.edit().putString(REMINDED_ON, day).apply();
    }

    /** Where to send this phone's messages, as /api/push takes it, or null before there is one. */
    String subscription() {
        return prefs.getString(SUBSCRIPTION, null);
    }

    void setSubscription(String subscription) {
        prefs.edit().putString(SUBSCRIPTION, subscription).remove(PUSH_SAVED_ON).apply();
    }

    /** The server key that the subscription was asked for with. */
    String subscriptionKey() {
        return prefs.getString(SUBSCRIPTION_KEY, "");
    }

    /** A subscription only works with the key it was made for, so the old one goes. */
    void setSubscriptionKey(String key) {
        prefs.edit().putString(SUBSCRIPTION_KEY, key).remove(SUBSCRIPTION).remove(PUSH_SAVED_ON).apply();
    }

    /** The day the server was last given the subscription, or empty if it doesn't have it. */
    String pushSavedOn() {
        return prefs.getString(PUSH_SAVED_ON, "");
    }

    void setPushSavedOn(String day) {
        prefs.edit().putString(PUSH_SAVED_ON, day).apply();
    }

    /** The server may have it for someone else by now. It is given again, or taken back, at the next refresh. */
    void setPushStale() {
        if (!pushSavedOn().isEmpty()) setPushSavedOn("before");
    }
}
