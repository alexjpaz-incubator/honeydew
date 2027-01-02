-- What one person calls another, like a name in their phone's contacts. Only the one who set it sees it.
CREATE TABLE nicknames (
  owner_id  INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE, -- who calls them that
  person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  name      TEXT NOT NULL,
  PRIMARY KEY (owner_id, person_id)
);
