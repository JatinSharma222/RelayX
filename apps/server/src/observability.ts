import { Counter, createLogger, createMetrics, Histogram, LATENCY_BUCKETS } from "@repo/observability";

export const logger = createLogger("server");
export const registry = createMetrics("server");

export const httpRequests = new Counter({
  name: "relayx_http_requests_total",
  help: "HTTP requests handled, by route template and status code",
  labelNames: ["method", "route", "status"] as const,
  registers: [registry],
});

export const httpRequestDuration = new Histogram({
  name: "relayx_http_request_duration_seconds",
  help: "HTTP request latency in seconds, by route template",
  labelNames: ["method", "route", "status"] as const,
  buckets: LATENCY_BUCKETS,
  registers: [registry],
});
