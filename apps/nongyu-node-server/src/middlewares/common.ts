import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { ErrorCodes, isAppError } from "../lib/errors.js";
import { fail } from "../lib/response.js";
import { createLogger } from "../lib/logger.js";

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  if (err instanceof ZodError) {
    // 指出**具体哪个字段**出了问题，避免客户端只看到 "Required" 无法自查
    const issue = err.issues[0];
    const path = issue?.path?.join(".") ?? "";
    const reason = issue?.message ?? "参数校验失败";
    const message = path ? `${path}: ${reason}` : reason;
    return fail(res, 400, ErrorCodes.VALIDATION, message);
  }
  // body 不是合法 JSON 时 body-parser 抛 SyntaxError（含 status/body 字段）
  if (err instanceof SyntaxError && "body" in err) {
    return fail(res, 400, ErrorCodes.VALIDATION, "请求体不是合法 JSON");
  }
  if (isAppError(err)) {
    return fail(res, err.httpStatus, err.code, err.message, err.data);
  }
  try {
    createLogger().error(
      {
        err,
        requestId: req.requestId,
        method: req.method,
        path: req.path,
        query: req.query,
        // 用户 ID 仅在 appAuth 已解析时存在
        userId: (req as { appAuth?: { uid?: number } }).appAuth?.uid,
      },
      "unhandled error",
    );
  } catch {
    console.error(err);
  }
  return fail(res, 500, ErrorCodes.INTERNAL, "服务器内部错误");
}

export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

export function requestIdMiddleware(req: Request, res: Response, next: NextFunction) {
  const id = (req.headers["x-request-id"] as string) || crypto.randomUUID();
  req.requestId = id;
  res.setHeader("x-request-id", id);
  next();
}
