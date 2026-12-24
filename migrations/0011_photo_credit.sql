-- Where a photo found with Find a photo came from. NULL for the person's own photos.
ALTER TABLE items ADD COLUMN photo_credit TEXT;     -- who to credit, such as "Ann Lee on Pexels"
ALTER TABLE items ADD COLUMN photo_credit_url TEXT; -- the photo's or product's page there
