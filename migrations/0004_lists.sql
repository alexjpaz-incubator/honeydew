-- Lists people name, such as "Today". An item that is needed is on one of them.
CREATE TABLE lists (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL COLLATE NOCASE UNIQUE,
  places     TEXT NOT NULL DEFAULT '[]', -- JSON array: given to items put on this list. Empty means none
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
INSERT INTO lists (name) VALUES ('To get');

ALTER TABLE items ADD COLUMN list_id INTEGER REFERENCES lists(id); -- NULL when it isn't needed
UPDATE items SET list_id = (SELECT id FROM lists) WHERE needed_at IS NOT NULL;
