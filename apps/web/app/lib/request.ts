import { apiBaseUrl } from "../../lib/config";

export async function request<T>(
    path: string,
    method = "GET",
    body?: unknown,
    signal?: AbortSignal,
): Promise<T> {
    const timeout = AbortSignal.timeout(15000);
    const r = await fetch(new URL(path, apiBaseUrl), {
        method,
        credentials: "include",
        cache: "no-store",
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
    });
    if (!r.ok) throw new Error(`Request failed (${r.status})`);
    return r.json();
}
