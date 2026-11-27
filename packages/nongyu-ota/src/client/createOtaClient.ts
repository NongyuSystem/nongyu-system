/**
 * 自建 OTA 客户端工厂。
 *
 * 职责：把 hot-updater 收敛成一个「可降级」的窄接口。
 * - baseURL 未配置 → 不触碰原生模块，返回 enabled=false
 * - 原生模块缺失 → 捕获并降级，保证 App 仍能启动
 * - 配置正常 → 创建 hot-updater 实例并提供 wrap / 诊断能力
 *
 * @module nongyu-ota/client/createOtaClient
 */

import type { ComponentType } from "react";

import { getHotUpdaterLoadError, loadHotUpdaterModule } from "./loadModule";
import type {
  OtaBundleInfo,
  OtaCheckOutcome,
  OtaClient,
  OtaClientConfig,
  OtaDisabledReason,
} from "./types";

/** 去掉尾部斜杠；空值归一为空串 */
function normalizeBaseURL(raw: string | undefined): string {
  return (raw ?? "").trim().replace(/\/+$/, "");
}

/** 从未知异常里取一句可读信息 */
function toMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error) return error;
  return "热更新检查失败";
}

/** 构造「未启用」客户端：所有能力安全空转 */
function createDisabledClient(reason: OtaDisabledReason): OtaClient {
  return {
    enabled: false,
    disabledReason: reason,
    wrapRoot: <P extends object>(Component: ComponentType<P>) => Component,
    getBundleInfo: (): OtaBundleInfo => ({ bundleId: null, channel: null, downloaded: false }),
    checkAndDownload: async (): Promise<OtaCheckOutcome> => ({ status: "disabled", reason }),
  };
}

/**
 * 创建 OTA 客户端（应在模块顶层调用一次，全应用复用同一实例）。
 *
 * @example
 * ```ts
 * export const ota = createOtaClient({ baseURL: OTA_BASE_URL, apiKey: OTA_API_KEY });
 * ```
 */
export function createOtaClient(config: OtaClientConfig): OtaClient {
  const baseURL = normalizeBaseURL(config.baseURL);

  // 未配置：不加载原生模块，直接安全降级
  if (!baseURL) return createDisabledClient("not-configured");

  const mod = loadHotUpdaterModule();
  if (!mod) {
    config.onError?.(getHotUpdaterLoadError() ?? new Error("hot-updater 原生模块不可用"));
    return createDisabledClient("native-unavailable");
  }

  const requestHeaders: Record<string, string> = { ...config.requestHeaders };
  const apiKey = config.apiKey?.trim();
  if (apiKey) requestHeaders["x-api-key"] = apiKey;

  const hotUpdater = mod.HotUpdater.init({
    baseURL,
    requestHeaders: Object.keys(requestHeaders).length > 0 ? requestHeaders : undefined,
    requestTimeout: config.requestTimeout,
    onError: (error) => config.onError?.(error),
  });

  return {
    enabled: true,
    disabledReason: null,
    wrapRoot: <P extends object>(Component: ComponentType<P>) =>
      hotUpdater.wrap({
        updateStrategy: "appVersion",
        // 首版策略：静默下载，下次冷启动生效；强更由服务端标记后由业务决定
        reloadOnForceUpdate: false,
      })(Component),
    getBundleInfo: (): OtaBundleInfo => {
      try {
        return {
          bundleId: hotUpdater.getBundleId() ?? null,
          channel: hotUpdater.getChannel() ?? null,
          downloaded: hotUpdater.isUpdateDownloaded(),
        };
      } catch (error) {
        config.onError?.(error);
        return { bundleId: null, channel: null, downloaded: false };
      }
    },
    checkAndDownload: async (): Promise<OtaCheckOutcome> => {
      try {
        const info = await hotUpdater.checkForUpdate({
          updateStrategy: "appVersion",
          channel: config.channel,
        });
        if (!info) return { status: "up-to-date" };
        await info.updateBundle();
        return { status: "downloaded", shouldForceUpdate: Boolean(info.shouldForceUpdate) };
      } catch (error) {
        config.onError?.(error);
        return { status: "failed", message: toMessage(error) };
      }
    },
  };
}
