/**
 * App 侧 OTA 适配层。
 *
 * 只做一件事：把 `@/config/env` 的配置交给 `nongyu-ota/client`，
 * 并在模块顶层创建**唯一**实例（hot-updater 要求单实例）。
 *
 * 配置缺失时自动降级为「未启用」，不会影响 App 启动。
 * 见 docs/nongyu-rn-app/specs/自建OTA客户端接入.md
 *
 * @module modules/ota
 */

import { createOtaClient } from "nongyu-ota/client";

import { OTA_API_KEY, OTA_BASE_URL, OTA_CHANNEL } from "@/config/env";

/** 全局唯一 OTA 客户端实例 */
export const ota = createOtaClient({
  baseURL: OTA_BASE_URL,
  apiKey: OTA_API_KEY,
  channel: OTA_CHANNEL,
  onError: (error) => {
    // 开发态打日志便于排查；生产态只静默记录，不打扰用户
    if (__DEV__) {
      console.warn("[ota] hot-updater error:", error);
    }
  },
});

export type { OtaBundleInfo, OtaCheckOutcome, OtaClient } from "nongyu-ota/client";
