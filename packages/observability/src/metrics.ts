import type { IncomingMessage, ServerResponse } from "node:http";
import { collectDefaultMetrics, Registry } from "prom-client";

export { Counter, Gauge, Histogram, Registry } from "prom-client";

/** Every RelayX metric starts with this prefix. */
export const METRIC_PREFIX = "relayx_";

/**
 * A Prometheus registry for one service, with process metrics (CPU, memory,
 * event-loop lag, GC) and a `service` label on every series.
 */
export function createMetrics(service: string): Registry {
  const registry = new Registry();
  registry.setDefaultLabels({ service });
  collectDefaultMetrics({ register: registry, prefix: METRIC_PREFIX });
  return registry;
}

/** Serves the registry in the Prometheus text format (works for Express and node:http). */
export function metricsHandler(registry: Registry) {
  return async (_req: IncomingMessage, res: ServerResponse): Promise<void> => {
    try {
      const body = await registry.metrics();
      res.statusCode = 200;
      res.setHeader("Content-Type", registry.contentType);
      res.end(body);
    } catch (error) {
      res.statusCode = 500;
      res.end(error instanceof Error ? error.message : "Failed to collect metrics");
    }
  };
}

/** Latency buckets (seconds) for request/event handling: 1ms … 5s. */
export const LATENCY_BUCKETS = [0.001, 0.0025, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5];
