-- The cars of a space, and the appointments that belong to one: an oil change, an inspection (src/cars.js).
-- An appointment is a task with area 'car' and the car it is for.
CREATE TABLE cars (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  space_id   INTEGER NOT NULL REFERENCES spaces(id),
  name       TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX cars_space ON cars (space_id);
ALTER TABLE tasks ADD COLUMN car_id INTEGER; -- no reference: deleting a car deletes its appointments in the same batch
