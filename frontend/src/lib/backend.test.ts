import assert from "node:assert/strict";
import test from "node:test";

import { backendFetch } from "./backend.ts";

test("avoids Vercel trailing-slash redirects for API paths and queries", async () => {
  const originalFetch = globalThis.fetch;
  const requestedUrls: string[] = [];
  const authorizationHeaders: string[] = [];

  globalThis.fetch = async (input, init) => {
    requestedUrls.push(String(input));
    authorizationHeaders.push(
      new Headers(init?.headers).get("authorization") ?? "",
    );
    return Response.json([]);
  };

  try {
    await backendFetch("vehicles/", "test-token");
    await backendFetch(
      "vehicles/7/maintenance-costs/?year=2026",
      "test-token",
    );

    assert.deepEqual(requestedUrls, [
      "/api/backend/vehicles",
      "/api/backend/vehicles/7/maintenance-costs?year=2026",
    ]);
    assert.deepEqual(authorizationHeaders, [
      "Bearer test-token",
      "Bearer test-token",
    ]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("reports status, content type, and a bounded non-JSON response body", async () => {
  const originalFetch = globalThis.fetch;
  let fetchCount = 0;
  globalThis.fetch = async () => {
    fetchCount += 1;
    return new Response("<html>backend unavailable</html>", {
      status: 503,
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });
  };

  try {
    await assert.rejects(
      backendFetch("vehicles/", "test-token"),
      /HTTP 503, text\/html; charset=utf-8\)\. Response body: backend unavailable/,
    );
    assert.equal(fetchCount, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("retries Render startup interstitials before completing vehicle registration", async () => {
  const originalFetch = globalThis.fetch;
  let fetchCount = 0;
  const forwardedBodies: (BodyInit | null | undefined)[] = [];

  globalThis.fetch = async (_input, init) => {
    fetchCount += 1;
    forwardedBodies.push(init?.body);
    if (fetchCount === 1) {
      return new Response(
        "<html><title>Application loading</title></html>",
        {
          status: 503,
          headers: { "Content-Type": "text/html; charset=utf-8" },
        },
      );
    }
    return Response.json(
      { id: 8, plate: "RETRY-301", model: "Retry test" },
      { status: 201 },
    );
  };

  try {
    const result = await backendFetch<{ id: number }>(
      "vehicles/",
      "test-token",
      {
        method: "POST",
        body: { plate: "RETRY-301", model: "Retry test" },
      },
    );

    assert.equal(result.id, 8);
    assert.equal(fetchCount, 2);
    assert.deepEqual(forwardedBodies, [
      JSON.stringify({ plate: "RETRY-301", model: "Retry test" }),
      JSON.stringify({ plate: "RETRY-301", model: "Retry test" }),
    ]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
