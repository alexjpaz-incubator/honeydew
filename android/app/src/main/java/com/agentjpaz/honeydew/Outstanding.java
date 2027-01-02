package com.agentjpaz.honeydew;

import android.content.Context;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** What is left to do: open tasks first, then food marked "Get more". */
final class Outstanding {
    /** One line. {@code place} is empty when none was picked; {@code icon} is a task's badge, or empty; {@code id} is 0 when unknown. */
    record Item(boolean food, String name, String place, String icon, long id) {
        String label(Context context) {
            String what = food ? context.getString(R.string.to_get, name) : name;
            return place.isEmpty() ? what : context.getString(R.string.at_place, what, place);
        }

        /** Something without a place counts for every place. */
        boolean at(String where) {
            return where.isEmpty() || place.isEmpty() || Arrays.asList(place.split(", ")).contains(where);
        }
    }

    final List<Item> items;
    /** The places of this Honeydew, for a widget to choose from. */
    final List<String> places;

    /** How each place is drawn: its name to { icon, color }, as the server names them. Empty from an older save. */
    final JSONObject looks;

    private Outstanding(List<Item> items, List<String> places, JSONObject looks) {
        this.items = items;
        this.places = places;
        this.looks = looks == null ? new JSONObject() : looks;
    }

    /** The drawable of a place's shape. */
    int placeIcon(String place) {
        JSONObject look = looks.optJSONObject(place);
        return Places.icon(look == null ? "" : look.optString("icon"));
    }

    /** A place's color. */
    int placeColor(String place) {
        JSONObject look = looks.optJSONObject(place);
        return Places.color(look == null ? "" : look.optString("color"));
    }

    /** From the answer of /api/outstanding. */
    static Outstanding fromApi(String answer) throws JSONException {
        JSONObject lists = new JSONObject(answer);
        List<Item> items = new ArrayList<>();
        add(items, lists.getJSONArray("tasks"), false);
        add(items, lists.getJSONArray("food"), true);
        return new Outstanding(items, strings(lists.optJSONArray("places")), lists.optJSONObject("looks"));
    }

    private static List<String> strings(JSONArray list) throws JSONException {
        List<String> names = new ArrayList<>();
        if (list != null) for (int i = 0; i < list.length(); i++) names.add(list.getString(i));
        return names;
    }

    private static void add(List<Item> items, JSONArray list, boolean food) throws JSONException {
        for (int i = 0; i < list.length(); i++) {
            JSONObject item = list.getJSONObject(i);
            String icon = item.isNull("icon") ? "" : item.optString("icon");
            items.add(new Item(food, item.getString("name"), String.join(", ", strings(item.getJSONArray("places"))), icon, item.optLong("id", 0)));
        }
    }

    /** What matches a widget's choices, in the same order. */
    List<Item> shown(WidgetOptions options) {
        List<Item> list = new ArrayList<>();
        for (Item item : items) {
            boolean kind = options.show().equals(WidgetOptions.ALL) || options.show().equals(item.food ? WidgetOptions.GET : WidgetOptions.TASKS);
            if (kind && item.at(options.place())) list.add(item);
        }
        return list;
    }

    /** Tasks, or things to get. */
    List<Item> only(boolean food) {
        List<Item> list = new ArrayList<>();
        for (Item item : items) if (item.food == food) list.add(item);
        return list;
    }

    /** The same without one task, which was just done. */
    Outstanding withoutTask(long id) {
        List<Item> list = new ArrayList<>();
        for (Item item : items) if (item.food || item.id != id) list.add(item);
        return new Outstanding(list, places, looks);
    }

    String save() {
        try {
            JSONArray list = new JSONArray();
            for (Item item : items) list.put(new JSONArray(List.of(item.food, item.name, item.place, item.icon, item.id)));
            return new JSONObject().put("items", list).put("places", new JSONArray(places)).put("looks", looks).toString();
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    /** Also reads what older versions saved: a bare list, without icons, ids or places, and one without looks. */
    static Outstanding restore(String saved) throws JSONException {
        boolean old = saved.startsWith("[");
        JSONObject whole = old ? null : new JSONObject(saved);
        JSONArray list = old ? new JSONArray(saved) : whole.getJSONArray("items");
        List<Item> items = new ArrayList<>();
        for (int i = 0; i < list.length(); i++) {
            JSONArray item = list.getJSONArray(i);
            items.add(new Item(item.getBoolean(0), item.getString(1), item.getString(2), item.optString(3, ""), item.optLong(4, 0)));
        }
        return new Outstanding(items, old ? new ArrayList<>() : strings(whole.getJSONArray("places")), old ? null : whole.optJSONObject("looks"));
    }
}
