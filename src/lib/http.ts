/**
 * Safely parses JSON from fetch Response objects without throwing
 * `SyntaxError: Unexpected token ... is not valid JSON` when gateways
 * (e.g. Vercel 504/502) return HTML or plain-text error bodies.
 */
export async function readJsonResponse<T = Record<string, unknown>>(
  res: Response,
  fallbackError = 'Request failed',
): Promise<T> {
  const raw = await res.text();
  let parsed: unknown = null;

  if (raw) {
    try {
      parsed = JSON.parse(raw);
    } catch {
      const compact = raw
        .replace(/<[^>]*>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 160);
      const statusLabel = res.status
        ? `HTTP ${res.status}${res.statusText ? ` ${res.statusText}` : ''}`
        : 'HTTP error';
      throw new Error(compact ? `${statusLabel}: ${compact}` : `${statusLabel}: ${fallbackError}`);
    }
  }

  const obj =
    parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;

  if (!res.ok) {
    const serverError =
      obj && typeof obj.error === 'string' && obj.error.trim() ? obj.error : null;
    if (serverError) throw new Error(serverError);
    const statusLabel = res.status
      ? `HTTP ${res.status}${res.statusText ? ` ${res.statusText}` : ''}`
      : 'HTTP error';
    throw new Error(`${statusLabel}: ${fallbackError}`);
  }

  return (parsed ?? {}) as T;
}
