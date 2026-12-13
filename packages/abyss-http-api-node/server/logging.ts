import { createConsola, LogLevels, type ConsolaReporter } from "consola";
import { getEventContext, type H3EventContext, type HTTPEvent } from "nitro/h3";

interface LogStream {
  isTTY?: boolean;
  write(line: string): void;
}

export function createLogger(
  stdout: LogStream = process.stdout,
  stderr: LogStream = process.stderr,
) {
  const json: ConsolaReporter = {
    log({ date, type, args: [message, fields] }) {
      const stream = type === "error" || type === "fatal" ? stderr : stdout;
      const record = {
        ...fields,
        timestamp: date,
        level: type.toUpperCase(),
        message,
      };
      stream.write(JSON.stringify(record) + "\n");
    },
  };
  return createConsola({
    level: LogLevels.info,
    throttle: 0,
    ...(stdout.isTTY ? { fancy: true } : { reporters: [json] }),
  });
}

const methods = new Set([
  "GET",
  "HEAD",
  "POST",
  "PUT",
  "DELETE",
  "CONNECT",
  "OPTIONS",
  "TRACE",
  "PATCH",
]);
const started = Symbol("requestStart");
interface RequestContext extends H3EventContext {
  [started]?: number;
}

export function requestLogging(logger = createLogger()) {
  return {
    onRequest(event: HTTPEvent) {
      getEventContext<RequestContext>(event)[started] = performance.now();
    },
    onResponse(response: Response, event: HTTPEvent) {
      const { method } = event.req;
      const { status } = response;
      const { matchedRoute, [started]: start } =
        getEventContext<RequestContext>(event);
      const level = status >= 500 ? "error" : status >= 400 ? "warn" : "info";
      logger[level]("Request completed", {
        "service.name": "abyss-http-api-node",
        "http.request.method": methods.has(method) ? method : "_OTHER",
        "http.route": matchedRoute?.route,
        "http.response.status_code": status,
        duration_ms:
          start === undefined
            ? undefined
            : Number((performance.now() - start).toFixed(3)),
      });
    },
  };
}
