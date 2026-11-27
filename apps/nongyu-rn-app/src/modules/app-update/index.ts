/**
 * 壳子（原生 APK）更新 · 模块出口
 *
 * 仅 Android 纯侧载：检查 → 下载 → 拉起系统安装器。iOS 不参与。
 *
 * @module modules/app-update
 */

export { fetchLatestApkUpdate, getCurrentVersionCode, resolveApkUrl } from "./api";
export type { ApkUpdateInfo } from "./api";
export { AppUpdateDialog, AppUpdateHost } from "./components/AppUpdateDialog";
export { ApkInstallError, downloadAndInstallApk } from "./installApk";
export type { ApkDownloadProgress, ApkInstallErrorKind } from "./installApk";
export { isUnknownSourcesBlocked, openUnknownSourcesSettings } from "./unknownSources";
export { useAppUpdate, useAppUpdateStore } from "./useAppUpdate";
