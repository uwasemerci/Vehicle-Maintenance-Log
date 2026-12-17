export type ApiRequestOptions = {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  body?: unknown;
};

const RENDER_STARTUP_RETRIES = 20;
const RENDER_STARTUP_RETRY_DELAY_MS = 3000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isRenderStartupResponse(
  status: number,
  contentType: string | null,
  responseText: string,
): boolean {
  return (
    status === 503 &&
    contentType?.toLowerCase().includes("text/html") === true &&
    responseText.toLowerCase().includes("application loading")
  );
}

function responsePreview(responseText: string): string {
  const marker = responseText.toLowerCase().indexOf("application loading");
  const preview =
    marker >= 0
      ? responseText.slice(Math.max(0, marker - 100), marker + 300)
      : responseText.slice(0, 400);
  return preview.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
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

  const apiPath = path.replace(/\/+(?=\?|$)/g, "");
  let response: Response;
  let responseText: string;
  let startupRetries = 0;
  while (true) {
    response = await fetch(`/api/backend/${apiPath}`, {
      method,
      headers,
      body,
      cache: "no-store",
    });
    responseText = await response.text();
    if (
      !isRenderStartupResponse(
        response.status,
        response.headers.get("content-type"),
        responseText,
      ) ||
      startupRetries >= RENDER_STARTUP_RETRIES
    ) {
      break;
    }

    startupRetries += 1;
    await new Promise((resolve) =>
      setTimeout(resolve, RENDER_STARTUP_RETRY_DELAY_MS),
    );
  }

  let payload: unknown = null;
  if (responseText) {
    try {
      payload = JSON.parse(responseText);
    } catch {
      const contentType = response.headers.get("content-type");
      const bodyPreview = responsePreview(responseText);
      throw new Error(
        [
          `The backend returned a non-JSON response (HTTP ${response.status}`,
          contentType ? `, ${contentType}` : "",
          ").",
          bodyPreview ? ` Response body: ${bodyPreview}` : "",
        ].join(""),
      );
    }
  }

  if (!response.ok) {
    throw new Error(
      errorMessage(payload) ?? `Request failed with status ${response.status}.`,
    );
  }
  return payload as T;
}
