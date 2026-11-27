/**
 * 网络请求封装模块
 * 基于 axios 实现，包含请求拦截、响应拦截、自动重试和自动登录逻辑
 */

import axios, {
  AxiosInstance,
  AxiosRequestConfig,
  AxiosResponse,
  InternalAxiosRequestConfig,
} from "axios";
import { decodeGbk } from "./decode";
import { getCookie, setCookie } from "./cookie";
import {
  JiaowuSessionExpiredError,
  isJiaowuTimeoutError,
  resolveJiaowuErrorMessage,
} from "./errors";
import { resolveJiaowuUserAgent } from "./userAgent";
import { rewriteOutboundUrl } from "../webvpn/transport";

/**
 * 教务网请求的通用 Headers
 * 模拟浏览器环境以通过服务器的基本校验
 */
const COMMON_HEADERS: Record<string, string> = {
  accept:
    "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7",
  "accept-encoding": "gzip, deflate, br, zstd",
  "accept-language": "zh-CN,zh;q=0.9,en;q=0.8,en-GB;q=0.7,en-US;q=0.6",
  "upgrade-insecure-requests": "1",
};

/**
 * Axios 实例配置
 * 设置超时时间、通用 Header，并指定响应类型为 arraybuffer 以便后续处理 GBK 编码
 */
const service: AxiosInstance = axios.create({
  timeout: 20000,
  headers: COMMON_HEADERS,
  responseType: "arraybuffer", // 默认返回 arraybuffer 以便手动解码 GBK
  // 教务会话依赖原生 Cookie 罐（RN 读不到 Set-Cookie）：
  // withCredentials=false 时 RN 可能不发也不收 cookie，必须显式打开。
  withCredentials: true,
});

/**
 * 请求拦截器
 * 在发送请求前自动注入当前有效的 Cookie
 */
service.interceptors.request.use(
  (config: InternalAxiosRequestConfig) => {
    const cookie = getCookie();

    // 登录请求已按浏览器抓包带 UA，不得覆盖
    if (!headerHas(config.headers, "User-Agent")) {
      config.headers.set("User-Agent", resolveJiaowuUserAgent());
    }

    // WebVPN 模式下把教务/auth 绝对地址改写成编码路径；直连模式是恒等函数。
    // 改写前先记下真实目标：响应阶段判定「是否教务域」必须看它，不能看网关地址。
    if (config.url) {
      const extended = config as InternalAxiosRequestConfig & ExtendedAxiosRequestConfig;
      // 重试时 config.url 已被改写过，保留第一次记下的真实目标
      extended._targetUrl = extended._targetUrl ?? config.url;
      config.url = rewriteOutboundUrl(config.url);
    }

    // 自动设置 Referer，许多 ASP 系统以此作为安全校验
    if (config.url && !config.headers["Referer"]) {
      config.headers["Referer"] = config.url;
    }

    // 只有在没有手动设置 Cookie 的情况下才注入全局 Cookie
    if (cookie && !headerHas(config.headers, "Cookie")) {
      config.headers.set("Cookie", cookie);
    }
    return config;
  },
  (error: any) => {
    return Promise.reject(error);
  },
);

/**
 * 扩展 AxiosRequestConfig 接口
 * 添加自定义属性以支持重试计数、登录重试标识以及完整响应控制
 */
export interface ExtendedAxiosRequestConfig extends AxiosRequestConfig {
  _retryCount?: number; // 当前重试次数
  _reloginAttempted?: boolean; // 是否已尝试过自动登录
  fullResponse?: boolean; // 是否返回完整的 AxiosResponse 对象
  /** WebVPN 改写前的真实目标地址（判定教务域用；拦截器内部写入） */
  _targetUrl?: string;
}

/**
 * 教务 axios 结算事件（供 RN 开发态日志使用，包内不打印）
 */
export type JiaowuHttpLogEvent = {
  ok: boolean;
  method: string;
  url: string;
  status: number | null;
  durationMs: number;
  requestBody: unknown;
  responseBody: unknown;
  errorMessage: string | null;
  hasAuthorization: boolean;
  hasCookie: boolean;
};

let jiaowuHttpLogger: ((event: JiaowuHttpLogEvent) => void) | undefined;

/**
 * 判断 axios headers 上是否存在指定头（不读取原文，只看有无）
 */
function headerHas(headers: AxiosRequestConfig["headers"], name: string): boolean {
  if (!headers) return false;
  const getter = (headers as { get?: (key: string) => unknown }).get;
  if (typeof getter === "function") {
    const value = getter.call(headers, name);
    return value != null && value !== "";
  }
  const record = headers as Record<string, unknown>;
  const matched = record[name] ?? record[name.toLowerCase()];
  return matched != null && matched !== "";
}

/**
 * 解析 axios 最终请求 URL（含 query）
 */
function resolveAxiosUrl(config: AxiosRequestConfig): string {
  try {
    return axios.getUri(config);
  } catch {
    const path = config.url ?? "";
    const base = config.baseURL ?? "";
    return `${base}${path}` || "(unknown url)";
  }
}

/** 教务系统与统一身份认证的主机（登录页判定只对这些域生效） */
const JIAOWU_HOSTS = new Set(["jiaowu.sicau.edu.cn", "auth.sicau.edu.cn"]);

/** 从绝对 URL 取主机名（去掉端口，小写）；相对路径返回空串 */
function hostOfUrl(url: string): string {
  const matched = /^https?:\/\/([^/?#]+)/i.exec(url);
  if (!matched?.[1]) return "";
  return matched[1].replace(/:\d+$/, "").toLowerCase();
}

/** 目标是否属于教务域（用改写前的 `_targetUrl` 判定） */
function isJiaowuTargetUrl(url: string): boolean {
  return JIAOWU_HOSTS.has(hostOfUrl(url));
}

/**
 * 识别「登录页」HTML。
 *
 * 教务会话失效时，302 回登录页的响应体往往**不含**「登录超时」「账号验证失败」字样，
 * 只看这两串会把登录页当成业务页，解析失败后被上层报成「获取失败」而不是「需重新登录」。
 *
 * 判据（任一命中即为登录页，与 `cas.ts` 的 `probeJiaowuSession` 口径一致）：
 * 1. 含密码输入框 `type="password"`；
 * 2. 含 `name="pwd"`（老教务登录表单）；
 * 3. 含 `caslogin`（统一身份认证回跳入口）；
 * 4. 含「统一身份认证」文案；
 * 5. 极短（< 300 字符）且含 `<form`：裸登录表单页，正常业务页不会这么短。
 */
export function looksLikeLoginPage(body: string): boolean {
  if (!body) return false;
  if (/type\s*=\s*["']?password/i.test(body)) return true;
  if (/name\s*=\s*["']?pwd/i.test(body)) return true;
  if (/caslogin/i.test(body)) return true;
  if (body.includes("统一身份认证")) return true;
  return body.trim().length < 300 && /<form/i.test(body);
}

/**
 * 该响应是否值得做「登录页」判定。
 *
 * 只判定**教务域**的 **HTML 文本**：JSON 接口（如 CAS 的 `/api/v1/cas/login`）
 * 与图片 / 脚本 / 样式等静态资源一律跳过，否则正常 JSON 会被误判成登录页。
 * 没有 content-type 时（RN 常见）按正文首字符兜底：`{` / `[` 开头的当 JSON 不看。
 */
function shouldInspectLoginPage(
  config: ExtendedAxiosRequestConfig,
  response: AxiosResponse,
  body: string,
): boolean {
  const targetUrl = config._targetUrl ?? resolveAxiosUrl(config);
  if (!isJiaowuTargetUrl(targetUrl)) return false;

  const headers = response.headers as unknown as Record<string, unknown> | undefined;
  const contentType = String(headers?.["content-type"] ?? "").toLowerCase();
  if (contentType.includes("json")) return false;
  if (/^(image|audio|video|font)\//.test(contentType)) return false;
  if (contentType.includes("javascript") || contentType.includes("text/css")) return false;

  const trimmed = body.trimStart();
  if (!trimmed) return false;
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) return false;
  return true;
}

/**
 * 从 config / error 组装一条结算事件
 */
function buildJiaowuHttpLogEvent(
  config: ExtendedAxiosRequestConfig | undefined,
  status: number | null,
  responseBody: unknown,
  errorMessage: string | null,
  startedAt: number,
): JiaowuHttpLogEvent {
  return {
    ok: errorMessage == null && status != null && status >= 200 && status < 400,
    method: (config?.method ?? "GET").toUpperCase(),
    url: config ? resolveAxiosUrl(config) : "(unknown url)",
    status,
    durationMs: Date.now() - startedAt,
    requestBody: config?.data,
    responseBody,
    errorMessage,
    hasAuthorization: headerHas(config?.headers, "Authorization"),
    hasCookie: headerHas(config?.headers, "Cookie"),
  };
}

/**
 * 安全触发开发态日志回调，失败不影响原请求
 */
function emitJiaowuHttpLog(event: JiaowuHttpLogEvent): void {
  if (!jiaowuHttpLogger) return;
  try {
    jiaowuHttpLogger(event);
  } catch {
    // 日志回调失败不得影响教务请求
  }
}

/**
 * 注册教务请求结算回调（幂等覆盖）。未注册时 request() 零额外开销以外的分支即 return。
 * 挂在 request() 而非拦截器，避免内部重试/自动登录把同一业务请求打两遍。
 */
export function attachJiaowuHttpLogger(onSettled: (event: JiaowuHttpLogEvent) => void): void {
  jiaowuHttpLogger = onSettled;
}

/** 单次请求最多重试次数（不含首次） */
const JIAOWU_MAX_RETRIES = 3;

/**
 * 是否值得重试：只认「没有响应」的网络错误 / 超时，且仅限 GET。
 *
 * - 4xx/5xx：服务器已经给了明确答复，重试只会放大压力且结果不变；
 * - POST：登录 / 发码有副作用，重复提交可能触发风控或重复发码；
 * - 主动取消（ERR_CANCELED）：重试等于无视调用方意图。
 */
function isRetryableJiaowuError(error: unknown, config: ExtendedAxiosRequestConfig): boolean {
  if ((config.method ?? "get").toUpperCase() !== "GET") return false;
  const axiosError = error as { response?: unknown; code?: string };
  if (axiosError?.response) return false;
  if (axiosError?.code === "ERR_CANCELED") return false;
  return true;
}

/**
 * 响应拦截器
 * 1. 处理 GBK 解码
 * 2. 检测并处理“登录超时”
 * 3. 错误时触发自动重试逻辑
 */
service.interceptors.response.use(
  async (response: AxiosResponse) => {
    const config = response.config as ExtendedAxiosRequestConfig;

    // 一律先 GBK 解码。check.asp 若保持 ArrayBuffer，jiaowuLogin 无法识别失败脚本。
    const decodedHtml = decodeGbk(response.data);
    response.data = decodedHtml;

    // 登录接口只解码，不做超时自动重登，避免与 jiaowuLogin 死循环
    if (config.url?.includes("check.asp")) {
      return response;
    }

    // 判断响应内容是否提示登录超时
    // 另：WebVPN 模式下若被 302 回 webvpn 登录页，说明 wengine 票据已失效，
    // 与教务会话失效同源处理（都需要用户重新登录）。
    const finalUrl = String(
      (response.request as { responseURL?: string } | undefined)?.responseURL ?? "",
    );
    const vpnTicketDead = finalUrl.startsWith("https://webvpn.sicau.edu.cn/login");
    const legacyExpired = decodedHtml.includes("登录超时") || decodedHtml.includes("账号验证失败");
    // 补一层「登录页特征」判定：302 回登录页的响应体不一定带上面两串文案。
    // 只对教务域 HTML 生效（JSON / 静态资源不判定），避免误伤正常接口。
    const loginPage =
      !legacyExpired &&
      !vpnTicketDead &&
      shouldInspectLoginPage(config, response, decodedHtml) &&
      looksLikeLoginPage(decodedHtml);

    if (vpnTicketDead || legacyExpired || loginPage) {
      // 失败路径诊断：只打判定结果与「有没有 cookie 字符串」，绝不打印 cookie 值本身
      console.warn("[jiaowu] 响应判定为需重新登录", {
        status: response.status,
        isLoginPage: legacyExpired || loginPage || vpnTicketDead,
        hasCookieString: !!getCookie(),
        url: resolveAxiosUrl(config),
      });
      // 统一身份认证改造（2026-10-23）后，重新登录取票必须由用户看一次图形验证码，
      // 已无法用本地密码静默重登：这里只清掉失效会话，把「需重新登录」抛给界面。
      setCookie("");
      return Promise.reject(new JiaowuSessionExpiredError());
    }

    return response;
  },
  async (error) => {
    const config = error.config as ExtendedAxiosRequestConfig | undefined;

    // 仅「网络错误 / 超时」重试：4xx/5xx 已有明确响应，重试不会改变结果；
    // POST（登录、发码）有副作用，重复提交可能触发风控或重复发码，一律不重试。
    if (
      config &&
      (config._retryCount || 0) < JIAOWU_MAX_RETRIES &&
      isRetryableJiaowuError(error, config)
    ) {
      config._retryCount = (config._retryCount || 0) + 1;
      console.warn("[jiaowu] 网络错误，准备重试", {
        status: null,
        isLoginPage: false,
        hasCookieString: !!getCookie(),
        url: resolveAxiosUrl(config),
      });

      // 延迟 1s 后重试
      await new Promise((resolve) => setTimeout(resolve, 1000));
      return service(config);
    }

    // 重试耗尽：超时统一抛出校园网提示，便于上层直接透出 message
    if (isJiaowuTimeoutError(error)) {
      return Promise.reject(new Error(resolveJiaowuErrorMessage(error)));
    }
    return Promise.reject(error);
  },
);

/**
 * 通用请求封装函数
 *
 * @param config 请求配置对象
 * @returns 根据 config.fullResponse 返回数据内容或完整响应对象
 *
 * @example
 * const html = await request({ url: '/api/page' });
 * const full = await request({ url: '/api/page', fullResponse: true });
 */
export async function request<T = any>(config: ExtendedAxiosRequestConfig): Promise<T> {
  const startedAt = Date.now();
  try {
    const response = await service.request(config);
    emitJiaowuHttpLog(
      buildJiaowuHttpLogEvent(
        response.config as ExtendedAxiosRequestConfig,
        response.status,
        response.data,
        null,
        startedAt,
      ),
    );
    if (config.fullResponse) {
      return response as any;
    }
    return response.data as T;
  } catch (error: unknown) {
    const axiosError = error as {
      config?: ExtendedAxiosRequestConfig;
      response?: { status?: number; data?: unknown };
      message?: string;
    };
    emitJiaowuHttpLog(
      buildJiaowuHttpLogEvent(
        axiosError.config ?? config,
        axiosError.response?.status ?? null,
        axiosError.response?.data,
        axiosError.message ?? String(error),
        startedAt,
      ),
    );
    throw error;
  }
}

/**
 * GET 请求便捷方法
 *
 * @param url 请求地址
 * @param params URL 参数对象
 * @param config 额外配置
 */
export function get<T = any>(
  url: string,
  params?: any,
  config: ExtendedAxiosRequestConfig = {},
): Promise<T> {
  return request<T>({
    url,
    method: "GET",
    params,
    ...config,
  });
}

/**
 * POST 请求便捷方法
 *
 * @param url 请求地址
 * @param data Body 数据
 * @param config 额外配置
 */
export function post<T = any>(
  url: string,
  data?: any,
  config: ExtendedAxiosRequestConfig = {},
): Promise<T> {
  return request<T>({
    url,
    method: "POST",
    data,
    ...config,
  });
}

export default request;
