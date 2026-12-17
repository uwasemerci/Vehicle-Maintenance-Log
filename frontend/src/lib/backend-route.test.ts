import assert from "node:assert/strict";
import test from "node:test";

import { GET, POST } from "../app/api/backend/[...path]/route.ts";

test("forwards slashless Next.js API paths to slash-terminated Django routes", async () => {
  const originalFetch = globalThis.fetch;
  const originalApiUrl = process.env.DJANGO_API_URL;
  let forwardedUrl = "";

  process.env.DJANGO_API_URL = "https://api.example.test/api";
  globalThis.fetch = async (input, init) => {
    forwardedUrl = String(input);
    assert.equal(init?.method, "POST");
    assert.equal(
      init?.body,
      JSON.stringify({ plate: "TEST-301", model: "Test vehicle" }),
    );
    return Response.json({ id: 1 }, { status: 201 });
  };

  try {
    const request = new Request(
      "https://app.example.test/api/backend/vehicles",
      {
        method: "POST",
        headers: {
          Authorization: "Bearer test-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ plate: "TEST-301", model: "Test vehicle" }),
      },
    );
    const response = await POST(request, {
      params: Promise.resolve({ path: ["vehicles"] }),
    });

    assert.equal(forwardedUrl, "https://api.example.test/api/vehicles/");
    assert.equal(response.status, 201);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalApiUrl === undefined) {
      delete process.env.DJANGO_API_URL;
    } else {
      process.env.DJANGO_API_URL = originalApiUrl;
    }
  }
});

test("rejects HTTP Django API URLs in production", async () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalApiUrl = process.env.DJANGO_API_URL;
  Reflect.set(process.env, "NODE_ENV", "production");
  process.env.DJANGO_API_URL = "http://api.example.test/api";

  try {
    const request = new Request(
      "https://app.example.test/api/backend/vehicles",
      {
        method: "GET",
        headers: { Authorization: "Bearer test-token" },
      },
    );
    const response = await GET(request, {
      params: Promise.resolve({ path: ["vehicles"] }),
    });

    assert.equal(response.status, 500);
    assert.deepEqual(await response.json(), {
      detail: "The Django API URL must use HTTPS in production.",
    });
  } finally {
    if (originalNodeEnv === undefined) {
      Reflect.deleteProperty(process.env, "NODE_ENV");
    } else {
      Reflect.set(process.env, "NODE_ENV", originalNodeEnv);
    }
    if (originalApiUrl === undefined) {
      delete process.env.DJANGO_API_URL;
    } else {
      process.env.DJANGO_API_URL = originalApiUrl;
    }
  }
});
