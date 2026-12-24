-- A task can come back some days after it was done, such as the cat litter.
ALTER TABLE tasks ADD COLUMN repeat_days INTEGER; -- NULL when it doesn't repeat
ALTER TABLE tasks ADD COLUMN due_at TEXT;         -- when it comes back, or came back. NULL when it never did
ALTER TABLE tasks ADD COLUMN zone TEXT;           -- time zone of whoever changed it last, so it comes back at their midnight

-- Each time someone finished a task. It outlives the task, so task_id refers to nothing.
CREATE TABLE completions (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  space_id  INTEGER NOT NULL REFERENCES spaces(id),
  task_id   INTEGER NOT NULL,
  person_id INTEGER NOT NULL REFERENCES people(id),
  done_at   TEXT NOT NULL
);
CREATE INDEX completions_task ON completions (task_id);
CREATE INDEX completions_space ON completions (space_id, done_at);
