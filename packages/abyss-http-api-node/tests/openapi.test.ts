import { expect, test } from "vitest";
import { generateOpenApi } from "../scripts/openapi";
import { license, version } from "../package.json";

test("the OpenAPI contract matches Nitro's routes and status-specific responses", async () => {
  const document = await generateOpenApi();
  expect(document.openapi).toBe("3.1.0");
  expect(document.info).toMatchObject({
    title: "Abyss Node.js API",
    version,
    license: { identifier: license },
  });

  for (const [path, operationId, status, schema, value] of [
    ["/api/node/health", "get_node_health", 200, "NodeHealthResponse", "ok"],
    [
      "/api/node/readyz",
      "get_node_readiness",
      200,
      "NodeReadyResponse",
      "ready",
    ],
    [
      "/api/node/readyz",
      "get_node_readiness",
      503,
      "NodeNotReadyResponse",
      "not_ready",
    ],
  ] as const) {
    expect(document.paths?.[path]?.get).toMatchObject({
      operationId,
      responses: {
        [status]: {
          content: {
            "application/json": {
              schema: { $ref: `#/components/schemas/${schema}` },
            },
          },
        },
      },
    });
    expect(document.components?.schemas?.[schema]).toMatchObject({
      type: "object",
      required: expect.arrayContaining(["service", "status"]),
      properties: { service: { const: "node" }, status: { const: value } },
      additionalProperties: false,
    });
  }
});
