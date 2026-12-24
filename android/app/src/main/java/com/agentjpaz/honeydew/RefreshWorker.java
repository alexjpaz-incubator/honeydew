package com.agentjpaz.honeydew;

import android.content.Context;
import androidx.annotation.NonNull;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.ExistingWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import java.io.IOException;
import java.time.LocalDateTime;
import java.util.concurrent.TimeUnit;
import org.json.JSONException;
import org.json.JSONObject;

/** Reads what is left to do, then updates the widget and the reminder. */
public final class RefreshWorker extends Worker {
    private static final Constraints ONLINE =
            new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build();

    public RefreshWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    static void schedule(Context context) {
        WorkManager.getInstance(context).enqueueUniquePeriodicWork(
                "refresh",
                ExistingPeriodicWorkPolicy.KEEP,
                new PeriodicWorkRequest.Builder(RefreshWorker.class, 30, TimeUnit.MINUTES)
                        .setConstraints(ONLINE)
                        .build());
    }

    static void now(Context context) {
        WorkManager.getInstance(context).enqueueUniqueWork(
                "refresh-now",
                ExistingWorkPolicy.REPLACE,
                new OneTimeWorkRequest.Builder(RefreshWorker.class).setConstraints(ONLINE).build());
    }

    @NonNull
    @Override
    public Result doWork() {
        Context context = getApplicationContext();
        Api api = new Api(BuildConfig.BASE_URL);
        LocalDateTime now = LocalDateTime.now();
        Result result = refresh(context, api, now);
        if (!new Store(context).signedOut()) Push.sync(context, api, now.toLocalDate().toString(), Push::register);
        return result;
    }

    static Result refresh(Context context, Api api, LocalDateTime now) {
        Store store = new Store(context);
        Notifications notifications = new Notifications(context);
        try {
            Outstanding outstanding = Outstanding.fromApi(api.get("/api/outstanding"));
            store.setOutstanding(outstanding);
            notifications.signedIn();
            notifications.remind(outstanding, now);
        } catch (Api.SignedOut e) {
            // Say so once, and only to someone who was signed in before.
            if (!store.signedOut() && store.outstanding() != null) notifications.signedOut();
            store.setSignedOut();
            HoneydewWidget.updateAll(context);
            return Result.success();
        } catch (IOException | JSONException e) {
            return Result.retry();
        }
        HoneydewWidget.updateAll(context);
        offerUpdate(api, store, notifications);
        return Result.success();
    }

    /** The deploy puts the newest version's number beside the APK. A failure here can wait. */
    private static void offerUpdate(Api api, Store store, Notifications notifications) {
        try {
            int version = new JSONObject(api.get("/android/version.json")).getInt("version");
            if (version > BuildConfig.VERSION_CODE && version > store.updateOffered()) {
                notifications.update();
                store.setUpdateOffered(version);
            }
        } catch (Api.SignedOut | IOException | JSONException e) {
            // Tried again at the next refresh.
        }
    }
}
