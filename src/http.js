// Shared by the parts of the API.

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export async function body(request) {
  const data = await request.json().catch(() => null);
  if (!data || typeof data !== 'object') throw new HttpError(400, 'Expected a JSON body');
  return data;
}

export function cleanName(v) {
  const name = typeof v === 'string' ? v.trim().slice(0, 100) : '';
  if (!name) throw new HttpError(400, 'name is required');
  return name;
}

export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}
