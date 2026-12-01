export class ApiError extends Error {
  constructor(message, status = 0, code = 'CONNECTION', retry = 0) {
    super(message);
    Object.assign(this, { status, code, retry });
  }
}

export async function api(path, body) {
  let response;
  try {
    response = await fetch('/api' + path, {
      credentials: 'same-origin',
      signal: AbortSignal.timeout(8000),
      ...(body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    });
  } catch {
    throw new ApiError('No hay conexión con el servidor. Puedes reintentar sin perder tu progreso guardado.');
  }
  let data;
  try {
    data = await response.json();
  } catch {
    throw new ApiError('El servidor respondió con un formato inesperado.', response.status);
  }
  if (!response.ok) {
    throw new ApiError(data.message, response.status, data.code, Number(response.headers.get('Retry-After') ?? 0));
  }
  return data;
}

export const gamePath = (id, action = '') => '/games/' + encodeURIComponent(id) + (action ? '/' + action : '');
