package com.agentjpaz.honeydew;

import android.content.Context;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** What is left to do: open tasks first, then food marked "Get more". */
final class Outstanding {
    /** One line. {@code place} is empty when none was picked. */
    record Item(boolean food, String name, String place) {
        String label(Context context) {
            String what = food ? context.getString(R.string.to_get, name) : name;
            return place.isEmpty() ? what : context.getString(R.string.at_place, what, place);
        }
    }

    final List<Item> items;

    private Outstanding(List<Item> items) {
        this.items = items;
    }

    /** From the answer of /api/outstanding. */
    static Outstanding fromApi(String answer) throws JSONException {
        JSONObject lists = new JSONObject(answer);
        List<Item> items = new ArrayList<>();
        add(items, lists.getJSONArray("tasks"), false);
        add(items, lists.getJSONArray("food"), true);
        return new Outstanding(items);
    }

    private static void add(List<Item> items, JSONArray list, boolean food) throws JSONException {
        for (int i = 0; i < list.length(); i++) {
            JSONObject item = list.getJSONObject(i);
            JSONArray places = item.getJSONArray("places");
            List<String> names = new ArrayList<>();
            for (int j = 0; j < places.length(); j++) names.add(places.getString(j));
            items.add(new Item(food, item.getString("name"), String.join(", ", names)));
        }
    }

    String save() {
        JSONArray list = new JSONArray();
        for (Item item : items) list.put(new JSONArray(List.of(item.food, item.name, item.place)));
        return list.toString();
    }

    static Outstanding restore(String saved) throws JSONException {
        List<Item> items = new ArrayList<>();
        JSONArray list = new JSONArray(saved);
        for (int i = 0; i < list.length(); i++) {
            JSONArray item = list.getJSONArray(i);
            items.add(new Item(item.getBoolean(0), item.getString(1), item.getString(2)));
        }
        return new Outstanding(items);
    }
}
