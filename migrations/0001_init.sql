CREATE TABLE items (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL,
  photo      TEXT,                       -- R2 object key
  needed_at  TEXT,                       -- when "Get more" was tapped; NULL when it isn't on the list
  places     TEXT NOT NULL DEFAULT '[]', -- JSON array: where it is needed. Empty means no place was picked
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
