import { expect, test } from "vitest";
import { mergeOpenApi } from "../scripts/openapi";

function service(name: string) {
  return {
    openapi: "3.1.0",
    info: { title: name, version: "0.1.0" },
    paths: {
      [`/api/${name}/health`]: {
        get: {
          operationId: `health_${name}`,
          responses: {
            200: {
              description: "Healthy",
              content: {
                "application/json": {
                  schema: { $ref: `#/components/schemas/${name}` },
                },
              },
            },
          },
        },
      },
    },
    components: { schemas: { [name]: { type: "object" } } },
  };
}

test("merges both services without changing paths, schemas or references", async () => {
  const node = service("node");
  const rust = service("rust");
  const document = await mergeOpenApi(node, rust);
  expect(document.openapi).toBe("3.1.0");
  expect(document.info.title).toBe("Abyss API");
  expect(document.servers).toEqual([{ url: "/" }]);
  expect(document.paths).toEqual({ ...node.paths, ...rust.paths });
  expect(document.components?.schemas).toEqual({
    ...node.components.schemas,
    ...rust.components.schemas,
  });
});

test("rejects duplicate routes, component names and operation IDs", async () => {
  const node = service("node");
  const rust = service("rust");
  await expect(
    mergeOpenApi(node, {
      ...rust,
      paths: { "/api/node/health": rust.paths["/api/rust/health"] },
    }),
  ).rejects.toThrow("/api/node/health");
  await expect(
    mergeOpenApi(node, {
      ...rust,
      components: { schemas: { ...rust.components.schemas, node: false } },
    }),
  ).rejects.toThrow("node");
  rust.paths["/api/rust/health"].get.operationId = "health_node";
  await expect(mergeOpenApi(node, rust)).rejects.toThrow("health_node");
});

test("rejects service-wide servers and security rather than applying them to the other API", async () => {
  const node = service("node");
  const rust = service("rust");
  await expect(
    mergeOpenApi({ ...node, servers: [{ url: "https://example.com" }] }, rust),
  ).rejects.toThrow("servers");
  await expect(mergeOpenApi(node, { ...rust, security: [{}] })).rejects.toThrow(
    "security",
  );
});

test("a reference must resolve within its own service", async () => {
  const node = service("node");
  node.paths["/api/node/health"].get.responses[200].content[
    "application/json"
  ].schema.$ref = "#/components/schemas/rust";
  await expect(mergeOpenApi(node, service("rust"))).rejects.toThrow("rust");
});
