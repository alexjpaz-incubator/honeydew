package com.agentjpaz.honeydew;

/** How a place is drawn: its shape and color, by the names in src/places.js of the web app. */
final class Places {
    private Places() {}

    /** The drawable of a shape. One this version doesn't know is drawn as a house. */
    static int icon(String name) {
        switch (name) {
            case "cottage": return R.drawable.place_cottage;
            case "outline": return R.drawable.place_outline;
            case "roof": return R.drawable.place_roof;
            case "modern": return R.drawable.place_modern;
            case "heart": return R.drawable.place_heart;
            case "family": return R.drawable.place_family;
            case "city": return R.drawable.place_city;
            case "farm": return R.drawable.place_farm;
            case "cabin": return R.drawable.place_cabin;
            case "barn": return R.drawable.place_barn;
            case "castle": return R.drawable.place_castle;
            case "greenhouse": return R.drawable.place_greenhouse;
            case "garage": return R.drawable.place_garage;
            case "apartment": return R.drawable.place_apartment;
            case "office": return R.drawable.place_office;
            case "store": return R.drawable.place_store;
            case "warehouse": return R.drawable.place_warehouse;
            case "tent": return R.drawable.place_tent;
            case "beach": return R.drawable.place_beach;
            case "woods": return R.drawable.place_woods;
            case "island": return R.drawable.place_island;
            default: return R.drawable.place_home;
        }
    }

    /** A color as ARGB. One this version doesn't know is green. */
    static int color(String name) {
        switch (name) {
            case "blue": return 0xFF4C8DFF;
            case "orange": return 0xFFEF8A2B;
            case "purple": return 0xFF9B6BDF;
            case "teal": return 0xFF1AA89A;
            case "pink": return 0xFFE0559B;
            case "yellow": return 0xFFD9A521;
            case "red": return 0xFFE5544F;
            case "gray": return 0xFF8A9484;
            default: return 0xFF5FA84A;
        }
    }
}
