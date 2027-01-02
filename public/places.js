// How a place is drawn: its shape and color, as src/places.js lists them.
import { esc } from './util.js';

export const PLACE_ICONS = {"home": "House", "cottage": "Cottage", "outline": "Outlined house", "roof": "Roof", "modern": "Modern house", "heart": "House with a heart", "family": "Houses", "city": "House in town", "farm": "Farmhouse", "cabin": "Cabin", "barn": "Barn", "castle": "Castle", "greenhouse": "Greenhouse", "garage": "Garage", "apartment": "Apartments", "office": "Office", "store": "Store", "warehouse": "Warehouse", "tent": "Tent", "beach": "Beach", "woods": "Woods", "island": "Island"};
export const PLACE_COLORS = {"green": "Green", "blue": "Blue", "orange": "Orange", "purple": "Purple", "teal": "Teal", "pink": "Pink", "yellow": "Yellow", "red": "Red", "gray": "Gray"};

// looks: { place: { icon, color } }, as the server sends it. A place that is not in it gets a plain house.
export const placeIco = (looks, place) => {
  const { icon = 'home', color = 'green' } = looks?.[place] ?? {};
  return `<svg class="ico pc-${esc(color)}" aria-hidden="true"><use href="#i-place-${esc(icon)}"/></svg>`;
};
