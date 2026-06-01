// Small helper: parses the response as JSON but survives empty bodies and
// HTML error pages (Vercel sometimes returns those on function crashes or
// platform errors). Returns either the parsed JSON or throws an Error whose
// message includes the HTTP status.

export async function fetchJsonOrThrow<T = unknown>(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<{ ok: true; data: T } | { ok: false; status: number; message: string }> {
  const res = await fetch(input, init);
  const text = await res.text();

  if (!res.ok) {
    let message = `Request failed (${res.status} ${res.statusText || ""}).`.trim();
    if (text) {
      try {
        const parsed = JSON.parse(text) as { error?: string };
        if (parsed?.error) message = parsed.error;
      } catch {
        // Not JSON — include a trimmed snippet so the user can see what came back.
        const snippet = text.replace(/\s+/g, " ").trim().slice(0, 200);
        if (snippet) message = `${message} ${snippet}`;
      }
    }
    return { ok: false, status: res.status, message };
  }

  if (!text) {
    return { ok: true, data: {} as T };
  }
  try {
    return { ok: true, data: JSON.parse(text) as T };
  } catch {
    return {
      ok: false,
      status: res.status,
      message: `Response was not JSON: ${text.slice(0, 200)}`,
    };
  }
}
