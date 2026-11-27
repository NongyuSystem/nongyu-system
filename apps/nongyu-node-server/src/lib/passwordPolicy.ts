/**
 * 农屿密码强度策略（v5 项一 1-c）。
 *
 * 规则（App 端 `apps/nongyu-rn-app/src/modules/settings/utils/passwordPolicy.ts` 与本文件必须一致）：
 * - 长度 ≥ 8
 * - 至少一个大写、一个小写、一个特殊字符
 * - 不允许包含学号
 *
 * 注：不强制数字——v5 决策只要求"大小写 + 特殊字符"，App 端前置校验同口径。
 */

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 64;

/** 给用户的提示文案（App 端展示同一句） */
export const PASSWORD_POLICY_HINT = "至少 8 位，且包含大写字母、小写字母和特殊字符";

const SPECIAL_RE = /[^A-Za-z0-9]/;

/**
 * 校验强度；通过返回 null，否则返回中文原因。
 *
 * @param plain 明文密码
 * @param studentNo 用于禁止密码包含学号；不传则不做该校验
 */
export function validatePasswordStrength(plain: string, studentNo?: string): string | null {
  if (plain.length < PASSWORD_MIN_LENGTH) return `密码至少 ${PASSWORD_MIN_LENGTH} 位`;
  if (plain.length > PASSWORD_MAX_LENGTH) return `密码最多 ${PASSWORD_MAX_LENGTH} 位`;
  if (!/[A-Z]/.test(plain)) return "密码需包含大写字母";
  if (!/[a-z]/.test(plain)) return "密码需包含小写字母";
  if (!SPECIAL_RE.test(plain)) return "密码需包含特殊字符";
  if (studentNo && studentNo.length > 0 && plain.includes(studentNo)) return "密码不能包含学号";
  return null;
}
