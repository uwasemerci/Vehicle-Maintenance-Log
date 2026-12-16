export type ApiRequestOptions = {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  body?: unknown;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function errorMessage(payload: unknown): string | undefined {
  if (typeof payload === "string") {
    return payload;
  }
  if (!isRecord(payload)) {
    return undefined;
  }
  if (typeof payload.detail === "string") {
    return payload.detail;
  }

  const messages = Object.values(payload).flatMap((value) => {
    if (typeof value === "string") {
      return [value];
    }
    if (Array.isArray(value)) {
      return value.filter((item): item is string => typeof item === "string");
    }
    return [];
  });
  return messages.length > 0 ? messages.join(" ") : undefined;
}

export async function backendFetch<T>(
  path: string,
  accessToken: string,
  options: ApiRequestOptions = {},
): Promise<T> {
  const method = options.method ?? "GET";
  const headers = new Headers({
    Accept: "application/json",
    Authorization: `Bearer ${accessToken}`,
  });
  let body: string | undefined;
  if (options.body !== undefined) {
    headers.set("Content-Type", "application/json");
    body = JSON.stringify(options.body);
  }

  const response = await fetch(`/api/backend/${path}`, {
    method,
    headers,
    body,
    cache: "no-store",
  });
  const responseText = await response.text();
  let payload: unknown = null;
  if (responseText) {
    try {
      payload = JSON.parse(responseText);
    } catch {
      throw new Error("The backend returned an invalid response.");
    }
  }

  if (!response.ok) {
    throw new Error(
      errorMessage(payload) ?? `Request failed with status ${response.status}.`,
    );
  }
  return payload as T;
}
