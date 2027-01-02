-- Someone's Google Tasks, kept the same as a space's tasks (src/google.js). The app's own Google key is in settings.
CREATE TABLE google_links (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  person_id    INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  space_id     INTEGER NOT NULL REFERENCES spaces(id),
  refresh_token TEXT NOT NULL,
  access_token TEXT,           -- kept until expires_at, to ask Google for a new one less often
  expires_at   TEXT,
  list_id      TEXT NOT NULL,  -- the list in their Google Tasks
  synced_at    TEXT,           -- NULL when there is more to do at the next chance
  syncing_at   TEXT,           -- set while one sync runs, so two don't make everything twice
  error        TEXT,           -- why the last sync failed, in words for the person
  UNIQUE (person_id, space_id)
);

-- One task and its twin at Google, with what both sides last agreed on. That tells which side changed since.
-- No reference to tasks: a row that outlives its task says the twin is to be deleted too.
CREATE TABLE google_tasks (
  link_id   INTEGER NOT NULL REFERENCES google_links(id) ON DELETE CASCADE,
  task_id   INTEGER NOT NULL,
  google_id TEXT NOT NULL,
  title     TEXT NOT NULL,
  due       TEXT NOT NULL DEFAULT '', -- yyyy-mm-dd, or empty
  done      INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (link_id, task_id)
);

-- A sign-in at Google that is under way: the random value that comes back with it says whose it is.
CREATE TABLE google_states (
  state      TEXT PRIMARY KEY,
  person_id  INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  space_id   INTEGER NOT NULL REFERENCES spaces(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- An appointment that was taken from someone's Google Calendar remembers which event, so it is offered once and
-- follows the event when its day moves. Events they said no to are remembered too.
ALTER TABLE tasks ADD COLUMN google_event TEXT;
CREATE TABLE google_skipped (
  person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  event     TEXT NOT NULL,
  PRIMARY KEY (person_id, event)
);
