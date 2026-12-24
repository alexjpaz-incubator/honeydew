-- Names the item is filed under, such as "Pets": a JSON array. A collection exists while an item is in it.
ALTER TABLE items ADD COLUMN collections TEXT NOT NULL DEFAULT '[]';
