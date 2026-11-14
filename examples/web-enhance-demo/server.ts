import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { enhance } from "./enhance.ts";

// A tiny server: the page at /, and POST /api/enhance {text} -> {rewrite}.
// In a real project this is your app and your backend.

const page = readFileSync(join(import.meta.dirname, "public", "index.html"));
const port = Number(process.env.PORT ?? 4173);

createServer((request, response) => {
  if (request.method === "GET" && request.url === "/") {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(page);
    return;
  }
  if (request.method === "POST" && request.url === "/api/enhance") {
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
        // falls through to the 400 below
      }
      if (typeof text !== "string" || text.trim() === "") {
        response.writeHead(400).end();
        return;
      }
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ rewrite: enhance(text) }));
    });
    return;
  }
  response.writeHead(404).end();
}).listen(port, "127.0.0.1", () => {
  console.log(`Enhance demo on http://127.0.0.1:${port}`);
});
