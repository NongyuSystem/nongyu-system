/**
 * 农屿自建 OTA —— 客户端子入口（`nongyu-ota/client`）。
 *
 * App 侧用法（在模块顶层调用一次）：
 * ```ts
 * const ota = createOtaClient({ baseURL: OTA_BASE_URL, apiKey: OTA_API_KEY });
 * ```
 *
 * 服务端实现预留 `nongyu-ota/server` 子路径（本切片未实现）。
 *
 * @module nongyu-ota/client
 */

export { createOtaClient } from "./createOtaClient";
export { getHotUpdaterLoadError, loadHotUpdaterModule } from "./loadModule";
export type {
  OtaBundleInfo,
  OtaCheckOutcome,
  OtaClient,
  OtaClientConfig,
  OtaDisabledReason,
} from "./types";
