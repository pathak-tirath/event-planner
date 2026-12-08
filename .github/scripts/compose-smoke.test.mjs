import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";

const origin = `http://127.0.0.1:${process.env.GATHER_PORT ?? 3000}`;

test("an administrator can sign in and save a space", { timeout: 30_000 }, async () => {
  const signIn = await fetch(`${origin}/api/auth`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email: "admin@gather.local",
      password: process.env.GATHER_ADMIN_PASSWORD,
    }),
  });
  assert.equal(signIn.status, 200, "admin sign-in");
  assert.equal((await signIn.json()).user.role, "admin");
  const session = signIn.headers.get("set-cookie");
  assert.ok(session, "sign-in sets a session cookie");
  const cookie = session.split(";")[0];

  const name = `CI smoke test ${randomUUID()}`;
  const created = await fetch(`${origin}/api/spaces`, {
    method: "POST",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({ name }),
  });
  assert.equal(created.status, 201, "create space");
  const { id } = await created.json();

  const listed = await fetch(`${origin}/api/spaces`, { headers: { cookie } });
  assert.equal(listed.status, 200, "list spaces");
  const spaces = await listed.json();
  assert.ok(spaces.some((space) => space.id === id && space.name === name), "saved space is listed");
});
