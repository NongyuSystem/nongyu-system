export const ErrorCodes = {
  OK: 0,
  VALIDATION: 40001,
  POST_TYPE_NOT_ALLOWED: 40002,
  /** 触发限流（HTTP 429）。**不要复用 40001（参数校验）**，否则客户端会把校验失败误报成"太频繁" */
  RATE_LIMITED: 42901,
  UNAUTHORIZED: 40101,
  TOKEN_INVALID: 40102,
  TOKEN_EXPIRED: 40103,
  TOKEN_REVOKED: 40104,
  /** 学号或密码不正确（农屿密码登录） */
  CREDENTIALS_INVALID: 40105,
  ACCOUNT_DISABLED: 40301,
  ADMIN_REQUIRED: 40302,
  ADMIN_PASSWORD_WRONG: 40303,
  COMMENT_NOT_OWNED: 40304,
  /** 该学号不可用农屿密码登录：未注册农屿，或尚未设置农屿密码 */
  APP_LOGIN_UNAVAILABLE: 40305,
  /** 修改密码时缺少旧密码校验 */
  PASSWORD_OLD_REQUIRED: 40306,
  /** 新密码不满足强度要求 */
  PASSWORD_WEAK: 40307,
  USER_NOT_FOUND: 40401,
  POST_NOT_FOUND: 40402,
  VERSION_NOT_FOUND: 40403,
  POST_REPLY_NOT_FOUND: 40404,
  COMMENT_NOT_FOUND: 40405,
  COURSE_SHARE_NOT_FOUND: 40410,
  LLM_KEY_NOT_FOUND: 40420,
  HOME_GREETING_NOT_FOUND: 40430,
  AGENT_CHAT_SUGGESTION_NOT_FOUND: 40431,
  POST_REPLY_EXISTS: 40901,
  /** OTA release 乐观锁冲突（expectedRevision 不匹配） */
  VERSION_CONFLICT: 40900,
  /** 该 OTA bundle 没有发布记录（无法调灰度） */
  OTA_RELEASE_NOT_FOUND: 40405,
  LLM_USER_DAILY_LIMIT: 42910,
  LLM_USER_BUSY: 42911,
  TRACK_BAD_GATEWAY: 50201,
  LLM_UPSTREAM_FAILED: 50210,
  TRACK_UNAVAILABLE: 50301,
  LLM_POOL_UNAVAILABLE: 50310,
  LLM_POOL_BUSY: 50311,
  INTERNAL: 50000,
} as const;

export class AppError extends Error {
  readonly code: number;
  readonly httpStatus: number;
  readonly data: unknown | null;

  constructor(code: number, message: string, httpStatus = 400, data: unknown | null = null) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.httpStatus = httpStatus;
    this.data = data;
  }
}

export function isAppError(err: unknown): err is AppError {
  return err instanceof AppError;
}
