// The cars of a space. Each has appointments of its own on the Health page: tasks with area 'car' and its id.
import { HttpError, body, cleanName, json } from './http.js';

const MAX_CARS = 12;

export const listCars = async (env, space) => (await env.DB.prepare('SELECT id, name FROM cars WHERE space_id = ? ORDER BY id').bind(space.id).all()).results;

// The id of one of the space's cars, or null. For a task's car.
export async function knownCar(env, space, id) {
  if (id === null || id === undefined) return null;
  const car = Number.isInteger(id) && await env.DB.prepare('SELECT id FROM cars WHERE id = ? AND space_id = ?').bind(id, space.id).first();
  if (!car) throw new HttpError(400, 'That car was removed');
  return car.id;
}

async function add(request, env, space) {
  const name = cleanName((await body(request)).name).slice(0, 40);
  const cars = await listCars(env, space);
  if (cars.length >= MAX_CARS) throw new HttpError(400, `No more than ${MAX_CARS} cars`);
  if (cars.some((c) => c.name.toLowerCase() === name.toLowerCase())) throw new HttpError(409, `There is a car called ${name} already`);
  await env.DB.prepare('INSERT INTO cars (space_id, name) VALUES (?, ?)').bind(space.id, name).run();
  return json({ cars: await listCars(env, space) }, 201);
}

async function rename(request, env, space, id) {
  const name = cleanName((await body(request)).name).slice(0, 40);
  const done = await env.DB.prepare('UPDATE cars SET name = ? WHERE id = ? AND space_id = ?').bind(name, id, space.id).run();
  if (!done.meta.changes) throw new HttpError(404, 'That car was removed');
  return json({ cars: await listCars(env, space) });
}

// Its appointments go with it.
async function remove(env, space, id) {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM tasks WHERE space_id = ?1 AND car_id = ?2 AND EXISTS (SELECT 1 FROM cars WHERE id = ?2 AND space_id = ?1)').bind(space.id, id),
    env.DB.prepare('DELETE FROM cars WHERE id = ? AND space_id = ?').bind(id, space.id),
  ]);
  return json({ cars: await listCars(env, space) });
}

export function carsRoute(request, env, me, path) {
  const { method } = request;
  if (path === '/api/cars' && method === 'POST') return add(request, env, me.space);
  const id = Number(path.match(/^\/api\/cars\/(\d+)$/)?.[1]);
  if (id && method === 'PUT') return rename(request, env, me.space, id);
  if (id && method === 'DELETE') return remove(env, me.space, id);
  return null;
}
