// What one person calls another (the nicknames table). Only the one who set a nickname sees it.

// SQL for the name that `viewer` sees for the person whose id is in the column `id`: their nickname for that
// person, or the name the person gave themselves. viewer is a number from our own database, never typed text.
export const nameFor = (viewer, id = 'people.id', name = 'people.name') => `coalesce((SELECT name FROM nicknames WHERE owner_id = ${Number(viewer)} AND person_id = ${id}), ${name})`;
