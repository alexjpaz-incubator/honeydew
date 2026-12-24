CREATE TABLE tasks (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL,
  places     TEXT NOT NULL DEFAULT '[]', -- JSON array, as in items. Empty means no place was picked
  done_at    TEXT,                       -- NULL while it still needs doing
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
