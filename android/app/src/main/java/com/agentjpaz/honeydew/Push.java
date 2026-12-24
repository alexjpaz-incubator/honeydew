package com.agentjpaz.honeydew;

import android.content.Context;
import androidx.annotation.NonNull;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.function.BiConsumer;
import org.json.JSONException;
import org.json.JSONObject;
import org.unifiedpush.android.connector.FailedReason;
import org.unifiedpush.android.connector.PushService;
import org.unifiedpush.android.connector.UnifiedPush;
import org.unifiedpush.android.connector.data.PushEndpoint;
import org.unifiedpush.android.connector.data.PushMessage;

/**
 * Nudges and news from the others, at once. To the web app this phone is one more browser: it has a Web
 * Push subscription, and Google's service carries the messages, encrypted. The library decrypts them.
 */
public final class Push extends PushService {
    private static final String INSTANCE = "honeydew";

    /**
     * Gives the server this phone's subscription, once a day in case it was lost, or takes it back when the
     * person turned these notifications off. A failure here can wait for the next refresh.
     */
    static void sync(Context context, Api api, String today, BiConsumer<Context, String> register) {
        Store store = new Store(context);
        boolean wanted = new Notifications(context).wantsOthers();
        String saved = store.pushSavedOn();
        if (wanted ? saved.equals(today) : saved.isEmpty()) return;
        try {
            if (!wanted) {
                String endpoint = new JSONObject(store.subscription()).getString("endpoint");
                api.send("DELETE", "/api/push", new JSONObject().put("endpoint", endpoint).toString());
                store.setPushSavedOn("");
                return;
            }
            String key = new JSONObject(api.get("/api/people")).getString("pushKey");
            if (!key.equals(store.subscriptionKey())) store.setSubscriptionKey(key);
            // Asked again each day too, because the address can change. The answer comes to onNewEndpoint.
            register.accept(context, key);
            String subscription = store.subscription();
            if (subscription == null) return;
            api.send("PUT", "/api/push", subscription);
            store.setPushSavedOn(today);
        } catch (Api.SignedOut | IOException | JSONException e) {
            // Tried again at the next refresh.
        }
    }

    static void register(Context context, String key) {
        UnifiedPush.saveDistributor(context, context.getPackageName());
        UnifiedPush.register(context, INSTANCE, null, key);
    }

    @Override
    public void onNewEndpoint(@NonNull PushEndpoint endpoint, @NonNull String instance) {
        if (endpoint.getPubKeySet() == null) return;
        saveSubscription(this, endpoint.getUrl(), endpoint.getPubKeySet().getPubKey(), endpoint.getPubKeySet().getAuth());
    }

    static void saveSubscription(Context context, String url, String publicKey, String auth) {
        String subscription;
        try {
            subscription = new JSONObject()
                    .put("endpoint", url)
                    .put("keys", new JSONObject().put("p256dh", publicKey).put("auth", auth))
                    .toString();
        } catch (JSONException e) {
            throw new IllegalArgumentException(e);
        }
        Store store = new Store(context);
        if (subscription.equals(store.subscription())) return;
        store.setSubscription(subscription);
        RefreshWorker.now(context);
    }

    @Override
    public void onMessage(@NonNull PushMessage message, @NonNull String instance) {
        if (message.getDecrypted()) show(this, new String(message.getContent(), StandardCharsets.UTF_8));
    }

    static void show(Context context, String json) {
        try {
            JSONObject message = new JSONObject(json);
            new Notifications(context).fromOthers(message.getString("title"), message.getString("body"),
                    message.getString("url"), message.getString("tag"));
        } catch (JSONException e) {
            return;
        }
        // The widget shows it too.
        RefreshWorker.now(context);
    }

    @Override
    public void onRegistrationFailed(@NonNull FailedReason reason, @NonNull String instance) {
        // Asked again at the next refresh, because the server has no subscription yet.
    }

    @Override
    public void onUnregistered(@NonNull String instance) {
        new Store(this).setSubscriptionKey("");
    }
}
