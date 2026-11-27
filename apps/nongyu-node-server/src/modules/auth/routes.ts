import { Router } from "express";
import { z } from "zod";
import { getEnv } from "../../config/env.js";
import { asyncHandler } from "../../middlewares/common.js";
import { requireAdminAuth, requireAppAuth } from "../../middlewares/auth.js";
import {
  appBootstrapLoginRateLimit,
  loginRateLimit,
  passwordLoginRateLimit,
} from "../../middlewares/rateLimit.js";
import { ok } from "../../lib/response.js";
import { findUserById } from "../users/repo.js";
import { toAppUserProfile } from "../users/mapper.js";
import { AppError, ErrorCodes } from "../../lib/errors.js";
import {
  adminLogin,
  adminLoginSchema,
  appLogin,
  appLoginSchema,
  appLogout,
  appPasswordLogin,
  appPasswordLoginSchema,
  appSetPassword,
  appSetPasswordSchema,
  changeOwnAdminPassword,
  createAppHandoff,
  handoffRedeemSchema,
  redeemHandoff,
} from "./service.js";

export const appAuthRouter = Router();
export const adminAuthRouter = Router();

appAuthRouter.post(
  "/login",
  appBootstrapLoginRateLimit,
  asyncHandler(async (req, res) => {
    const body = appLoginSchema.parse(req.body);
    const data = await appLogin(body);
    ok(res, data);
  }),
);

/**
 * 农屿自有登录（学号 + 农屿密码）—— 2026-11-01 起**默认停用**。
 *
 * 停用原因：/api/app/auth/login 只凭客户端档案签发身份，攻击者可自签 JWT 后
 * 调用 /password 改掉任意学号的农屿密码（已实测复现）。
 * 重新启用前提：服务端代验教务身份（proof ticket）落地后再打开开关。
 * 详见 docs/versions/农屿自有登录-尝试记录与后续方案.md
 */
if (getEnv().FEATURE_APP_PASSWORD_LOGIN === "1") {
  appAuthRouter.post(
    "/login-password",
    loginRateLimit,
    passwordLoginRateLimit,
    asyncHandler(async (req, res) => {
      const body = appPasswordLoginSchema.parse(req.body);
      const data = await appPasswordLogin(body);
      ok(res, data);
    }),
  );

  appAuthRouter.post(
    "/password",
    requireAppAuth,
    asyncHandler(async (req, res) => {
      const body = appSetPasswordSchema.parse(req.body);
      const claims = req.appAuth!;
      const data = await appSetPassword({
        uid: claims.uid,
        deviceId: claims.deviceId,
        amr: claims.amr,
        issuedAt: claims.issuedAt,
        newPassword: body.newPassword,
        oldPassword: body.oldPassword,
      });
      ok(res, data);
    }),
  );
}

appAuthRouter.post(
  "/logout",
  requireAppAuth,
  asyncHandler(async (req, res) => {
    await appLogout(req.appAuth!.uid);
    ok(res, null);
  }),
);

appAuthRouter.get(
  "/me",
  requireAppAuth,
  asyncHandler(async (req, res) => {
    const user = await findUserById(req.appAuth!.uid);
    if (!user) throw new AppError(ErrorCodes.TOKEN_REVOKED, "登录状态已失效，请重新登录", 401);
    ok(res, toAppUserProfile(user));
  }),
);

adminAuthRouter.post(
  "/login",
  loginRateLimit,
  asyncHandler(async (req, res) => {
    const body = adminLoginSchema.parse(req.body);
    const data = await adminLogin(body);
    ok(res, data);
  }),
);

adminAuthRouter.post(
  "/logout",
  requireAdminAuth,
  asyncHandler(async (_req, res) => {
    ok(res, null);
  }),
);

adminAuthRouter.get(
  "/me",
  requireAdminAuth,
  asyncHandler(async (req, res) => {
    const claims = req.adminAuth!;
    if (claims.bootstrap) {
      ok(res, {
        id: 0,
        studentNo: claims.studentNo,
        name: "超级管理员",
        role: 2 as const,
        bootstrap: true as const,
      });
      return;
    }
    const user = await findUserById(claims.uid);
    if (!user) throw new AppError(ErrorCodes.TOKEN_REVOKED, "登录状态已失效，请重新登录", 401);
    ok(res, {
      id: Number(user.id),
      studentNo: user.student_no,
      name: user.name,
      role: user.role,
    });
  }),
);

adminAuthRouter.put(
  "/password",
  requireAdminAuth,
  asyncHandler(async (req, res) => {
    const body = z.object({ adminPassword: z.string().min(1) }).parse(req.body);
    await changeOwnAdminPassword(req.adminAuth!.uid, body.adminPassword);
    ok(res, null);
  }),
);

/** App → 管理台：签发短时单次 ticket（需 App JWT） */
adminAuthRouter.post(
  "/app-handoff",
  loginRateLimit,
  requireAppAuth,
  asyncHandler(async (req, res) => {
    const data = await createAppHandoff(req.appAuth!.uid);
    ok(res, data);
  }),
);

/** Web 用 ticket 兑换 Admin 会话（无 Bearer） */
adminAuthRouter.post(
  "/handoff-redeem",
  loginRateLimit,
  asyncHandler(async (req, res) => {
    const body = handoffRedeemSchema.parse(req.body);
    const data = await redeemHandoff(body.ticket);
    ok(res, data);
  }),
);
