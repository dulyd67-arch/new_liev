/** JSON requests with one deadline covering both response headers and body. */
export class ApiError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
    this.name = 'ApiError';
  }
}

export async function requestJson<T>(
  input: RequestInfo | URL,
  options: RequestInit = {},
  timeoutMs = 20_000,
): Promise<T> {
  const controller = new AbortController();
  const parent = options.signal;
  const cancel = () => controller.abort(parent?.reason);
  if (parent?.aborted) cancel();
  else parent?.addEventListener('abort', cancel, { once: true });
  const deadline = setTimeout(() => controller.abort(new DOMException('The request timed out.', 'TimeoutError')), timeoutMs);
  try {
    const response = await fetch(input, { ...options, signal: controller.signal });
    if (response.status === 204) return undefined as T;
    let data: unknown;
    try { data = await response.json(); }
    catch (error) {
      if (controller.signal.aborted) throw error;
      data = null;
    }
    if (!response.ok) {
      const message = data && typeof data === 'object' && 'message' in data && typeof data.message === 'string'
        ? data.message : 'The request could not be completed.';
      throw new ApiError(response.status, message);
    }
    return data as T;
  } finally {
    clearTimeout(deadline);
    parent?.removeEventListener('abort', cancel);
  }
}
