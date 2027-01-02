-- An optional small picture for a task, such as a light bulb. One of the names in src/badges.js.
ALTER TABLE tasks ADD COLUMN icon TEXT; -- NULL when it has none
