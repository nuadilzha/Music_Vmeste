const cache = new Map<string, { etag: string; value: unknown }>();
let cacheVersion = 0;
export class RequestError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
export async function api<T = unknown>(
  path: string,
  method = 'GET',
  data?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const cacheable = method === 'GET' && ['/bootstrap', '/chats', '/messages'].includes(path);
  if (method !== 'GET') {
    cacheVersion++;
    cache.clear();
  }
  const version = cacheVersion;
  const saved = cacheable ? cache.get(path) : undefined;
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: {
        ...(data === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(saved ? { 'If-None-Match': saved.etag } : {}),
      },
      body: data === undefined ? undefined : JSON.stringify(data),
      signal,
    });
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw error;
    throw new Error('Нет связи с сервером. Проверьте соединение и повторите попытку.');
  }
  if (response.status === 304 && saved) return saved.value as T;
  let value: { error?: string };
  try {
    value = await response.json();
  } catch {
    throw new Error('Сервер недоступен. Обновите страницу или повторите попытку позже.');
  }
  if (!response.ok)
    throw new RequestError(value.error || 'Не удалось выполнить запрос.', response.status);
  const etag = response.headers.get('etag');
  if (cacheable && etag && version === cacheVersion) cache.set(path, { etag, value });
  return value as T;
}
