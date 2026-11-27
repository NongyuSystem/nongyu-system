import * as SecureStore from "expo-secure-store";

/**
 * 本地敏感凭据（expo-secure-store）。
 *
 * 字段：`jiaowu_student_id`（学号）+ `jiaowu_password`（教务密码）。
 *
 * 关于教务密码（2026-11-01 决策）：
 * - 仅当用户用「川农统一认证 → 学号密码」方式登录时**存入**；
 * - 用「手机验证码」方式登录时，字段**保留但写空串**（结构固定，后续要用时不必再迁移）；
 * - **当前没有任何读取用途**：统一认证每次取票都要用户现场看码，服务端也不校验教务密码。
 *   这里只是按产品要求先留存，属于"以后可能会用"的预留，不是登录态的一部分。
 *
 * 注：expo-secure-store 仅允许字母数字与 `.` `-` `_`，禁止 `:`（非法 key 会抛错）。
 */
const STUDENT_ID_KEY = "jiaowu_student_id";
const PASSWORD_KEY = "jiaowu_password";
const SECOND_PASSWORD_KEY = "second_password";

export type JiaowuCredentials = {
  studentId: string;
  /** 可能为空串：手机验证码登录、或历史版本未存过 */
  password: string;
};

/**
 * 读取学号 + 教务密码。没存过学号返回 null；密码缺失时返回空串。
 */
export async function loadCredentials(): Promise<JiaowuCredentials | null> {
  try {
    const [studentId, password] = await Promise.all([
      SecureStore.getItemAsync(STUDENT_ID_KEY),
      SecureStore.getItemAsync(PASSWORD_KEY),
    ]);
    if (!studentId) return null;
    return { studentId, password: password ?? "" };
  } catch (error) {
    console.warn("读取教务凭据失败:", error);
    return null;
  }
}

/**
 * 读取学号（二课等只需要学号的场景）。
 */
export async function loadStudentId(): Promise<string | null> {
  const creds = await loadCredentials();
  return creds?.studentId ?? null;
}

/**
 * 写入学号 + 教务密码。
 *
 * @param password 传空串表示"走的是手机验证码登录"，字段存在但为空。
 */
export async function saveCredentials(studentId: string, password: string): Promise<void> {
  await Promise.all([
    SecureStore.setItemAsync(STUDENT_ID_KEY, studentId),
    SecureStore.setItemAsync(PASSWORD_KEY, password),
  ]);
}

/**
 * 只写学号（保留已存密码不变）。
 */
export async function saveStudentId(studentId: string): Promise<void> {
  // 换学号时必须清掉旧密码，否则会留下「学号 B + 密码 A」的错配对
  const current = await SecureStore.getItemAsync(STUDENT_ID_KEY).catch(() => null);
  if (current && current !== studentId) {
    await Promise.all([
      SecureStore.setItemAsync(STUDENT_ID_KEY, studentId),
      SecureStore.deleteItemAsync(PASSWORD_KEY),
    ]);
    return;
  }
  await SecureStore.setItemAsync(STUDENT_ID_KEY, studentId);
}

/**
 * 清除本地凭据（登出 / 会话失效）。
 */
export async function clearCredentials(): Promise<void> {
  try {
    await Promise.all([
      SecureStore.deleteItemAsync(STUDENT_ID_KEY),
      SecureStore.deleteItemAsync(PASSWORD_KEY),
      SecureStore.deleteItemAsync(SECOND_PASSWORD_KEY),
    ]);
  } catch (error) {
    console.warn("清除本地凭据失败:", error);
  }
}

/**
 * 读取二课密码（学号仍用上面的 studentId）。
 */
export async function loadSecondPassword(): Promise<string | null> {
  try {
    return (await SecureStore.getItemAsync(SECOND_PASSWORD_KEY)) ?? null;
  } catch (error) {
    console.warn("读取二课密码失败:", error);
    return null;
  }
}

/**
 * 写入二课密码
 */
export async function saveSecondPassword(password: string): Promise<void> {
  await SecureStore.setItemAsync(SECOND_PASSWORD_KEY, password);
}

/**
 * 清除二课密码
 */
export async function clearSecondPassword(): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(SECOND_PASSWORD_KEY);
  } catch (error) {
    console.warn("清除二课密码失败:", error);
  }
}
