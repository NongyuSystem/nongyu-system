/**
 * 工具函数统一导出入口
 */

// 网络请求相关
export {
  request,
  get,
  post,
  attachJiaowuHttpLogger,
  type ExtendedAxiosRequestConfig,
  type JiaowuHttpLogEvent,
} from "./request";

// 解码相关
export { decodeToText, decodeGbk, encodeGbkUrl } from "./decode";

// Cookie 管理
export { getCookie, setCookie } from "./cookie";

export { resolveJiaowuUserAgent, setJiaowuUserAgent } from "./userAgent";

// 错误与超时提示
export {
  JIAOWU_CAMPUS_NETWORK_HINT,
  JiaowuSessionExpiredError,
  isJiaowuTimeoutError,
  isJiaowuSessionExpiredError,
  resolveJiaowuErrorMessage,
  jiaowuFailResult,
} from "./errors";

// 网页抓取
export { fetchJiaowuHtml } from "./fetchJiaowuHtml";

// 登录页识别（会话过期判定用）
export { looksLikeLoginPage } from "./request";

// WebVPN 传输模式（直连 / 经 webvpn 反向代理）
export {
  getJiaowuTransport,
  setJiaowuTransport,
  rewriteOutboundUrl,
  type JiaowuTransportMode,
} from "../webvpn/transport";

// HTML 解析
export * from "./html";
