export async function kitchenFetch(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  options: { accessToken: string },
) {
  const headers = new Headers(init?.headers ?? undefined);
  headers.set("Authorization", "Bearer " + options.accessToken);

  return fetch(input, {
    ...init,
    headers,
  });
}
