-- Collections became tags, and lists can have them too. A tag exists while an item or a list has it.
ALTER TABLE items RENAME COLUMN collections TO tags;
ALTER TABLE lists ADD COLUMN tags TEXT NOT NULL DEFAULT '[]'; -- JSON array of names, as in items
