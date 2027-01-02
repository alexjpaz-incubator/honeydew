-- What happened in a space, for the page behind the bell: who added, ticked off, did or nudged what (src/activity.js).
CREATE TABLE activity (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  space_id  INTEGER NOT NULL REFERENCES spaces(id),
  person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE, -- who did it
  for_id    INTEGER REFERENCES people(id) ON DELETE CASCADE,          -- set when it concerns one person only, like a reward
  verb      TEXT NOT NULL,             -- "added a task", "did", "nudged you"
  what      TEXT NOT NULL DEFAULT '',  -- the name of the thing, or the words of the notification
  hash      TEXT NOT NULL DEFAULT '',  -- where a tap goes: "#tasks"
  ref       TEXT,                      -- "task-3" or "item-5", so an undo can take its line away
  at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX activity_space ON activity (space_id, id);
