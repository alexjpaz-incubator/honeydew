// How a place is drawn: one of these shapes in one of these colors. The page (public/places.js, public/index.html
// and styles.css) and the Android app (Places.java) have the same names.
export const PLACE_ICONS = ["home", "cottage", "outline", "roof", "modern", "heart", "family", "city", "farm", "cabin", "barn", "castle", "greenhouse", "garage", "apartment", "office", "store", "warehouse", "tent", "beach", "woods", "island"];
export const PLACE_COLORS = ["green", "blue", "orange", "purple", "teal", "pink", "yellow", "red", "gray"];

// Every place with its look: what was chosen, or a house in the color of its position.
export function looksOf(places, saved) {
  return Object.fromEntries(places.map((p, i) => [p, {
    icon: PLACE_ICONS.includes(saved[p]?.icon) ? saved[p].icon : PLACE_ICONS[0],
    color: PLACE_COLORS.includes(saved[p]?.color) ? saved[p].color : PLACE_COLORS[i % PLACE_COLORS.length],
  }]));
}
