import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { getEnv } from "../../config/env.js";
import { withTransaction } from "../../lib/db.js";
import { AppError, ErrorCodes } from "../../lib/errors.js";
import { isSuperAdminStudentNo, signAppToken, signAdminToken } from "../../lib/jwt.js";
import { hashPassword, verifyPassword } from "../../lib/password.js";
import { PASSWORD_MAX_LENGTH, validatePasswordStrength } from "../../lib/passwordPolicy.js";
import { isAdminRole } from "../../lib/roles.js";
import { parseGender, studentNoSchema } from "../../lib/util.js";
import { insertDefaultSettings } from "../settings/repo.js";
import {
  findUserById,
  findUserByStudentNo,
  insertUser,
  logoutAppUser,
  setAdminPasswordHash,
  setUserPasswordHash,
  setUserRole,
  updateUserOnAppLogin,
} from "../users/repo.js";
import { toAppUserProfile } from "../users/mapper.js";
import { consumeHandoffTicket, createHandoffTicket } from "./handoffStore.js";

export const appLoginSchema = z.object({
  studentNo: studentNoSchema,
  name: z.string().min(1).max(64),
  major: z
    .string()
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 128 ? v.slice(0, 128) : v)),
  college: z
    .string()
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 128 ? v.slice(0, 128) : v)),
  className: z
    .string()
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 128 ? v.slice(0, 128) : v)),
  grade: z
    .string()
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 32 ? v.slice(0, 32) : v)),
  gender: z.union([z.number(), z.string()]).optional(),
  // 隐私：不再接收家庭通讯地址。老客户端仍会传，zod 默认 strip 即静默丢弃（不报 400）。
  campus: z
    .string()
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 64 ? v.slice(0, 64) : v)),
  qq: z
    .string()
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 20 ? v.slice(0, 20) : v)),
  deviceId: z.string().min(1).max(128),
  deviceBrand: z
    .string()
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 64 ? v.slice(0, 64) : v)),
  deviceModel: z
    .string()
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 128 ? v.slice(0, 128) : v)),
  deviceOs: z
    .string()
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 64 ? v.slice(0, 64) : v)),
});

function safeEqualText(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a, "utf8").digest();
  const hb = createHash("sha256").update(b, "utf8").digest();
  return timingSafeEqual(ha, hb);
}

export async function appLogin(body: z.infer<typeof appLoginSchema>) {
  const gender = parseGender(body.gender);
  const result = await withTransaction(async (conn) => {
    const existing = await findUserByStudentNo(body.studentNo, conn);
    if (existing && existing.status !== 1) {
      throw new AppError(ErrorCodes.ACCOUNT_DISABLED, "账号已禁用", 403);
    }

    let userId: number;
    let isNewUser = false;

    if (!existing) {
      isNewUser = true;
      userId = await insertUser(
        {
          studentNo: body.studentNo,
          name: body.name,
          major: body.major ?? null,
          college: body.college ?? null,
          className: body.className ?? null,
          grade: body.grade ?? null,
          gender,
          campus: body.campus ?? null,
          qq: body.qq ?? null,
          deviceId: body.deviceId,
          deviceBrand: body.deviceBrand ?? null,
          deviceModel: body.deviceModel ?? null,
          deviceOs: body.deviceOs ?? null,
        },
        conn,
      );
      await insertDefaultSettings(userId, conn);
    } else {
      userId = existing.id;
      const keepQq = existing.qq && existing.qq.length > 0 ? existing.qq : (body.qq ?? null);
      const sameDevice =
        !!existing.current_device_id && existing.current_device_id === body.deviceId;
      await updateUserOnAppLogin(
        existing.id,
        {
          name: body.name,
          major: body.major ?? null,
          college: body.college ?? null,
          className: body.className ?? null,
          grade: body.grade ?? null,
          gender,
          campus: body.campus ?? null,
          keepQq,
          deviceId: body.deviceId,
          deviceBrand: body.deviceBrand ?? null,
          deviceModel: body.deviceModel ?? null,
          deviceOs: body.deviceOs ?? null,
          bumpTokenVersion: !sameDevice,
        },
        conn,
      );
    }

    // 超管学号建档/登录：role 置 2（覆盖旧逻辑置 1）
    if (isSuperAdminStudentNo(body.studentNo)) {
      await setUserRole(userId, 2, conn);
    }

    const user = await findUserById(userId, conn);
    if (!user) throw new AppError(ErrorCodes.INTERNAL, "用户写入失败", 500);
    return { user, isNewUser };
  });

  const token = await signAppToken({
    uid: result.user.id,
    studentNo: result.user.student_no,
    tokenVersion: result.user.token_version,
    deviceId: body.deviceId,
  });

  return {
    token,
    isNewUser: result.isNewUser,
    user: toAppUserProfile(result.user),
  };
}

export async function appLogout(userId: number) {
  await logoutAppUser(userId);
}

export const adminLoginSchema = z.object({
  studentNo: studentNoSchema,
  adminPassword: z.string().min(1),
  loginType: z.enum(["browser", "in_app"]).optional().default("browser"),
});

async function passwordMatchesSuperDefault(plain: string): Promise<boolean> {
  const configured = getEnv().SUPER_ADMIN_DEFAULT_PASSWORD;
  if (!configured) return false;
  return safeEqualText(plain, configured);
}

export async function adminLogin(body: z.infer<typeof adminLoginSchema>) {
  const user = await findUserByStudentNo(body.studentNo);

  if (isSuperAdminStudentNo(body.studentNo)) {
    const defaultOk = await passwordMatchesSuperDefault(body.adminPassword);
    let hashOk = false;
    if (user?.admin_password_hash) {
      hashOk = await verifyPassword(body.adminPassword, user.admin_password_hash);
    }
    if (!defaultOk && !hashOk) {
      if (!getEnv().SUPER_ADMIN_DEFAULT_PASSWORD && !user) {
        throw new AppError(
          ErrorCodes.INTERNAL,
          "超级管理员默认密码未配置（SUPER_ADMIN_DEFAULT_PASSWORD）",
          500,
        );
      }
      throw new AppError(ErrorCodes.ADMIN_PASSWORD_WRONG, "管理员密码错误", 403);
    }

    if (!user) {
      const token = await signAdminToken({
        uid: 0,
        studentNo: body.studentNo,
        role: 2,
        bootstrap: true,
      });
      return {
        token,
        loginType: body.loginType,
        user: {
          id: 0,
          studentNo: body.studentNo,
          name: "超级管理员",
          role: 2 as const,
          bootstrap: true as const,
        },
      };
    }

    if (!isAdminRole(user.role)) {
      throw new AppError(ErrorCodes.ADMIN_REQUIRED, "需要管理员权限", 403);
    }
    if (user.status !== 1) {
      throw new AppError(ErrorCodes.ACCOUNT_DISABLED, "账号已禁用", 403);
    }

    const token = await signAdminToken({
      uid: user.id,
      studentNo: user.student_no,
      role: user.role,
    });
    return {
      token,
      loginType: body.loginType,
      user: {
        id: Number(user.id),
        studentNo: user.student_no,
        name: user.name,
        role: user.role,
      },
    };
  }

  if (!user) {
    throw new AppError(ErrorCodes.USER_NOT_FOUND, "用户不存在，请先在 App 登录注册", 404);
  }
  if (!isAdminRole(user.role)) {
    throw new AppError(ErrorCodes.ADMIN_REQUIRED, "需要管理员权限", 403);
  }
  if (user.status !== 1) {
    throw new AppError(ErrorCodes.ACCOUNT_DISABLED, "账号已禁用", 403);
  }
  if (!user.admin_password_hash) {
    throw new AppError(ErrorCodes.ADMIN_PASSWORD_WRONG, "管理员密码错误", 403);
  }
  const ok = await verifyPassword(body.adminPassword, user.admin_password_hash);
  if (!ok) {
    throw new AppError(ErrorCodes.ADMIN_PASSWORD_WRONG, "管理员密码错误", 403);
  }
  const token = await signAdminToken({
    uid: user.id,
    studentNo: user.student_no,
    role: user.role,
  });
  return {
    token,
    loginType: body.loginType,
    user: {
      id: Number(user.id),
      studentNo: user.student_no,
      name: user.name,
      role: user.role,
    },
  };
}

export async function changeOwnAdminPassword(userId: number, plain: string) {
  if (userId <= 0) {
    throw new AppError(
      ErrorCodes.ADMIN_REQUIRED,
      "请先在 App 登录该学号完成建档后再使用管理功能",
      403,
    );
  }
  const user = await findUserById(userId);
  if (!user) throw new AppError(ErrorCodes.USER_NOT_FOUND, "用户不存在", 404);
  if (!isAdminRole(user.role)) {
    throw new AppError(ErrorCodes.ADMIN_REQUIRED, "需要管理员权限", 403);
  }
  const hash = await hashAdminPassword(plain);
  await setAdminPasswordHash(userId, hash);
}

/**
 * App JWT 用户换取短时 handoff ticket（仅已建档管理员）
 */
export async function createAppHandoff(appUserId: number) {
  const user = await findUserById(appUserId);
  if (!user) {
    throw new AppError(ErrorCodes.TOKEN_REVOKED, "登录状态已失效，请重新登录", 401);
  }
  if (!isAdminRole(user.role)) {
    throw new AppError(ErrorCodes.ADMIN_REQUIRED, "需要管理员权限", 403);
  }
  if (user.status !== 1) {
    throw new AppError(ErrorCodes.ACCOUNT_DISABLED, "账号已禁用", 403);
  }
  return createHandoffTicket(Number(user.id), user.student_no);
}

export const handoffRedeemSchema = z.object({
  ticket: z.string().min(1),
});

/**
 * 兑换 handoff ticket → Admin 会话（loginType 固定 in_app）
 */
export async function redeemHandoff(ticket: string) {
  const consumed = consumeHandoffTicket(ticket);
  if (!consumed) {
    throw new AppError(ErrorCodes.TOKEN_INVALID, "Ticket 无效或已失效", 401);
  }

  const user = await findUserById(consumed.userId);
  if (!user) {
    throw new AppError(ErrorCodes.TOKEN_INVALID, "Ticket 无效或已失效", 401);
  }
  if (!isAdminRole(user.role)) {
    throw new AppError(ErrorCodes.ADMIN_REQUIRED, "需要管理员权限", 403);
  }
  if (user.status !== 1) {
    throw new AppError(ErrorCodes.ACCOUNT_DISABLED, "账号已禁用", 403);
  }

  const token = await signAdminToken({
    uid: user.id,
    studentNo: user.student_no,
    role: user.role,
  });
  return {
    token,
    loginType: "in_app" as const,
    user: {
      id: Number(user.id),
      studentNo: user.student_no,
      name: user.name,
      role: user.role,
    },
  };
}

export async function hashAdminPassword(plain: string) {
  if (plain.length < 8) {
    throw new AppError(ErrorCodes.VALIDATION, "管理员密码至少 8 位", 400);
  }
  return hashPassword(plain);
}

/* ------------------------------------------------------------------ *
 * 农屿密码登录 / 设置（v5 项一 1-c）
 *
 * 定位：统一认证之外的第二条登录路径，解决"每次登录都要读一次图形验证码"的成本。
 * 可用条件（两条都满足）：库内已有该学号 + 已设置农屿密码。
 * QQ 绑定本期不参与判定（功能未开放，见 v5 D3/D31）。
 * ------------------------------------------------------------------ */

export const appPasswordLoginSchema = z.object({
  studentNo: studentNoSchema,
  password: z.string().min(1).max(PASSWORD_MAX_LENGTH),
  deviceId: z.string().min(1).max(128),
  deviceBrand: z
    .string()
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 64 ? v.slice(0, 64) : v)),
  deviceModel: z
    .string()
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 128 ? v.slice(0, 128) : v)),
  deviceOs: z
    .string()
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 64 ? v.slice(0, 64) : v)),
});

/**
 * 学号 + 农屿密码登录。
 *
 * 注意：登录**不刷新档案**（档案只由统一认证登录维护），只更新登录时间与设备信息。
 */
export async function appPasswordLogin(body: z.infer<typeof appPasswordLoginSchema>) {
  // ⚠️ 2026-11-01 起默认停用（FEATURE_APP_PASSWORD_LOGIN=0），路由不挂载；保留实现待安全改造后恢复
  const user = await findUserByStudentNo(body.studentNo);

  // 对外统一一句话，避免被用来探测"该学号是否注册过农屿"
  if (!user || !user.user_password_hash) {
    throw new AppError(
      ErrorCodes.APP_LOGIN_UNAVAILABLE,
      "该学号暂不可用农屿密码登录，请使用川农统一认证登录",
      403,
    );
  }
  if (user.status !== 1) {
    throw new AppError(ErrorCodes.ACCOUNT_DISABLED, "账号已禁用", 403);
  }

  const ok = await verifyPassword(body.password, user.user_password_hash);
  if (!ok) {
    throw new AppError(ErrorCodes.CREDENTIALS_INVALID, "学号或农屿密码不正确", 401);
  }

  const sameDevice = !!user.current_device_id && user.current_device_id === body.deviceId;
  await withTransaction(async (conn) => {
    await updateUserOnAppLogin(
      user.id,
      {
        name: user.name,
        major: user.major,
        college: user.college,
        className: user.class_name,
        grade: user.grade,
        gender: user.gender,
        campus: user.campus,
        keepQq: user.qq,
        deviceId: body.deviceId,
        deviceBrand: body.deviceBrand ?? null,
        deviceModel: body.deviceModel ?? null,
        deviceOs: body.deviceOs ?? null,
        bumpTokenVersion: !sameDevice,
      },
      conn,
    );
  });

  const fresh = await findUserById(user.id);
  if (!fresh) throw new AppError(ErrorCodes.INTERNAL, "用户读取失败", 500);

  const token = await signAppToken({
    uid: fresh.id,
    studentNo: fresh.student_no,
    tokenVersion: fresh.token_version,
    deviceId: body.deviceId,
    amr: "password",
  });

  return { token, isNewUser: false, user: toAppUserProfile(fresh) };
}

export const appSetPasswordSchema = z.object({
  newPassword: z.string().min(1).max(PASSWORD_MAX_LENGTH),
  /** 已有密码时必须提供（或改用统一认证重新登录） */
  oldPassword: z.string().min(1).max(PASSWORD_MAX_LENGTH).optional(),
});

/** "刚做过统一认证"的有效窗口（秒） */
const REAUTH_FRESH_SECONDS = 10 * 60;

/**
 * 设置 / 修改农屿密码。
 *
 * 校验策略（用户确认）：
 * - **首次设置**：已登录即可，免旧密码；
 * - **修改**：旧密码 **或** 刚完成的统一认证（10 分钟内的 `amr=cas` token），二选一；
 * - **忘记密码**：只能走统一认证重新登录（等价于上面的第二个选项）。
 *
 * 变更成功后会 bump `token_version`：其它设备旧会话立刻失效，本机拿返回的新 token 继续用。
 */
export async function appSetPassword(input: {
  uid: number;
  deviceId: string;
  amr: "cas" | "password";
  issuedAt: number;
  newPassword: string;
  oldPassword?: string;
}) {
  const user = await findUserById(input.uid);
  if (!user) throw new AppError(ErrorCodes.TOKEN_REVOKED, "登录状态已失效，请重新登录", 401);
  if (user.status !== 1) throw new AppError(ErrorCodes.ACCOUNT_DISABLED, "账号已禁用", 403);

  const weak = validatePasswordStrength(input.newPassword, user.student_no);
  if (weak) throw new AppError(ErrorCodes.PASSWORD_WEAK, weak, 400);

  const hasPassword = !!user.user_password_hash;
  if (hasPassword) {
    const oldOk = input.oldPassword
      ? await verifyPassword(input.oldPassword, user.user_password_hash as string)
      : false;
    const nowSec = Math.floor(Date.now() / 1000);
    const freshCas =
      input.amr === "cas" && input.issuedAt > 0 && nowSec - input.issuedAt <= REAUTH_FRESH_SECONDS;
    if (!oldOk && !freshCas) {
      throw new AppError(
        ErrorCodes.PASSWORD_OLD_REQUIRED,
        "请输入当前农屿密码，或通过川农统一认证重新登录后再修改",
        403,
      );
    }
  }

  const hash = await hashPassword(input.newPassword);
  const tokenVersion = await setUserPasswordHash(user.id, hash);

  // 本机续用：用新的 token_version 重签，避免自己被踢
  const token = await signAppToken({
    uid: user.id,
    studentNo: user.student_no,
    tokenVersion,
    deviceId: input.deviceId,
    amr: input.amr,
  });

  return { token, isFirstSet: !hasPassword };
}
