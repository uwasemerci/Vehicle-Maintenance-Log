type RouteContext = {
  params: Promise<{ path: string[] }>;
};

async function forward(request: Request, context: RouteContext) {
  const authorization = request.headers.get("authorization");
  if (!authorization?.startsWith("Bearer ")) {
    return Response.json({ detail: "Authentication is required." }, { status: 401 });
  }

  const { path } = await context.params;
  if (
    path.length === 0 ||
    path.some((segment) => segment === ".." || segment.includes("/") || segment.includes("\\"))
  ) {
    return Response.json({ detail: "Invalid API path." }, { status: 400 });
  }

  let backendBase: URL;
  try {
    backendBase = new URL(
      process.env.DJANGO_API_URL ?? "http://127.0.0.1:8000/api",
    );
  } catch {
    return Response.json(
      { detail: "The Django API URL is not configured correctly." },
      { status: 500 },
    );
  }
  if (
    !["http:", "https:"].includes(backendBase.protocol) ||
    backendBase.username ||
    backendBase.password ||
    (process.env.NODE_ENV === "production" && backendBase.protocol !== "https:")
  ) {
    return Response.json(
      {
        detail:
          process.env.NODE_ENV === "production"
            ? "The Django API URL must use HTTPS in production."
            : "The Django API URL is not configured correctly.",
      },
      { status: 500 },
    );
  }

  backendBase.pathname = `${backendBase.pathname.replace(/\/+$/, "")}/`;
  backendBase.search = "";
  const requestUrl = new URL(request.url);
  const target = new URL(
    `${path.map(encodeURIComponent).join("/")}/${requestUrl.search}`,
    backendBase,
  );
  const headers = new Headers({
    Accept: "application/json",
    Authorization: authorization,
  });
  const contentType = request.headers.get("content-type");
  if (contentType) {
    headers.set("Content-Type", contentType);
  }

  try {
    const backendResponse = await fetch(target, {
      method: request.method,
      headers,
      body:
        request.method === "GET" || request.method === "DELETE"
          ? undefined
          : await request.text(),
      cache: "no-store",
      redirect: "manual",
    });
    const responseHeaders = new Headers({
      "Cache-Control": "no-store",
    });
    const backendContentType = backendResponse.headers.get("content-type");
    if (backendContentType) {
      responseHeaders.set("Content-Type", backendContentType);
    }
    return new Response(await backendResponse.text(), {
      status: backendResponse.status,
      headers: responseHeaders,
    });
  } catch {
    return Response.json(
      { detail: "The Django API is unavailable. Check that the backend is running." },
      { status: 502 },
    );
  }
}

export const GET = forward;
export const POST = forward;
export const PATCH = forward;
export const DELETE = forward;
