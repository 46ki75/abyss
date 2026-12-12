import { H3, serve } from "nitro/h3";
import { expect, test } from "vitest";
import type { HealthRepository } from "../server/health/repository";
import health from "../server/routes/api/node/health.get";
import { readinessRoute } from "../server/routes/api/node/readyz.get";

class StubHealthRepository implements HealthRepository {
  constructor(private readonly available: boolean) {}

  async check(): Promise<void> {
    if (!this.available) throw new Error("internal dependency failure");
  }
}

async function getJson(repository: HealthRepository, path: string) {
  const app = new H3()
    .get("/api/node/health", health)
    .get("/api/node/readyz", readinessRoute(repository));
  const server = serve(app, { hostname: "127.0.0.1", port: 0, silent: true });
  try {
    await server.ready();
    const response = await fetch(new URL(path, server.url), {
      signal: AbortSignal.timeout(3000),
    });
    expect(response.headers.get("content-type")).toMatch(
      /^application\/json\b/,
    );
    return { status: response.status, body: await response.json() };
  } finally {
    await server.close();
  }
}

test("ready when dependencies are available", async () => {
  const result = await getJson(
    new StubHealthRepository(true),
    "/api/node/readyz",
  );
  expect(result).toEqual({
    status: 200,
    body: { service: "node", status: "ready" },
  });
});

test("unavailable without exposing repository errors", async () => {
  const result = await getJson(
    new StubHealthRepository(false),
    "/api/node/readyz",
  );
  expect(result).toEqual({
    status: 503,
    body: { service: "node", status: "not_ready" },
  });
});

test("health is independent of readiness", async () => {
  const result = await getJson(
    new StubHealthRepository(false),
    "/api/node/health",
  );
  expect(result).toEqual({
    status: 200,
    body: { service: "node", status: "ok" },
  });
});
