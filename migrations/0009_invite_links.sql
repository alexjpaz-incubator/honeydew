-- An invite is a link that one person can use once, instead of an address that may sign in.
-- The ones that were still waiting become links too, so the owner can send those.
CREATE TABLE new_invites (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  token      TEXT NOT NULL UNIQUE,                   -- the secret in the link
  label      TEXT NOT NULL DEFAULT '',               -- who it is for, as the owner wrote it
  space_id   INTEGER NOT NULL REFERENCES spaces(id), -- where the invite was made
  own        INTEGER NOT NULL DEFAULT 0,             -- 1: they start a space of their own instead of joining this one
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
INSERT INTO new_invites (token, label, space_id, own) SELECT lower(hex(randomblob(16))), email, space_id, own FROM invites;
DROP TABLE invites;
ALTER TABLE new_invites RENAME TO invites;
