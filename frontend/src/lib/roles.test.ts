import assert from "node:assert/strict";
import test from "node:test";

import { resolveRole } from "./roles.ts";

test("users without an app role default to owner", () => {
  assert.equal(resolveRole(undefined), "owner");
  assert.equal(resolveRole({}), "owner");
});

test("only trusted app metadata selects supported roles", () => {
  assert.equal(resolveRole({ user_role: "mechanic" }), "mechanic");
  assert.equal(resolveRole({ user_role: "owner" }), "owner");
  assert.equal(resolveRole({ user_role: "admin" }), "admin");
  assert.equal(resolveRole({ user_role: "unsupported" }), null);
});
