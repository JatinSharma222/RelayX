import type { Request, Response, NextFunction } from "express";
import { ZodError } from "zod";
import { HttpError } from "../utils/http-error";

export function errorHandler(
  error: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (error instanceof ZodError) {
    res.status(400).json({
      success: false,
      message: "Validation failed",
      errors: error.issues.map((issue) => ({
        field: issue.path.join("."),
        message: issue.message,
      })),
    });
    return;
  }

  if (error instanceof HttpError) {
    req.log.debug({ status: error.status, message: error.message }, "request rejected");
    res.status(error.status).json({
      success: false,
      message: error.message,
      ...(error.field ? { errors: [{ field: error.field, message: error.message }] } : {}),
    });
    return;
  }

  req.log.error({ err: error, method: req.method, path: req.path }, "unhandled error");

  res.status(500).json({
    success: false,
    message: "Internal server error",
  });
}
