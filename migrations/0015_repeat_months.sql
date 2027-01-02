-- A task can come back every so many calendar months instead of days: an appointment every 3 months.
ALTER TABLE tasks ADD COLUMN repeat_months INTEGER; -- 1 to 24, or NULL. Never set together with repeat_days
