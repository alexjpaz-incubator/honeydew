package com.agentjpaz.honeydew;

import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;

/** "Done" on a task's reminder: the task leaves the reminder and the widget at once, and is saved when online. */
public final class DoneReceiver extends BroadcastReceiver {
    private static final String TASK = "task";

    static PendingIntent done(Context context, long id) {
        // The data makes one pending intent per task, so an old button can't tick off another task.
        Intent intent = new Intent(context, DoneReceiver.class).setData(Uri.parse("honeydew:done/" + id)).putExtra(TASK, id);
        return PendingIntent.getBroadcast(context, 0, intent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        long id = intent.getLongExtra(TASK, 0);
        if (id == 0) return;
        Store store = new Store(context);
        Outstanding outstanding = store.outstanding();
        if (outstanding != null) {
            Outstanding left = outstanding.withoutTask(id);
            store.setOutstanding(left);
            new Notifications(context).update(left);
            HoneydewWidget.updateAll(context);
        }
        RefreshWorker.done(context, id);
    }
}
