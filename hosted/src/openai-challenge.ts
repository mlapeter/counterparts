/**
 * OPENAI'S DOMAIN CHECK (2026-12-22). To list an app in ChatGPT's directory, OpenAI reads a token at
 * `/.well-known/openai-apps-challenge` on the app's own domain. The body is the token and nothing else, no newline
 * after it. The token comes from `HOSTED_OPENAI_APPS_CHALLENGE` (`main.ts#opsEnv`); without one this route answers
 * nothing, so the path is the same 404 as any unknown one. Never cached: a changed token is read at once.
 */
import type { IncomingMessage, ServerResponse } from "node:http";

import type { Route } from "./server.js";

export const OPENAI_CHALLENGE_PATH = "/.well-known/openai-apps-challenge";

export function openaiChallengeRoute(token: string | undefined): Route {
  const body = (token ?? "").trim();
  return (req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> => {
    if (body === "" || url.pathname !== OPENAI_CHALLENGE_PATH) return Promise.resolve(false);
    req.resume();
    const headers = { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" };
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { ...headers, Allow: "GET, HEAD" });
      res.end("method not allowed\n");
      return Promise.resolve(true);
    }
    res.writeHead(200, { ...headers, "Content-Length": String(Buffer.byteLength(body)) });
    res.end(req.method === "HEAD" ? undefined : body);
    return Promise.resolve(true);
  };
}
