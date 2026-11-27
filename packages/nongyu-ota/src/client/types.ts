/**
 * 自建 OTA（hot-updater）客户端类型定义。
 *
 * 设计原则：本包只暴露 **农屿自用的窄接口**，不把 hot-updater 的类型泄漏到业务层，
 * 以便将来替换实现（或补服务端）时业务代码不受影响。
 *
 * @module nongyu-ota/client/types
 */

import type { ComponentType } from "react";

/** 客户端初始化配置（由 App 从 env 读取后传入） */
export type OtaClientConfig = {
  /** OTA 服务根地址（无尾斜杠）；空串表示未配置 */
  baseURL: string;
  /** 客户端 API Key；服务端启用 apiKeys() 插件后必填 */
  apiKey?: string;
  /** 通道覆盖；不传则用原生壳内固化的默认通道 */
  channel?: string;
  /** 额外请求头（会与 apiKey 生成的 x-api-key 合并） */
  requestHeaders?: Record<string, string>;
  /** 请求超时（毫秒） */
  requestTimeout?: number;
  /** 初始化/检查失败的兜底回调（只记日志，不弹窗） */
  onError?: (error: unknown) => void;
};

/** 未启用的原因 */
export type OtaDisabledReason =
  /** env 未配置 baseURL */
  | "not-configured"
  /** 原生模块不可用（如旧壳 / Expo Go / 首次未 prebuild） */
  | "native-unavailable";

/** 手动检查更新的结果（已归一化，业务层无需理解 hot-updater 内部类型） */
export type OtaCheckOutcome =
  | { status: "disabled"; reason: OtaDisabledReason }
  | { status: "up-to-date" }
  | { status: "downloaded"; shouldForceUpdate: boolean }
  | { status: "failed"; message: string };

/** 当前生效的 bundle 信息（供设置页展示） */
export type OtaBundleInfo = {
  /** 当前生效的 Bundle ID；基准包下为原生侧返回值 */
  bundleId: string | null;
  /** 当前通道 */
  channel: string | null;
  /** 本次进程内是否已下载完一个待生效的更新 */
  downloaded: boolean;
};

/** 客户端实例（窄接口） */
export type OtaClient = {
  /** 是否启用热更（baseURL 已配置且原生模块可用） */
  enabled: boolean;
  /** 未启用时的原因；启用时为 null */
  disabledReason: OtaDisabledReason | null;
  /**
   * 包装根组件：启用时等价于 `hotUpdater.wrap({ updateStrategy: "appVersion" })`，
   * 未启用时**原样返回**组件（不影响启动）。
   */
  wrapRoot: <P extends object>(Component: ComponentType<P>) => ComponentType<P>;
  /** 读取当前 bundle / 通道 / 待生效状态；未启用时返回空值 */
  getBundleInfo: () => OtaBundleInfo;
  /** 手动检查并下载更新；未启用时返回 disabled */
  checkAndDownload: () => Promise<OtaCheckOutcome>;
};
