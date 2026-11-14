import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { enhance } from "./enhance";

/**
 * A tiny "enhance" API: POST /enhance with {"text": "..."} returns
 * {"rewrite": "..."}. In a real project this is your backend, and the tests
 * would point at its URL instead of starting this server.
 */
export function startServer(): Promise<{ server: Server; url: string }> {
  const server = createServer((request, response) => {
    if (request.method !== "POST" || request.url !== "/enhance") {
      response.writeHead(404).end();
      return;
    }
    let body = "";
    request.setEncoding("utf8");
    request.on("data", (chunk: string) => {
      body += chunk;
    });
    request.on("end", () => {
      let text: unknown;
      try {
        ({ text } = JSON.parse(body) as { text?: unknown });
      } catch {
        // fall through to the 400 below
      }
      if (typeof text !== "string") {
        response.writeHead(400).end();
        return;
      }
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ rewrite: enhance(text) }));
    });
  });

  return new Promise((resolve) => {
    // Port 0 lets the OS pick a free port, so tests never collide.
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as AddressInfo;
      resolve({ server, url: `http://127.0.0.1:${port}` });
    });
  });
}
