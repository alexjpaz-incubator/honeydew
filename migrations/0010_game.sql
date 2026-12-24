-- Game mode: finished tasks earn points, and people spend them on rewards they set for each other.
ALTER TABLE spaces ADD COLUMN game INTEGER NOT NULL DEFAULT 0;        -- 1 while it is on
ALTER TABLE tasks ADD COLUMN points INTEGER NOT NULL DEFAULT 10;      -- what finishing it earns
ALTER TABLE completions ADD COLUMN points INTEGER NOT NULL DEFAULT 0; -- what this one earned; 0 when the mode was off

CREATE TABLE rewards (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  space_id    INTEGER NOT NULL REFERENCES spaces(id),
  name        TEXT NOT NULL,
  cost        INTEGER NOT NULL,
  from_id     INTEGER NOT NULL REFERENCES people(id), -- who set it, and makes it happen
  for_id      INTEGER NOT NULL REFERENCES people(id), -- who can unlock it
  unlocked_at TEXT,                                   -- its cost is spent from then on
  given_at    TEXT,                                   -- when it had happened
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX rewards_space ON rewards (space_id);
