/**
 * hot-updater 原生模块的**懒加载**入口。
 *
 * 为什么不在文件顶部静态 `import`：
 * 1. `@hot-updater/react-native` 依赖原生模块。若用未包含该原生模块的旧壳
 *    （或 Expo Go）启动，静态 import 会在模块求值阶段直接抛错 → 白屏/红屏。
 * 2. OTA 未配置（`EXPO_PUBLIC_OTA_BASE_URL` 为空）时，本应用完全不需要触碰原生侧。
 *
 * 因此改为「用到才 require，失败即降级」，保证「未配置时 App 一定能启动」。
 * 该策略与 `docs/nongyu-rn-app/specs/自建OTA客户端接入.md` §4.3 降级要求一致。
 *
 * @module nongyu-ota/client/loadModule
 */

/** hot-updater 客户端模块的完整类型（仅类型层引用，编译后无副作用） */
export type HotUpdaterReactNative = typeof import("@hot-updater/react-native");

let cachedModule: HotUpdaterReactNative | null = null;
let loadFailed = false;
let loadError: unknown = null;

/**
 * 加载 hot-updater 原生模块。
 *
 * @returns 成功返回模块；原生模块缺失或加载异常时返回 null（不抛错）
 */
export function loadHotUpdaterModule(): HotUpdaterReactNative | null {
  if (cachedModule) return cachedModule;
  if (loadFailed) return null;

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("@hot-updater/react-native") as HotUpdaterReactNative;
    if (!mod?.HotUpdater) {
      loadFailed = true;
      return null;
    }
    cachedModule = mod;
    return mod;
  } catch (error) {
    loadFailed = true;
    loadError = error;
    return null;
  }
}

/** 读取最近一次加载失败的原因（供日志排查；无失败时为 null） */
export function getHotUpdaterLoadError(): unknown {
  return loadError;
}
