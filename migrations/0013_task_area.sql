-- A task can belong to the Health page: refills and appointments, medical or dental.
ALTER TABLE tasks ADD COLUMN area TEXT; -- 'medical', 'dental', or NULL for an ordinary task
