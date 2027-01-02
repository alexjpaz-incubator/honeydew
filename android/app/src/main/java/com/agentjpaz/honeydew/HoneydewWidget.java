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
                String text = options.place().isEmpty() ? item.label(context) : new Outstanding.Item(item.food(), item.name(), "", "", 0).label(context);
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
            case "heart" -> R.drawable.badge_heart;
            case "pill" -> R.drawable.badge_pill;
            case "pharmacy" -> R.drawable.badge_pharmacy;
            case "tooth" -> R.drawable.badge_tooth;
            case "doctor" -> R.drawable.badge_doctor;
            case "stethoscope" -> R.drawable.badge_stethoscope;
            case "hospital" -> R.drawable.badge_hospital;
            case "vaccine" -> R.drawable.badge_vaccine;
            case "pulse" -> R.drawable.badge_pulse;
            case "blood" -> R.drawable.badge_blood;
            case "bandage" -> R.drawable.badge_bandage;
            case "thermometer" -> R.drawable.badge_thermometer;
            case "sick" -> R.drawable.badge_sick;
            case "mask" -> R.drawable.badge_mask;
            case "eye" -> R.drawable.badge_eye;
            case "ear" -> R.drawable.badge_ear;
            case "mind" -> R.drawable.badge_mind;
            case "calm" -> R.drawable.badge_calm;
            case "spa" -> R.drawable.badge_spa;
            case "sleep" -> R.drawable.badge_sleep;
            case "scale" -> R.drawable.badge_scale;
            case "gym" -> R.drawable.badge_gym;
            case "run" -> R.drawable.badge_run;
            case "handwash" -> R.drawable.badge_handwash;
            case "soap" -> R.drawable.badge_soap;
            case "bulb" -> R.drawable.badge_bulb;
            case "wrench" -> R.drawable.badge_wrench;
            case "home" -> R.drawable.badge_home;
            case "trash" -> R.drawable.badge_trash;
            case "drop" -> R.drawable.badge_drop;
            case "broom" -> R.drawable.badge_broom;
            case "laundry" -> R.drawable.badge_laundry;
            case "iron" -> R.drawable.badge_iron;
            case "hanger" -> R.drawable.badge_hanger;
            case "fridge" -> R.drawable.badge_fridge;
            case "microwave" -> R.drawable.badge_microwave;
            case "blender" -> R.drawable.badge_blender;
            case "bed" -> R.drawable.badge_bed;
            case "bath" -> R.drawable.badge_bath;
            case "shower" -> R.drawable.badge_shower;
            case "sofa" -> R.drawable.badge_sofa;
            case "window" -> R.drawable.badge_window;
            case "door" -> R.drawable.badge_door;
            case "garage" -> R.drawable.badge_garage;
            case "roof" -> R.drawable.badge_roof;
            case "fence" -> R.drawable.badge_fence;
            case "deck" -> R.drawable.badge_deck;
            case "key" -> R.drawable.badge_key;
            case "lock" -> R.drawable.badge_lock;
            case "plug" -> R.drawable.badge_plug;
            case "bolt" -> R.drawable.badge_bolt;
            case "battery" -> R.drawable.badge_battery;
            case "fire" -> R.drawable.badge_fire;
            case "snow" -> R.drawable.badge_snow;
            case "sun" -> R.drawable.badge_sun;
            case "air" -> R.drawable.badge_air;
            case "hvac" -> R.drawable.badge_hvac;
            case "paint" -> R.drawable.badge_paint;
            case "hammer" -> R.drawable.badge_hammer;
            case "tools" -> R.drawable.badge_tools;
            case "saw" -> R.drawable.badge_saw;
            case "pipe" -> R.drawable.badge_pipe;
            case "recycle" -> R.drawable.badge_recycle;
            case "compost" -> R.drawable.badge_compost;
            case "grill" -> R.drawable.badge_grill;
            case "pool" -> R.drawable.badge_pool;
            case "paw" -> R.drawable.badge_paw;
            case "cat" -> R.drawable.badge_cat;
            case "dog" -> R.drawable.badge_dog;
            case "walk" -> R.drawable.badge_walk;
            case "bone" -> R.drawable.badge_bone;
            case "bird" -> R.drawable.badge_bird;
            case "fish" -> R.drawable.badge_fish;
            case "fishbowl" -> R.drawable.badge_fishbowl;
            case "rodent" -> R.drawable.badge_rodent;
            case "turtle" -> R.drawable.badge_turtle;
            case "snake" -> R.drawable.badge_snake;
            case "horse" -> R.drawable.badge_horse;
            case "cow" -> R.drawable.badge_cow;
            case "pig" -> R.drawable.badge_pig;
            case "sheep" -> R.drawable.badge_sheep;
            case "duck" -> R.drawable.badge_duck;
            case "owl" -> R.drawable.badge_owl;
            case "bee" -> R.drawable.badge_bee;
            case "butterfly" -> R.drawable.badge_butterfly;
            case "ladybug" -> R.drawable.badge_ladybug;
            case "spider" -> R.drawable.badge_spider;
            case "snail" -> R.drawable.badge_snail;
            case "bat" -> R.drawable.badge_bat;
            case "elephant" -> R.drawable.badge_elephant;
            case "penguin" -> R.drawable.badge_penguin;
            case "dolphin" -> R.drawable.badge_dolphin;
            case "rabbit" -> R.drawable.badge_rabbit;
            case "bug" -> R.drawable.badge_bug;
            case "leaf" -> R.drawable.badge_leaf;
            case "grass" -> R.drawable.badge_grass;
            case "yard" -> R.drawable.badge_yard;
            case "tree" -> R.drawable.badge_tree;
            case "forest" -> R.drawable.badge_forest;
            case "flower" -> R.drawable.badge_flower;
            case "farm" -> R.drawable.badge_farm;
            case "car" -> R.drawable.badge_car;
            case "gas" -> R.drawable.badge_gas;
            case "charger" -> R.drawable.badge_charger;
            case "carwash" -> R.drawable.badge_carwash;
            case "repair" -> R.drawable.badge_repair;
            case "bike" -> R.drawable.badge_bike;
            case "scooter" -> R.drawable.badge_scooter;
            case "bus" -> R.drawable.badge_bus;
            case "train" -> R.drawable.badge_train;
            case "taxi" -> R.drawable.badge_taxi;
            case "plane" -> R.drawable.badge_plane;
            case "boat" -> R.drawable.badge_boat;
            case "luggage" -> R.drawable.badge_luggage;
            case "map" -> R.drawable.badge_map;
            case "globe" -> R.drawable.badge_globe;
            case "cart" -> R.drawable.badge_cart;
            case "bag" -> R.drawable.badge_bag;
            case "store" -> R.drawable.badge_store;
            case "tag" -> R.drawable.badge_tag;
            case "box" -> R.drawable.badge_box;
            case "truck" -> R.drawable.badge_truck;
            case "food" -> R.drawable.badge_food;
            case "lunch" -> R.drawable.badge_lunch;
            case "pizza" -> R.drawable.badge_pizza;
            case "coffee" -> R.drawable.badge_coffee;
            case "bar" -> R.drawable.badge_bar;
            case "bottle" -> R.drawable.badge_bottle;
            case "egg" -> R.drawable.badge_egg;
            case "bread" -> R.drawable.badge_bread;
            case "cookie" -> R.drawable.badge_cookie;
            case "cake" -> R.drawable.badge_cake;
            case "icecream" -> R.drawable.badge_icecream;
            case "person" -> R.drawable.badge_person;
            case "family" -> R.drawable.badge_family;
            case "group" -> R.drawable.badge_group;
            case "baby" -> R.drawable.badge_baby;
            case "crib" -> R.drawable.badge_crib;
            case "toys" -> R.drawable.badge_toys;
            case "elder" -> R.drawable.badge_elder;
            case "access" -> R.drawable.badge_access;
            case "smile" -> R.drawable.badge_smile;
            case "thumb" -> R.drawable.badge_thumb;
            case "care" -> R.drawable.badge_care;
            case "chat" -> R.drawable.badge_chat;
            case "phone" -> R.drawable.badge_phone;
            case "mail" -> R.drawable.badge_mail;
            case "money" -> R.drawable.badge_money;
            case "card" -> R.drawable.badge_card;
            case "bank" -> R.drawable.badge_bank;
            case "piggy" -> R.drawable.badge_piggy;
            case "receipt" -> R.drawable.badge_receipt;
            case "bill" -> R.drawable.badge_bill;
            case "law" -> R.drawable.badge_law;
            case "id" -> R.drawable.badge_id;
            case "vote" -> R.drawable.badge_vote;
            case "work" -> R.drawable.badge_work;
            case "school" -> R.drawable.badge_school;
            case "book" -> R.drawable.badge_book;
            case "library" -> R.drawable.badge_library;
            case "post" -> R.drawable.badge_post;
            case "document" -> R.drawable.badge_document;
            case "sign" -> R.drawable.badge_sign;
            case "scissors" -> R.drawable.badge_scissors;
            case "computer" -> R.drawable.badge_computer;
            case "printer" -> R.drawable.badge_printer;
            case "wifi" -> R.drawable.badge_wifi;
            case "shield" -> R.drawable.badge_shield;
            case "science" -> R.drawable.badge_science;
            case "calc" -> R.drawable.badge_calc;
            case "tv" -> R.drawable.badge_tv;
            case "movie" -> R.drawable.badge_movie;
            case "camera" -> R.drawable.badge_camera;
            case "video" -> R.drawable.badge_video;
            case "music" -> R.drawable.badge_music;
            case "piano" -> R.drawable.badge_piano;
            case "mic" -> R.drawable.badge_mic;
            case "art" -> R.drawable.badge_art;
            case "theater" -> R.drawable.badge_theater;
            case "game" -> R.drawable.badge_game;
            case "soccer" -> R.drawable.badge_soccer;
            case "basketball" -> R.drawable.badge_basketball;
            case "tennis" -> R.drawable.badge_tennis;
            case "golf" -> R.drawable.badge_golf;
            case "hike" -> R.drawable.badge_hike;
            case "kayak" -> R.drawable.badge_kayak;
            case "ski" -> R.drawable.badge_ski;
            case "beach" -> R.drawable.badge_beach;
            case "party" -> R.drawable.badge_party;
            case "gift" -> R.drawable.badge_gift;
            case "ticket" -> R.drawable.badge_ticket;
            case "calendar" -> R.drawable.badge_calendar;
            case "flag" -> R.drawable.badge_flag;
            case "star" -> R.drawable.badge_star;
            case "warning" -> R.drawable.badge_warning;
            case "clock" -> R.drawable.badge_clock;
            case "alarm" -> R.drawable.badge_alarm;
            case "timer" -> R.drawable.badge_timer;
            case "hourglass" -> R.drawable.badge_hourglass;
            case "again" -> R.drawable.badge_again;
            case "pin" -> R.drawable.badge_pin;
            case "bell" -> R.drawable.badge_bell;
            case "idea" -> R.drawable.badge_idea;
            case "help" -> R.drawable.badge_help;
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
