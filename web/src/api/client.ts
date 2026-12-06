export class ApiError extends Error {
    retryAfter?: number;
    clarification?: { mode: 'jobs' | 'marketplace'; field?: string };
    status = 0;
    [key: string]: unknown;
}

let controller = new AbortController();
/** Cancels every in-flight request; used when the signed-in identity changes. */
export function resetRequests() { controller.abort(); controller = new AbortController(); }
export const requestSignal = () => controller.signal;

/** Same contract as the original api(): same-origin cookies, shared abort signal, JSON errors merged into the thrown error. */
export async function api<T = any>(path: string, options: RequestInit & { json?: unknown } = {}): Promise<T> {
    const { json, ...init } = options;
    const headers = new Headers(init.headers);
    if (json !== undefined) headers.set('Content-Type', 'application/json');
    const response = await fetch('/api/atlas' + path, { ...init, ...(json !== undefined ? { body: JSON.stringify(json) } : {}),
        signal: init.signal || controller.signal, headers, credentials: 'same-origin' });
    if (response.status === 204) return null as T;
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw Object.assign(new ApiError(data.error || 'Atlas could not complete the request.'), data, { status: response.status });
    return data as T;
}

export function explain(error: unknown): string {
    if (!(error instanceof Error) || error.name === 'AbortError') return '';
    const delay = (error as ApiError).retryAfter;
    return error.message + (delay ? ' Retry in about ' + Math.max(1, Math.ceil(delay / 60)) + ' minute(s).' : '');
}

/** Temporary chats are deleted even while the page unloads. */
export function discardTemporary(id: string) {
    fetch('/api/atlas/conversations/' + id, { method: 'DELETE', credentials: 'same-origin', keepalive: true }).catch(() => {});
}
