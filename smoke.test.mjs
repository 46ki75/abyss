import assert from "node:assert/strict";
import test from "node:test";

const origin = "http://127.0.0.1:3000";

test("the home page contains both API links before hydration", async () => {
  const response = await fetch(origin, { headers: { accept: "text/html" } });
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.ok(html.includes('href="/api/node/health"'));
  assert.ok(html.includes('href="/api/rust/health"'));
});

test("the Rust bookmark route allows reads without querying Notion during smoke tests", async () => {
  const response = await fetch(`${origin}/api/rust/bookmark`, {
    method: "OPTIONS",
  });
  assert.equal(response.status, 405);
  assert.deepEqual(response.headers.get("allow")?.split(/,\s*/).sort(), [
    "GET",
    "HEAD",
  ]);
});

for (const service of ["node", "rust"]) {
  test(`${service} is ready to accept traffic`, async () => {
    const response = await fetch(`${origin}/api/${service}/readyz`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { service, status: "ready" });
  });

  test(`${service} handles its own health and missing routes`, async () => {
    const api = `${origin}/api/${service}`;
    const response = await fetch(`${api}/health`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { service, status: "ok" });
    assert.equal((await fetch(`${api}/missing`)).status, 404);
  });
}
