-- A space is one household's Honeydew: its own items, lists, tasks and places. What was here becomes the first one.
CREATE TABLE spaces (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL,
  places     TEXT NOT NULL DEFAULT '[]',     -- JSON array of names, offered for its items and tasks
  owner_id   INTEGER REFERENCES people(id),  -- NULL only until the first person ever signs in
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
INSERT INTO spaces (id, name, places, owner_id)
  VALUES (1, coalesce((SELECT name || '''s Honeydew' FROM people ORDER BY id LIMIT 1), 'Our Honeydew'), '["Home","Lake house"]', (SELECT min(id) FROM people));

CREATE TABLE members (
  space_id  INTEGER NOT NULL REFERENCES spaces(id),
  person_id INTEGER NOT NULL REFERENCES people(id),
  PRIMARY KEY (space_id, person_id)
);
INSERT INTO members (space_id, person_id) SELECT 1, id FROM people;
ALTER TABLE people ADD COLUMN space_id INTEGER REFERENCES spaces(id); -- the one they are looking at
UPDATE people SET space_id = 1;

-- Addresses that may join. It goes when they first sign in.
CREATE TABLE invites (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  email      TEXT NOT NULL,
  space_id   INTEGER NOT NULL REFERENCES spaces(id), -- where the invite was made
  own        INTEGER NOT NULL DEFAULT 0,             -- 1: they start a space of their own instead of joining this one
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (email, space_id)
);

-- No default on purpose: a row saved without its space shows up for nobody.
ALTER TABLE items ADD COLUMN space_id INTEGER REFERENCES spaces(id);
UPDATE items SET space_id = 1;
CREATE INDEX items_space ON items (space_id);
ALTER TABLE tasks ADD COLUMN space_id INTEGER REFERENCES spaces(id);
UPDATE tasks SET space_id = 1;
CREATE INDEX tasks_space ON tasks (space_id);

-- List names were unique across everyone, so the table is made again. Items refer to it, so their list is set aside meanwhile.
ALTER TABLE items ADD COLUMN kept_list INTEGER;
UPDATE items SET kept_list = list_id, list_id = NULL;
CREATE TABLE new_lists (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  space_id   INTEGER NOT NULL REFERENCES spaces(id),
  name       TEXT NOT NULL COLLATE NOCASE,
  places     TEXT NOT NULL DEFAULT '[]', -- JSON array: given to items put on this list. Empty means none
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  tags       TEXT NOT NULL DEFAULT '[]', -- JSON array of names, as in items
  UNIQUE (space_id, name)
);
INSERT INTO new_lists (id, space_id, name, places, created_at, tags) SELECT id, 1, name, places, created_at, tags FROM lists;
DROP TABLE lists;
ALTER TABLE new_lists RENAME TO lists;
UPDATE items SET list_id = kept_list;
ALTER TABLE items DROP COLUMN kept_list;
