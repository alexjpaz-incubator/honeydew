package com.agentjpaz.honeydew;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.app.Notification;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.TextView;
import androidx.work.ListenableWorker.Result;
import androidx.work.testing.WorkManagerTestInitHelper;
import java.io.IOException;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.json.JSONObject;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35)
public final class RefreshTest {
    private static final LocalDateTime MORNING = LocalDateTime.of(2026, 12, 23, 9, 10);
    private static final String FOOD = """
            {"id":1,"name":"Eggs","photo":null,"needed_at":"2026-12-22T10:00:00Z","places":["Home","Lake house"]},
            {"id":3,"name":"Milk","photo":"3-a.jpg","needed_at":"2026-12-22T10:00:00Z","places":[]}""";
    private static final String TASKS = """
            {"id":1,"name":"Fix the gate","places":[],"created_at":"2026-12-22T10:00:00Z"}""";

    private static final class FakeApi extends Api {
        final Map<String, String> answers = new HashMap<>();
        boolean signedOut;

        FakeApi(String food, String tasks) {
            super("https://test.invalid");
            answers.put("/api/outstanding", "{\"count\":0,\"looks\":{\"Lake house\":{\"icon\":\"cabin\",\"color\":\"blue\"}},\"food\":[" + food + "],\"tasks\":[" + tasks + "]}");
        }

        final List<String> sent = new ArrayList<>();

        @Override
        String send(String method, String path, String json) throws IOException, SignedOut {
            if (signedOut) throw new SignedOut();
            if (!method.equals("GET")) {
                sent.add(method + " " + path + " " + json);
                return "{}";
            }
            String answer = answers.get(path);
            if (answer == null) throw new IOException("no answer");
            return answer;
        }
    }

    private Context context;
    private NotificationManager manager;

    @Before
    public void setUp() {
        context = RuntimeEnvironment.getApplication();
        manager = context.getSystemService(NotificationManager.class);
        shadowOf(manager).setNotificationsEnabled(true);
        WorkManagerTestInitHelper.initializeTestWorkManager(context);
    }

    private Notification shown(int id) {
        return shadowOf(manager).getNotification(id);
    }

    private static String title(Notification notification) {
        return notification.extras.getString(Notification.EXTRA_TITLE);
    }

    private List<String> widget(int rows) {
        return widget(rows, WidgetOptions.USUAL);
    }

    private List<String> widget(int rows, WidgetOptions options) {
        View view = HoneydewWidget.views(context, rows, options).apply(context, new FrameLayout(context));
        List<String> texts = new ArrayList<>();
        texts.add(((TextView) view.findViewById(R.id.title)).getText().toString());
        ViewGroup list = view.findViewById(R.id.rows);
        for (int i = 0; i < list.getChildCount(); i++) texts.add(((TextView) list.getChildAt(i).findViewById(R.id.row)).getText().toString());
        return texts;
    }

    @Test
    public void showsTasksThenFood() {
        assertEquals(Result.success(), RefreshWorker.refresh(context, new FakeApi(FOOD, TASKS), MORNING));
        assertEquals(List.of("3 things to do", "Fix the gate", "Get Eggs (Home, Lake house)", "Get Milk"), widget(3));
        assertEquals(List.of("3 things to do", "Fix the gate", "and 2 more"), widget(2));
        assertEquals(List.of("3 things to do", "Fix the gate"), widget(1));
        assertEquals(List.of("3 things to do"), widget(0));
        assertEquals("1 task to do", title(shown(Notifications.REMINDER)));
        assertEquals("2 things to get", title(shown(Notifications.REMINDER_GET)));
    }

    @Test
    public void remindsOncePerDayAfterTheChosenTime() {
        FakeApi api = new FakeApi(FOOD, TASKS);
        RefreshWorker.refresh(context, api, MORNING.withHour(8));
        assertNull(shown(Notifications.REMINDER));
        RefreshWorker.refresh(context, api, MORNING);
        assertEquals("1 task to do", title(shown(Notifications.REMINDER)));

        // Dismissed: not again today, but again tomorrow.
        manager.cancel(Notifications.REMINDER);
        RefreshWorker.refresh(context, api, MORNING.plusHours(5));
        assertNull(shown(Notifications.REMINDER));
        RefreshWorker.refresh(context, api, MORNING.plusDays(1));
        assertEquals("1 task to do", title(shown(Notifications.REMINDER)));
    }

    @Test
    public void aShownReminderFollowsTheList() {
        RefreshWorker.refresh(context, new FakeApi(FOOD, TASKS), MORNING);
        RefreshWorker.refresh(context, new FakeApi(FOOD, ""), MORNING.plusHours(1));
        assertNull(shown(Notifications.REMINDER));
        assertEquals("2 things to get", title(shown(Notifications.REMINDER_GET)));
        RefreshWorker.refresh(context, new FakeApi("", ""), MORNING.plusHours(2));
        assertNull(shown(Notifications.REMINDER_GET));
        assertEquals(List.of("Nothing left to do"), widget(3));
    }

    @Test
    public void theReminderWaitsForPermission() {
        shadowOf(manager).setNotificationsEnabled(false);
        RefreshWorker.refresh(context, new FakeApi(FOOD, TASKS), MORNING);
        assertEquals("", new Store(context).remindedOn());
    }

    @Test
    public void aNewTimeCanStillRemindToday() {
        FakeApi api = new FakeApi(FOOD, TASKS);
        RefreshWorker.refresh(context, api, MORNING);
        manager.cancel(Notifications.REMINDER);
        new Store(context).setReminderMinute(17 * 60);
        RefreshWorker.refresh(context, api, MORNING.withHour(16));
        assertNull(shown(Notifications.REMINDER));
        RefreshWorker.refresh(context, api, MORNING.withHour(17));
        assertEquals("1 task to do", title(shown(Notifications.REMINDER)));
    }

    @Test
    public void asksToSignInOnceWhenTheSignInRunsOut() {
        FakeApi api = new FakeApi(FOOD, TASKS);
        RefreshWorker.refresh(context, api, MORNING);
        api.signedOut = true;
        RefreshWorker.refresh(context, api, MORNING.plusHours(1));
        assertEquals(List.of("Tap to sign in"), widget(3));
        assertNull(shown(Notifications.REMINDER));
        assertEquals("Sign in to Honeydew", title(shown(Notifications.SIGN_IN)));

        manager.cancel(Notifications.SIGN_IN);
        RefreshWorker.refresh(context, api, MORNING.plusHours(2));
        assertNull(shown(Notifications.SIGN_IN));

        api.signedOut = false;
        RefreshWorker.refresh(context, api, MORNING.plusHours(3));
        assertEquals("3 things to do", widget(3).get(0));
    }

    @Test
    public void doesNotNagBeforeTheFirstSignIn() {
        FakeApi api = new FakeApi(FOOD, TASKS);
        api.signedOut = true;
        RefreshWorker.refresh(context, api, MORNING);
        assertNull(shown(Notifications.SIGN_IN));
    }

    @Test
    public void keepsTheLastListWhenTheAnswerIsBad() {
        FakeApi api = new FakeApi(FOOD, TASKS);
        RefreshWorker.refresh(context, api, MORNING);
        api.answers.put("/api/outstanding", "<html>");
        assertEquals(Result.retry(), RefreshWorker.refresh(context, api, MORNING));
        api.answers.clear();
        assertEquals(Result.retry(), RefreshWorker.refresh(context, api, MORNING));
        assertEquals("3 things to do", widget(3).get(0));
    }

    @Test
    public void onlyTheAppsOwnAddressIsTheApp() {
        assertTrue(MainActivity.isApp(android.net.Uri.parse(BuildConfig.BASE_URL + "/#list")));
        assertFalse(MainActivity.isApp(android.net.Uri.parse(BuildConfig.BASE_URL + ".evil.example/")));
        assertFalse(MainActivity.isApp(android.net.Uri.parse("https://team.cloudflareaccess.com/")));
    }

    private static final String KEY = "B" + "a".repeat(86);

    private final List<String> asked = new ArrayList<>();

    private FakeApi pushApi() {
        FakeApi api = new FakeApi(FOOD, TASKS);
        api.answers.put("/api/people", "{\"me\":1,\"pushKey\":\"" + KEY + "\"}");
        return api;
    }

    private void sync(FakeApi api, String day) {
        Push.sync(context, api, day, (c, key) -> asked.add(key));
    }

    @Test
    public void givesTheServerItsSubscriptionOnceADay() throws Exception {
        FakeApi api = pushApi();
        sync(api, "2026-12-23");
        assertEquals(List.of(), api.sent); // no address yet
        assertEquals(List.of(KEY), asked);
        Push.saveSubscription(context, "https://push.example/1", "public", "secret");
        sync(api, "2026-12-23");
        assertEquals(1, api.sent.size());
        assertTrue(api.sent.get(0).startsWith("PUT /api/push "));
        JSONObject given = new JSONObject(api.sent.get(0).substring("PUT /api/push ".length()));
        assertEquals("https://push.example/1", given.getString("endpoint"));
        assertEquals("public", given.getJSONObject("keys").getString("p256dh"));
        assertEquals("secret", given.getJSONObject("keys").getString("auth"));

        sync(api, "2026-12-23");
        assertEquals(1, api.sent.size()); // once a day
        sync(api, "2026-12-24");
        assertEquals(2, api.sent.size());
        new Store(context).setPushStale(); // someone signed in
        sync(api, "2026-12-24");
        assertEquals(3, api.sent.size());
        Push.saveSubscription(context, "https://push.example/2", "public", "secret");
        sync(api, "2026-12-24");
        assertEquals(4, api.sent.size());
    }

    @Test
    public void takesTheSubscriptionBackWhenNotificationsAreTurnedOff() {
        FakeApi api = pushApi();
        shadowOf(manager).setNotificationsEnabled(false);
        new Store(context).setSubscriptionKey(KEY);
        Push.saveSubscription(context, "https://push.example/1", "public", "secret");
        sync(api, "2026-12-23");
        assertEquals(List.of(), api.sent);
        shadowOf(manager).setNotificationsEnabled(true);
        sync(api, "2026-12-23");
        shadowOf(manager).setNotificationsEnabled(false);
        new Store(context).setPushStale();
        sync(api, "2026-12-23");
        sync(api, "2026-12-23");
        assertEquals(2, api.sent.size());
        assertTrue(api.sent.get(1).startsWith("DELETE /api/push "));
    }

    @Test
    public void aNewServerKeyDropsTheOldSubscription() {
        FakeApi api = pushApi();
        new Store(context).setSubscriptionKey("old");
        Push.saveSubscription(context, "https://push.example/1", "public", "secret");
        sync(api, "2026-12-23");
        assertEquals(List.of(), api.sent);
        assertNull(new Store(context).subscription());
    }

    @Test
    public void showsWhatTheOthersSend() {
        Push.show(context, "{\"title\":\"Sam nudged you\",\"body\":\"Fix the gate\",\"url\":\"/?space=1#tasks\",\"tag\":\"task-3\"}");
        Push.show(context, "{\"title\":\"Sam added to the list\",\"body\":\"Milk\",\"url\":\"/?space=1#list\",\"tag\":\"added\"}");
        Push.show(context, "not json");
        assertEquals(2, shadowOf(manager).size());
        Notification nudge = shadowOf(manager).getNotification("task-3", 4);
        assertEquals("Sam nudged you", title(nudge));
        assertEquals("nudges", nudge.getChannelId());
        assertEquals("added", shadowOf(manager).getNotification("added", 4).getChannelId());
        Intent tap = shadowOf(nudge.contentIntent).getSavedIntent();
        assertEquals(BuildConfig.BASE_URL + "/?space=1#tasks", MainActivity.pageOf(tap));
    }

    @Test
    public void opensOnlyItsOwnPages() {
        assertNull(MainActivity.pageOf(new Intent()));
        assertNull(MainActivity.pageOf(new Intent().setData(Uri.parse("https://evil.example/"))));
        assertNull(MainActivity.pageOf(new Intent().setData(Uri.parse("javascript:alert(1)"))));
    }

    @Test
    public void rowsFollowTheWidgetsHeight() {
        assertEquals(3, HoneydewWidget.rowsIn(0, WidgetOptions.USUAL));
        assertEquals(0, HoneydewWidget.rowsIn(60, WidgetOptions.USUAL));
        assertEquals(2, HoneydewWidget.rowsIn(110, WidgetOptions.USUAL));
        assertEquals(1, HoneydewWidget.rowsIn(110, new WidgetOptions("all", "", "large", false)));
    }

    @Test
    public void aWidgetShowsWhatItsSettingsChoose() {
        String tasks = TASKS + """
                ,{"id":2,"name":"Call the plumber","places":["Lake house"],"created_at":"2026-12-22T11:00:00Z","icon":"phone"}""";
        assertEquals(Result.success(), RefreshWorker.refresh(context, new FakeApi(FOOD, tasks), MORNING));
        assertEquals(List.of("2 tasks to do", "Fix the gate", "Call the plumber (Lake house)"),
                widget(5, new WidgetOptions("tasks", "", "normal", false)));
        assertEquals(List.of("2 things to get", "Get Eggs (Home, Lake house)", "Get Milk"),
                widget(5, new WidgetOptions("get", "", "small", true)));
        // What has no place counts for every place, and the rows leave the place out.
        assertEquals(List.of("3 things to do (Home)", "Fix the gate", "Get Eggs", "Get Milk"),
                widget(5, new WidgetOptions("all", "Home", "normal", false)));
        assertEquals(List.of("1 task to do (Garage)", "Fix the gate"), widget(5, new WidgetOptions("tasks", "Garage", "normal", false)));

        View view = HoneydewWidget.views(context, 5, new WidgetOptions("tasks", "", "large", false)).apply(context, new FrameLayout(context));
        ViewGroup rows = view.findViewById(R.id.rows);
        assertEquals(View.GONE, rows.getChildAt(0).findViewById(R.id.badge).getVisibility());
        assertEquals(View.VISIBLE, rows.getChildAt(1).findViewById(R.id.badge).getVisibility());
        assertEquals(R.drawable.badge_phone, HoneydewWidget.badge("phone"));
        assertEquals(0, HoneydewWidget.badge("no-such"));
    }

    @Test
    public void aReminderShowsBadgesAndPlacesAndCanTickOffItsFirstTask() {
        String tasks = TASKS + """
                ,{"id":2,"name":"Call the plumber","places":["Lake house"],"created_at":"2026-12-22T11:00:00Z","icon":"phone"}""";
        FakeApi api = new FakeApi(FOOD, tasks);
        RefreshWorker.refresh(context, api, MORNING);
        Notification reminder = shown(Notifications.REMINDER);
        assertEquals("2 tasks to do", title(reminder));
        assertEquals("Fix the gate, Call the plumber", reminder.extras.getString(Notification.EXTRA_TEXT));
        assertEquals("reminder", reminder.getChannelId());
        assertEquals("reminder_get", shown(Notifications.REMINDER_GET).getChannelId());
        assertEquals("Done: Fix the gate", reminder.actions[0].title.toString());
        assertEquals("Reminder time", reminder.actions[1].title.toString());

        View big = reminder.bigContentView.apply(context, new FrameLayout(context));
        ViewGroup rows = big.findViewById(R.id.rows);
        assertEquals(2, rows.getChildCount());
        assertEquals("Call the plumber", ((TextView) rows.getChildAt(1).findViewById(R.id.row)).getText().toString());
        assertEquals("Lake house", ((TextView) rows.getChildAt(1).findViewById(R.id.place)).getText().toString());
        assertEquals("Lake house", rows.getChildAt(1).findViewById(R.id.place_icon).getContentDescription().toString());
        assertNull(rows.getChildAt(0).findViewById(R.id.place));

        // Something to get at two places shows both icons, without the names.
        ViewGroup get = shown(Notifications.REMINDER_GET).bigContentView.apply(context, new FrameLayout(context)).findViewById(R.id.rows);
        ViewGroup both = get.getChildAt(0).findViewById(R.id.places);
        assertEquals(2, both.getChildCount());
        assertEquals(View.GONE, both.getChildAt(0).findViewById(R.id.place).getVisibility());

        // Done: it leaves the reminder and the widget at once, and the server is told.
        new DoneReceiver().onReceive(context, new Intent().putExtra("task", 1L));
        assertEquals("1 task to do", title(shown(Notifications.REMINDER)));
        assertEquals("Done: Call the plumber", shown(Notifications.REMINDER).actions[0].title.toString());
        assertEquals(List.of("3 things to do", "Call the plumber (Lake house)", "Get Eggs (Home, Lake house)", "Get Milk"), widget(5));
        assertTrue(RefreshWorker.markDone(api, 1, "America/New_York"));
        assertEquals(List.of("PUT /api/tasks/1 {\"done\":true,\"zone\":\"America\\/New_York\"}"), api.sent);
        new DoneReceiver().onReceive(context, new Intent().putExtra("task", 2L));
        assertNull(shown(Notifications.REMINDER));
        assertEquals("2 things to get", title(shown(Notifications.REMINDER_GET)));
    }

    @Test
    public void aPlaceKeepsItsShapeAndColor() throws Exception {
        RefreshWorker.refresh(context, new FakeApi(FOOD, TASKS), MORNING);
        Outstanding saved = new Store(context).outstanding();
        assertEquals(R.drawable.place_cabin, saved.placeIcon("Lake house"));
        assertEquals(0xFF4C8DFF, saved.placeColor("Lake house"));
        // A place without a look, or a shape from a newer version, is a green house.
        assertEquals(R.drawable.place_home, saved.placeIcon("Home"));
        assertEquals(0xFF5FA84A, saved.placeColor("Home"));
        assertEquals(R.drawable.place_home, Places.icon("spaceship"));
    }

    @Test
    public void aLongReminderSaysHowManyMore() {
        StringBuilder tasks = new StringBuilder(TASKS);
        for (int i = 2; i <= 9; i++) tasks.append(",{\"id\":").append(i).append(",\"name\":\"Task ").append(i).append("\",\"places\":[],\"created_at\":\"2026-12-22T11:00:00Z\"}");
        RefreshWorker.refresh(context, new FakeApi("", tasks.toString()), MORNING);
        ViewGroup rows = shown(Notifications.REMINDER).bigContentView.apply(context, new FrameLayout(context)).findViewById(R.id.rows);
        assertEquals(6, rows.getChildCount());
        assertEquals("and 4 more", ((TextView) rows.getChildAt(5).findViewById(R.id.row)).getText().toString());
        assertNull(shown(Notifications.REMINDER_GET));
    }

    @Test
    public void theSettingsScreenSavesAWidgetsChoices() {
        assertEquals(Result.success(), RefreshWorker.refresh(context, new FakeApi(FOOD, TASKS), MORNING));
        int id = shadowOf(android.appwidget.AppWidgetManager.getInstance(context)).createWidget(HoneydewWidget.class, R.layout.widget);
        new Store(context).setWidget(id, new WidgetOptions("tasks", "", "large", false));
        Intent intent = new Intent(context, WidgetSettingsActivity.class).putExtra(android.appwidget.AppWidgetManager.EXTRA_APPWIDGET_ID, id);
        try (org.robolectric.android.controller.ActivityController<WidgetSettingsActivity> screen =
                org.robolectric.Robolectric.buildActivity(WidgetSettingsActivity.class, intent).setup()) {
            android.app.AlertDialog dialog = (android.app.AlertDialog) org.robolectric.shadows.ShadowDialog.getLatestDialog();
            assertTrue(dialog.isShowing());
            dialog.getButton(android.app.AlertDialog.BUTTON_POSITIVE).performClick();
            org.robolectric.shadows.ShadowLooper.idleMainLooper();
            // Saved as it was shown: nothing was changed.
            assertEquals(new WidgetOptions("tasks", "", "large", false), new Store(context).widget(id));
            assertEquals(android.app.Activity.RESULT_OK, shadowOf(screen.get()).getResultCode());
            assertTrue(screen.get().isFinishing());
        }
    }

    @Test
    public void widgetSettingsAreKeptPerWidget() {
        Store store = new Store(context);
        assertEquals(WidgetOptions.USUAL, store.widget(7));
        WidgetOptions mine = new WidgetOptions("get", "Home", "large", true);
        store.setWidget(7, mine);
        assertEquals(mine, store.widget(7));
        assertEquals(WidgetOptions.USUAL, store.widget(8));
        assertEquals(WidgetOptions.USUAL, WidgetOptions.restore("{\"show\":\"what\",\"size\":7}"));
        store.forgetWidget(7);
        assertEquals(WidgetOptions.USUAL, store.widget(7));
    }

    @Test
    public void readsWhatAnOlderVersionSaved() throws Exception {
        Outstanding old = Outstanding.restore("[[false,\"Fix the gate\",\"\"],[true,\"Eggs\",\"Home\"]]");
        assertEquals(2, old.items.size());
        assertEquals("", old.items.get(0).icon());
        assertTrue(old.places.isEmpty());
        Outstanding now = Outstanding.restore(Outstanding.fromApi(
                "{\"places\":[\"Home\"],\"food\":[],\"tasks\":[{\"name\":\"Call\",\"places\":[],\"icon\":\"phone\"},{\"name\":\"Plain\",\"places\":[],\"icon\":null}]}").save());
        assertEquals(List.of("Home"), now.places);
        assertEquals("phone", now.items.get(0).icon());
        assertEquals("", now.items.get(1).icon());
    }
}
