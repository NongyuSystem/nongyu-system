import {
  clearLoginData,
  getCookie,
  getJiaowuCaptcha,
  jiaowuLogin,
  jiaowuLoginByCas,
  jiaowuLoginByPhone,
  loginWebVpnPortal,
  prepareJiaowuTransport,
  sendJiaowuSmsCode,
  setCookie,
  setLoginData,
  WEBVPN_PORTAL_APPID,
  type JiaowuCasLoginInput,
  type JiaowuCasLoginResult,
  type JiaowuCaptchaResult,
  type JiaowuPhoneLoginInput,
  type JiaowuSendSmsInput,
  type WebVpnPortalLoginResult,
} from "nongyu-tool-jiaowu";
import { isWebVpnEnabled } from "@/modules/settings/store/webvpnPrefStore";
import {
  clearJiaowuAspCookie,
  getJiaowuAspCookie,
  isJiaowuSessionReady,
  setJiaowuAspCookie,
  setJiaowuSessionReady,
} from "@/storage/mmkv";

/**
 * 登录成功后落本地会话快照。
 *
 * `cookie` 允许为空：RN 读不到 `Set-Cookie` 时真实会话只在原生 Cookie 罐里，
 * 此时靠 `sessionEstablished` 记一个「已登录」标记，避免冷启动后把会话判成未登录。
 */
function persistCasLoginSession(result: JiaowuCasLoginResult): void {
  if (!result.success) return;
  if (result.cookie) setJiaowuAspCookie(result.cookie);
  if (result.cookie || result.sessionEstablished) setJiaowuSessionReady(true);
}

/**
 * 将学号（及可选的教务密码）写入工具内内存态。
 *
 * 说明：口令登录已随统一认证下线，LOGIN_DATA 不再用于静默重登；
 * 密码只作为"顺手留存"的入参（手机验证码登录时为空串）。
 */
export function bridgeSetLoginData(studentId: string, password = ""): void {
  setLoginData(studentId, password);
}

/**
 * 取一张统一身份认证的图形验证码。
 *
 * 返回的 `image` 是 data URI，可直接喂 `Image source={{ uri }}`；
 * 验证码必须由用户读图输入，包内不做 OCR。
 */
export function bridgeGetJiaowuCaptcha(): Promise<JiaowuCaptchaResult> {
  return getJiaowuCaptcha();
}

/**
 * 走统一身份认证完成教务登录；成功时把 ASP Cookie 备份到 MMKV。
 *
 * cookie 为空但 `sessionEstablished` 为 true 时同样算登录成功（会话在原生 Cookie 罐）。
 */
export async function bridgeJiaowuLoginByCas(
  input: JiaowuCasLoginInput,
): Promise<JiaowuCasLoginResult> {
  const result = await jiaowuLoginByCas(input);
  persistCasLoginSession(result);
  return result;
}

/**
 * 发送登录短信验证码（平台要求发码前先过一次图形验证码）。
 */
export function bridgeSendJiaowuSmsCode(input: JiaowuSendSmsInput) {
  return sendJiaowuSmsCode(input);
}

/**
 * 用手机号 + 短信验证码完成教务登录；成功时备份 ASP Cookie。
 */
export async function bridgeJiaowuLoginByPhone(
  input: JiaowuPhoneLoginInput,
): Promise<JiaowuCasLoginResult> {
  const result = await jiaowuLoginByPhone(input);
  persistCasLoginSession(result);
  return result;
}

/**
 * WebVPN 门户验证码。appid 与教务不同，不能复用教务那张图。
 */
export function bridgeGetWebVpnPortalCaptcha(): Promise<JiaowuCaptchaResult> {
  return getJiaowuCaptcha(WEBVPN_PORTAL_APPID);
}

/**
 * 登录前选择传输：受**全局开关**控制。
 *
 * - 开关关闭（默认）：不探测、恒定直连；
 * - 开关开启：直连教务不可达才切 WebVPN。
 */
export function bridgePrepareJiaowuTransport(): Promise<"direct" | "webvpn"> {
  return prepareJiaowuTransport(isWebVpnEnabled());
}

/**
 * 校外先登 WebVPN 门户（门户 appid）。成功后可能还要一次教务验证码。
 */
export function bridgeLoginWebVpnPortal(
  input: JiaowuCasLoginInput,
): Promise<WebVpnPortalLoginResult> {
  return loginWebVpnPortal(input);
}

/**
 * 旧口令登录（`index.asp` + `check.asp`）。
 *
 * @deprecated 教务系统自 2026-10-23 起已取消首页账号密码登录，该路径随时会被彻底关闭。
 * 新代码请用 {@link bridgeJiaowuLoginByCas}。
 */
export async function bridgeJiaowuLogin(studentId?: string, password?: string) {
  const result = await jiaowuLogin(studentId, password);
  if (result.success && result.cookie) {
    setJiaowuAspCookie(result.cookie);
  }
  return result;
}

/**
 * 冷启动：从 MMKV 恢复 ASP Cookie 到工具内存。
 *
 * 返回值表示「本地是否认为教务会话已建立」：
 * - 有 cookie 字符串：写回工具内存（Node / 桌面环境靠它复用会话）；
 * - 没有 cookie 字符串但登录时标记过「会话已建立」：会话在原生 Cookie 罐里，
 *   仍算已登录 —— **不能因为空字符串就判成未登录**。
 */
export function restoreAspCookieFromStorage(): boolean {
  const cookie = getJiaowuAspCookie();
  if (cookie) {
    setCookie(cookie);
    return true;
  }
  return isJiaowuSessionReady();
}

/**
 * 将当前工具内存 Cookie 同步到 MMKV
 */
export function persistCurrentAspCookie(): void {
  const cookie = getCookie();
  if (cookie) {
    setJiaowuAspCookie(cookie);
    setJiaowuSessionReady(true);
  }
}

/**
 * 清空工具侧登录态与本地 Cookie 备份
 */
export function clearJiaowuToolSession(): void {
  clearLoginData();
  clearJiaowuAspCookie();
}
