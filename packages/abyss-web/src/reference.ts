import { createApiReference } from "@scalar/api-reference";
import "@scalar/api-reference/style.css";

export function mount(element: HTMLElement) {
  return createApiReference(element, {
    url: "/openapi.json",
    documentDownloadType: "direct",
    operationTitleSource: "path",
    defaultOpenAllTags: true,
    showDeveloperTools: "never",
    hideClientButton: true,
    agent: { disabled: true },
    telemetry: false,
  });
}
