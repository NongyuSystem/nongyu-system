import rateLimit from "express-rate-limit";
import type { Request } from "express";
import { ErrorCodes } from "../lib/errors.js";

/**
 * 限流中间件。
 *
 * ⚠️ 历史坑（2026-10-30 修）：生产在 nginx 后面，如果 Express 没开 `trust proxy`，
 * `req.ip` 恒为 `127.0.0.1`，所有客户端会共用一个额度桶，导致"明明没试几次却提示尝试过多"。
 * 现已在 `createApp()` 里按 `TRUST_PROXY` 设置。
 *
 * 另一条原则：登录类限流**只统计失败**（`skipSuccessfulRequests`），
 * 正常登录不应消耗额度——否则用户越活跃越容易被自己的成功请求挡住。
 */

/**
 * 单 IP 登录失败额度：15 分钟内 40 次。
 *
 * 用于**带凭证校验**的登录（农屿密码、管理端），只统计失败：
 * 正常登录不该消耗额度，否则用户越活跃越容易被自己挡住。
 */
export const loginRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 40,
  standardHeaders: true,
  legacyHeaders: false,
  // 成功登录（2xx）不计入额度，只有 401/403 这类失败才累计
  skipSuccessfulRequests: true,
  message: { code: ErrorCodes.RATE_LIMITED, message: "登录尝试过于频繁，请稍后再试", data: null },
});

/**
 * 「登录即注册」建档接口 `/api/app/auth/login` 专用限流：**成功也计数**。
 *
 * 该接口只凭客户端提交的档案就签发 60 天 token（既有信任模型，见 v5 D7），
 * 若成功请求不计次，等于放开无限次注册/覆盖任意学号档案。
 * 这里保持改造前的语义：15 分钟 60 次，无论成败。
 */
export const appBootstrapLoginRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { code: ErrorCodes.RATE_LIMITED, message: "登录尝试过于频繁，请稍后再试", data: null },
});

/**
 * 农屿密码登录：按**学号**限流，防单个账号被撞库。
 *
 * 与 {@link loginRateLimit}（按 IP）叠加：IP 层拦批量，学号层拦定向爆破。
 * 同样只统计失败，正常登录不占额度。
 */
export const passwordLoginRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  keyGenerator: (req: Request) => {
    const body = req.body as { studentNo?: unknown } | undefined;
    const studentNo = typeof body?.studentNo === "string" ? body.studentNo.trim() : "";
    // 取不到学号时退化为按 IP 计数（例如畸形请求）
    return studentNo ? `pw-student:${studentNo}` : `pw-ip:${req.ip ?? "unknown"}`;
  },
  message: {
    code: ErrorCodes.RATE_LIMITED,
    message: "该学号密码错误次数过多，请 15 分钟后再试",
    data: null,
  },
});

/** 课表共享按学号查询：按查询者 userId，1 分钟 20 次 */
export const courseShareLookupRateLimit = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  // 自定义 key：查询者 uid（requireAppAuth 已挂在前）
  keyGenerator: (req: Request) => {
    const uid = req.appAuth?.uid;
    return uid != null ? `course-share:${uid}` : `course-share-ip:${req.ip ?? "unknown"}`;
  },
  message: { code: ErrorCodes.RATE_LIMITED, message: "查询过于频繁，请稍后再试", data: null },
});
