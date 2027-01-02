package com.agentjpaz.honeydew;

import org.json.JSONException;
import org.json.JSONObject;

/**
 * What one widget on the home screen shows, chosen in its settings: everything, tasks or things to get;
 * one place or all ({@code place} empty); the text size; and whether the wallpaper shows through.
 */
record WidgetOptions(String show, String place, String size, boolean clear) {
    static final String ALL = "all";
    static final String TASKS = "tasks";
    static final String GET = "get";
    static final String SMALL = "small";
    static final String NORMAL = "normal";
    static final String LARGE = "large";
    static final WidgetOptions USUAL = new WidgetOptions(ALL, "", NORMAL, false);

    /** Text size in sp. */
    int textSize() {
        return size.equals(SMALL) ? 12 : size.equals(LARGE) ? 17 : 14;
    }

    /** The height of one row in dp. */
    int rowHeight() {
        return size.equals(SMALL) ? 23 : size.equals(LARGE) ? 31 : 26;
    }

    String save() {
        try {
            return new JSONObject().put("show", show).put("place", place).put("size", size).put("clear", clear).toString();
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    /** Anything missing or unreadable is as usual. */
    static WidgetOptions restore(String saved) {
        if (saved == null) return USUAL;
        try {
            JSONObject o = new JSONObject(saved);
            String show = o.optString("show", ALL);
            String size = o.optString("size", NORMAL);
            return new WidgetOptions(
                    show.equals(TASKS) || show.equals(GET) ? show : ALL,
                    o.optString("place", ""),
                    size.equals(SMALL) || size.equals(LARGE) ? size : NORMAL,
                    o.optBoolean("clear", false));
        } catch (JSONException e) {
            return USUAL;
        }
    }
}
