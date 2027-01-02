-- How each place is drawn: { "Home": { "icon": "cabin", "color": "blue" } }. A place that is not in it gets a house, colored by its position.
ALTER TABLE spaces ADD COLUMN place_looks TEXT NOT NULL DEFAULT '{}';
