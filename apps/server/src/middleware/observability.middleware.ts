import { randomUUID } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import type { Logger } from "@repo/observability";

import { httpRequestDuration, httpRequests, logger } from "../observability";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      /** Correlates logs for one request; echoed as the `x-request-id` header. */
      id: string;
      log: Logger;
    }
  }
}

const UNTRACKED_PATHS = new Set(["/metrics", "/health"]);

/** Mount points of the API routers; requests rejected before a route matched are grouped under these. */
const KNOWN_PREFIXES = ["/api/auth", "/api/users", "/api/conversations", "/api/servers", "/api/channels"];

/**
 * The route *template* for a finished request, e.g. `/api/servers/:serverId`.
 *
 * Express resets `req.baseUrl` once a router finishes, so the mount path is
 * recovered from the original URL: drop as many trailing segments as the
 * matched route pattern has.
 */
function routeTemplate(req: Request): string {
  const pathname = req.originalUrl.split("?")[0] ?? "";
  const segments = pathname.split("/").filter(Boolean);

  const routePath = req.route?.path;
  if (typeof routePath === "string") {
    const routeSegments = routePath.split("/").filter(Boolean).length;
    const base = segments.slice(0, Math.max(0, segments.length - routeSegments)).join("/");
    const template = `${base ? `/${base}` : ""}${routePath === "/" ? "" : routePath}`;
    return template || "/";
  }

  const prefix = KNOWN_PREFIXES.find((p) => pathname === p || pathname.startsWith(`${p}/`));
  return prefix ? `${prefix}/*` : "unmatched";
}
const SLOW_REQUEST_SECONDS = 1;

/**
 * Per-request id + child logger, and HTTP metrics labelled by the route
 * *template* (e.g. `/api/servers/:serverId`) so label cardinality stays bounded.
 */
export function requestObservability(req: Request, res: Response, next: NextFunction): void {
  const incoming = req.header("x-request-id");
  req.id = incoming && incoming.length <= 128 ? incoming : randomUUID();
  req.log = logger.child({ requestId: req.id });
  res.setHeader("x-request-id", req.id);

  if (UNTRACKED_PATHS.has(req.path)) {
    next();
    return;
  }

  const start = process.hrtime.bigint();

  res.on("finish", () => {
    const seconds = Number(process.hrtime.bigint() - start) / 1e9;
    const route = routeTemplate(req);
    const labels = { method: req.method, route, status: String(res.statusCode) };

    httpRequests.inc(labels);
    httpRequestDuration.observe(labels, seconds);

    const fields = { ...labels, durationMs: Math.round(seconds * 1000) };
    if (seconds >= SLOW_REQUEST_SECONDS) req.log.warn(fields, "slow request");
    else req.log.debug(fields, "request completed");
  });

  next();
}
