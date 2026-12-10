import { createServer } from "node:http";
import { config } from "./config.js";
import { healthResponse } from "./http/routes/health.js";
import { logger } from "./observability/logger.js";

export function createHttpServer() {
  return createServer((request, response) => {
    if (request.method === "GET" && request.url === "/healthz") {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify(healthResponse()));
      return;
    }
    response.writeHead(404, { "content-type": "application/json" });
    response.end(JSON.stringify({ error: "not_found" }));
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const server = createHttpServer();
  server.listen(config.port, config.host, () =>
    logger.info("server listening", { host: config.host, port: config.port }),
  );
}
