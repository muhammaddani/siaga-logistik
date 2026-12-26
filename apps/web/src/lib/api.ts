export class ApiFailure extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Server tidak terjangkau: tidak ada sinyal, waktu habis, atau server sedang mati. */
export class NetworkFailure extends Error {
  constructor() {
    super('Server tidak terjangkau');
  }
}

export async function api<T>(
  path: string,
  options: { body?: unknown; key?: string; method?: 'GET' | 'POST' } = {},
): Promise<T> {
  let response: Response;
  let payload: unknown;
  // Foto dikirim apa adanya sebagai berkas; selain itu JSON.
  const { body } = options;
  const file = body instanceof Blob ? body : null;
  try {
    response = await fetch(`/api${path}`, {
      method: options.method ?? 'GET',
      headers: {
        ...(body === undefined ? {} : { 'Content-Type': file ? file.type : 'application/json' }),
        ...(options.key ? { 'Idempotency-Key': options.key } : {}),
      },
      ...(body === undefined ? {} : { body: file ?? JSON.stringify(body) }),
      // Foto butuh waktu lebih lama di jaringan lemah.
      signal: AbortSignal.timeout(file ? 90_000 : 20_000),
    });
    payload = await response.json();
  } catch {
    throw new NetworkFailure();
  }
  if (response.status === 502 || response.status === 503 || response.status === 504) {
    throw new NetworkFailure();
  }
  if (!response.ok) {
    const message = (payload as { message?: string }).message ?? 'Permintaan gagal';
    throw new ApiFailure(response.status, message);
  }
  return payload as T;
}
