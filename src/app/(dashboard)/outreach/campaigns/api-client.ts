/** Tiny fetch wrapper for the campaign screens: returns the data or a readable list of problems. */
export type ApiResult<T> = { ok: true; data: T } | { ok: false; problems: string[] };

export async function callApi<T = unknown>(url: string, method: "GET" | "POST" | "PATCH", body?: unknown): Promise<ApiResult<T>> {
  try {
    const res = await fetch(url, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = await res.json().catch(() => null);
    if (res.ok) return { ok: true, data: json as T };
    const problems: string[] = Array.isArray(json?.problems) && json.problems.length ? json.problems : [json?.error ?? `Request failed (${res.status}).`];
    return { ok: false, problems };
  } catch {
    return { ok: false, problems: ["Couldn't reach the server. Check your connection and try again."] };
  }
}
