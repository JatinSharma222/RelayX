import type { Request } from "express";

import { HttpError } from "./http-error";

const CURSORS = ["before", "after", "around"] as const;

/** `?limit=` and at most one of `?before=`, `?after=` or `?around=` a message id. */
export function parseHistoryQuery(query: Request["query"]) {
  const limit = query.limit === undefined ? 50 : Number(query.limit);
  const given = CURSORS.filter((name) => query[name] !== undefined);

  if (
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 100 ||
    given.length > 1 ||
    given.some((name) => typeof query[name] !== "string" || !query[name])
  ) {
    throw new HttpError(400, "Invalid pagination parameters");
  }

  return { limit, ...(given[0] ? { [given[0]]: query[given[0]] as string } : {}) } as {
    limit: number;
    before?: string;
    after?: string;
    around?: string;
  };
}
