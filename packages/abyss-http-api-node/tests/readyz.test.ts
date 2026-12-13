import { H3, serve } from "nitro/h3";
import { expect, test } from "vitest";
import {
  healthResponse,
  notReadyResponse,
  readyResponse,
} from "../server/health/contract";
import type { HealthRepository } from "../server/health/repository";
import { createLogger, requestLogging } from "../server/logging";
import health from "../server/routes/api/node/health.get";
import { readinessRoute } from "../server/routes/api/node/readyz.get";

class StubHealthRepository implements HealthRepository {
  constructor(private readonly available: boolean) {}

  async check(): Promise<void> {
    if (!this.available) throw new Error("internal dependency failure");
  }
}

async function requestJson(
  repository: HealthRepository,
  path: string,
  method = "GET",
) {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const logger = createLogger(
    { write: (line) => stdout.push(line) },
    { write: (line) => stderr.push(line) },
  );
  const app = new H3(requestLogging(logger))
    .get("/api/node/health", health)
    .get("/api/node/readyz", readinessRoute(repository));
  const server = serve(app, { hostname: "127.0.0.1", port: 0, silent: true });
  try {
    await server.ready();
    const response = await fetch(new URL(path, server.url), {
      method,
      body: method === "GET" ? undefined : "private-body",
      headers: {
        authorization: "Bearer private-auth",
        cookie: "session=private-cookie",
        "x-vercel-trusted-oidc-idp-token": "private-token",
      },
      signal: AbortSignal.timeout(3000),
    });
    expect(response.headers.get("content-type")).toMatch(
      /^application\/json\b/,
    );
    return {
      result: { status: response.status, body: await response.json() },
      stdout,
      stderr,
    };
  } finally {
    await server.close();
  }
}

test("ready when dependencies are available", async () => {
  const { result } = await requestJson(
    new StubHealthRepository(true),
    "/api/node/readyz",
  );
  expect(readyResponse.parse(result.body)).toEqual(result.body);
  expect(result).toEqual({
    status: 200,
    body: { service: "node", status: "ready" },
  });
});

test("unavailable without exposing repository errors", async () => {
  const { result } = await requestJson(
    new StubHealthRepository(false),
    "/api/node/readyz",
  );
  expect(notReadyResponse.parse(result.body)).toEqual(result.body);
  expect(result).toEqual({
    status: 503,
    body: { service: "node", status: "not_ready" },
  });
});

test("health is independent of readiness", async () => {
  const { result } = await requestJson(
    new StubHealthRepository(false),
    "/api/node/health",
  );
  expect(healthResponse.parse(result.body)).toEqual(result.body);
  expect(result).toEqual({
    status: 200,
    body: { service: "node", status: "ok" },
  });
});

test.each([
  ["GET", "/api/node/health", 200, "INFO"],
  ["GET", "/api/node/readyz", 503, "ERROR"],
  ["GET", "/api/node/private-path", 404, "WARN"],
  ["PROPFIND", "/api/node/private-path", 404, "WARN"],
] as const)(
  "logs %s %s without request or dependency secrets",
  async (method, path, status, level) => {
    const { result, stdout, stderr } = await requestJson(
      new StubHealthRepository(false),
      `${path}?key=private-query`,
      method,
    );
    expect(result.status).toBe(status);
    const [output, other] =
      status === 503 ? [stderr, stdout] : [stdout, stderr];
    expect(other).toHaveLength(0);
    expect(output).toHaveLength(1);
    expect(output[0]).toMatch(/^[^\n]+\n$/);
    expect(output[0]).not.toMatch(/private-|internal dependency failure/);
    const log = JSON.parse(output[0]);
    expect(log).toEqual({
      timestamp: expect.stringMatching(/Z$/),
      level,
      "service.name": "abyss-http-api-node",
      message: "Request completed",
      "http.request.method": method === "PROPFIND" ? "_OTHER" : method,
      "http.response.status_code": status,
      ...(status === 404 ? {} : { "http.route": path }),
      duration_ms: expect.any(Number),
    });
    expect(log.duration_ms).toBeGreaterThanOrEqual(0);
  },
);
