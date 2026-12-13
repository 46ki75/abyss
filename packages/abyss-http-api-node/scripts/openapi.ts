import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createNitro } from "nitro/builder";
import type { ZodType } from "zod";
import { createDocument } from "zod-openapi";
import pkg from "../package.json" with { type: "json" };
import {
  healthResponse,
  notReadyResponse,
  readyResponse,
} from "../server/health/contract.ts";

function jsonResponse(description: string, schema: ZodType) {
  return { description, content: { "application/json": { schema } } };
}

export async function generateOpenApi() {
  const document = createDocument({
    openapi: "3.1.0",
    info: {
      title: "Abyss Node.js API",
      version: pkg.version,
      license: { name: pkg.license, identifier: pkg.license },
    },
    paths: {
      "/api/node/health": {
        get: {
          operationId: "get_node_health",
          tags: ["health"],
          summary:
            "Check that the service is running without checking dependencies.",
          responses: {
            200: jsonResponse("Service is running", healthResponse),
          },
        },
      },
      "/api/node/readyz": {
        get: {
          operationId: "get_node_readiness",
          tags: ["health"],
          summary: "Check whether the service can accept traffic.",
          responses: {
            200: jsonResponse("Ready", readyResponse),
            503: jsonResponse("Not ready", notReadyResponse),
          },
        },
      },
    },
  });

  // Nitro registers routes from filenames, independently of the OpenAPI document.
  const nitro = await createNitro(
    { rootDir: resolve(import.meta.dirname, "..") },
    { dotenv: false },
  );
  try {
    const routes = nitro.scannedHandlers
      .filter((handler) => !handler.middleware)
      .map(({ method, route }) => `${method} ${route}`);
    const documented = Object.entries(document.paths ?? {}).flatMap(
      ([path, item]) => Object.keys(item).map((method) => `${method} ${path}`),
    );
    assert.deepEqual(documented.sort(), routes.sort());
  } finally {
    await nitro.close();
  }
  return document;
}

if (import.meta.main) {
  const document = await generateOpenApi();
  await writeFile(
    new URL("../openapi.json", import.meta.url),
    JSON.stringify(document, null, 2) + "\n",
  );
}
