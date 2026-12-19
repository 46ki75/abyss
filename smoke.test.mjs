import assert from "node:assert/strict";
import test from "node:test";

const origin = "http://127.0.0.1:3000";

test("the static home page has a bookmark placeholder and links to both APIs and their reference", async () => {
  const response = await fetch(origin, { headers: { accept: "text/html" } });
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.ok(html.includes("Loading bookmarks"));
  assert.ok(!html.includes('title="Edit in Notion"'));
  assert.ok(html.includes('href="/english-phrase/"'));
  assert.ok(html.includes('href="/anki/"'));
  assert.ok(html.includes('href="/api/node/health"'));
  assert.ok(html.includes('href="/api/rust/health"'));
  assert.ok(html.includes('href="/docs/"'));
  assert.ok(html.includes('href="/openapi.json"'));
});

test("English practice prerenders a placeholder without private records", async () => {
  const response = await fetch(`${origin}/english-phrase/`, {
    headers: { accept: "text/html" },
  });
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /<title\b[^>]*>English phrases \| Abyss<\/title>/);
  assert.ok(html.includes("Loading English phrases"));
  assert.ok(!html.includes("Loading bookmarks"));
  assert.ok(!html.includes('aria-label="Reference text"'));
});

test("Anki prerenders only a loading placeholder without cards or review controls", async () => {
  const response = await fetch(`${origin}/anki/`, {
    headers: { accept: "text/html" },
    redirect: "error",
  });
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.ok(/<title\b[^>]*>Anki \| Abyss<\/title>/.test(html));
  assert.ok(
    /<meta\b(?=[^>]*\bname="referrer")(?=[^>]*\bcontent="no-referrer")[^>]*>/.test(
      html,
    ),
  );
  assert.ok(!html.includes("next_review_at"));
  const main = html.match(/<main\b[^>]*>(.*?)<\/main>/s)?.[1];
  assert.ok(main);
  const navigation = main.match(
    /^\s*<nav\b[^>]*aria-label="Main"[^>]*>.*?<\/nav>/s,
  );
  assert.ok(navigation);
  // Accept Solid's hydration markers, not arbitrary comments containing data.
  const content = main.slice(navigation[0].length).trim();
  assert.ok(
    /^<!--\$-->\s*<p\b[^>]*>Loading Anki(?:…|&#8230;)<\/p>\s*<!--\/-->$/.test(
      content,
    ),
  );
});

test("the API reference serves one same-origin contract for both services", async () => {
  const page = await fetch(`${origin}/docs`, {
    headers: { accept: "text/html" },
  });
  assert.equal(page.status, 200);
  assert.match(await page.text(), /<title\b[^>]*>Abyss API<\/title>/);
  const response = await fetch(`${origin}/openapi.json`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /^application\/json\b/);
  const document = await response.json();
  assert.equal(document.openapi, "3.1.0");
  assert.deepEqual(document.servers, [{ url: "/" }]);
  for (const path of [
    "node/health",
    "node/readyz",
    "rust/health",
    "rust/readyz",
    "rust/bookmark",
    "rust/english-phrase",
    "rust/anki",
    "rust/anki/{page_id}",
    "rust/anki/{page_id}/blocks",
  ]) {
    assert.ok(document.paths[`/api/${path}`]?.get, `Missing GET /api/${path}`);
  }
});

test("Anki routes expose the expected methods without accessing Notion", async () => {
  const card = "/00000000-0000-0000-0000-000000000001";
  for (const [suffix, methods] of [
    ["", ["GET", "HEAD", "POST"]],
    [card, ["GET", "HEAD", "PATCH"]],
    [`${card}/blocks`, ["GET", "HEAD"]],
    [`${card}/reviews`, ["POST"]],
  ]) {
    const response = await fetch(`${origin}/api/rust/anki${suffix}`, {
      method: "OPTIONS",
    });
    assert.equal(response.status, 405);
    assert.deepEqual(
      response.headers.get("allow")?.split(/,\s*/).sort(),
      methods,
    );
  }
});

for (const collection of ["bookmark", "english-phrase"]) {
  test(`the Rust ${collection} route allows reads without querying Notion during smoke tests`, async () => {
    const response = await fetch(`${origin}/api/rust/${collection}`, {
      method: "OPTIONS",
    });
    assert.equal(response.status, 405);
    assert.deepEqual(response.headers.get("allow")?.split(/,\s*/).sort(), [
      "GET",
      "HEAD",
    ]);
  });
}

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
