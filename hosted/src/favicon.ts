/**
 * THE FOX ICON (board card 221). claude.ai's connector list asks the server for `/favicon.ico`; a 404 left a blank
 * icon. Three static files, our own site's idle fox (counterparts.ai/fox/m/idle.png, trimmed square and scaled
 * with nearest-neighbour so the pixels stay crisp): `/favicon.ico` (16, 32, 48), `/apple-touch-icon.png` (180),
 * `/icon-512.png`. No sign-in, a day's cache. `icons/fox-idle.png` is the source.
 */
import { readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";

import type { Route } from "./server.js";

const ICONS: Record<string, { file: string; type: string }> = {
  "/favicon.ico": { file: "favicon.ico", type: "image/x-icon" },
  "/apple-touch-icon.png": { file: "apple-touch-icon.png", type: "image/png" },
  "/icon-512.png": { file: "icon-512.png", type: "image/png" },
};

/** The `<head>` links for pages that have one. */
export const ICON_LINKS = `<link rel="icon" href="/favicon.ico" sizes="any">\n<link rel="icon" type="image/png" sizes="512x512" href="/icon-512.png">\n<link rel="apple-touch-icon" href="/apple-touch-icon.png">`;

export function faviconRoute(): Route {
  const bodies = new Map<string, Buffer>();
  return (req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> => {
    const icon = ICONS[url.pathname];
    if (icon === undefined) return Promise.resolve(false);
    req.resume();
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { Allow: "GET, HEAD", "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
      res.end("method not allowed\n");
      return Promise.resolve(true);
    }
    let body = bodies.get(url.pathname);
    if (body === undefined) {
      body = readFileSync(new URL(`./icons/${icon.file}`, import.meta.url));
      bodies.set(url.pathname, body);
    }
    res.writeHead(200, {
      "Content-Type": icon.type,
      "Content-Length": String(body.length),
      "Cache-Control": "public, max-age=86400",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "same-origin",
      "X-Frame-Options": "DENY",
      "Content-Security-Policy": "default-src 'none'",
    });
    res.end(req.method === "HEAD" ? undefined : body);
    return Promise.resolve(true);
  };
}
