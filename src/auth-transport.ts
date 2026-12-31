// Preserve the SDK's true project URL, storage key and redirect semantics.
// Only Auth requests to that exact project are routed via the local backend.
export function localAuthFetch(projectUrl: string): typeof fetch {
  const origin = new URL(projectUrl).origin;
  return async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    if (url.origin !== origin || !url.pathname.startsWith("/auth/v1/")) {
      return fetch(request);
    }
    const local = new URL("/api/auth-relay/" + url.pathname.slice("/auth/v1/".length), location.origin);
    local.search = url.search;
    return fetch(local, {
      method: request.method,
      headers: request.headers,
      ...(request.method !== "GET" && request.method !== "HEAD" && request.body
        ? { body: await request.text() } : {}),
      signal: request.signal,
      cache: "no-store",
      credentials: "same-origin",
      redirect: "error",
    });
  };
}
