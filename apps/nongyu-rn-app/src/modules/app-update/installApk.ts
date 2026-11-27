/**
 * 壳子更新 · 下载 APK 并拉起系统安装器
 *
 * 为什么是 content:// 而不是 file://：
 * Android 7+ 禁止把 `file://` URI 传给别的进程（否则 FileUriExposedException），
 * 而安装器是系统里的另一个进程，必须通过 FileProvider 暴露成 `content://`。
 * 所以：先下载到应用私有缓存目录 → legacy 的 `getContentUriAsync` 换成 content URI
 * → 带上 `FLAG_GRANT_READ_URI_PERMISSION`(1) 给安装器一次性读权限。
 *
 * 为什么放 cacheDirectory：私有目录才能被 FileProvider 映射成 content://；
 * 安装包用完即弃，交给系统在清缓存时回收即可，不必写 documentDirectory。
 *
 * @module modules/app-update/installApk
 */

import * as FileSystem from "expo-file-system/legacy";
import * as IntentLauncher from "expo-intent-launcher";

import { isUnknownSourcesBlocked } from "./unknownSources";

/** 失败环节，便于上层区分「需要授权未知来源」与普通失败 */
export type ApkInstallErrorKind = "download" | "prepare" | "launch" | "permission";

/** 带可读文案的安装失败错误（message 可直接展示给用户） */
export class ApkInstallError extends Error {
  readonly kind: ApkInstallErrorKind;
  /** 原始错误文本，仅用于开发态日志 */
  readonly detail: string;

  constructor(kind: ApkInstallErrorKind, message: string, detail = "") {
    super(message);
    this.name = "ApkInstallError";
    this.kind = kind;
    this.detail = detail;
  }
}

/** 下载进度 */
export type ApkDownloadProgress = {
  /** 0–1；服务端没给 Content-Length 时恒为 0 */
  ratio: number;
  receivedBytes: number;
  totalBytes: number;
};

function toDetail(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

/**
 * 下载 APK 到应用缓存目录
 * @returns 本地 file:// 地址
 */
async function downloadApk(
  url: string,
  versionName: string,
  onProgress?: (progress: ApkDownloadProgress) => void,
): Promise<string> {
  const cacheDir = FileSystem.cacheDirectory;
  if (!cacheDir) {
    throw new ApkInstallError("prepare", "应用缓存目录不可用，无法下载安装包");
  }
  // 文件名带版本号：避免与上一版残留的同名包混用
  const targetUri = `${cacheDir}nongyu-${versionName}.apk`;
  await FileSystem.deleteAsync(targetUri, { idempotent: true }).catch(() => undefined);

  // `downloadAsync` 没有进度回调，要显示百分比只能用 DownloadResumable
  const task = FileSystem.createDownloadResumable(url, targetUri, {}, (data) => {
    const totalBytes = data.totalBytesExpectedToWrite;
    onProgress?.({
      ratio: totalBytes > 0 ? data.totalBytesWritten / totalBytes : 0,
      receivedBytes: data.totalBytesWritten,
      totalBytes,
    });
  });

  let result: FileSystem.FileSystemDownloadResult | undefined;
  try {
    result = await task.downloadAsync();
  } catch (error) {
    throw new ApkInstallError("download", "安装包下载失败，请检查网络后重试", toDetail(error));
  }

  if (!result || result.status < 200 || result.status >= 300) {
    throw new ApkInstallError("download", `安装包下载失败（HTTP ${result?.status ?? "未知"}）`);
  }
  return result.uri;
}

/**
 * 下载并拉起系统安装器。
 *
 * 成功返回时代表「安装器已被拉起」，用户在安装器里确认后才会真正安装；
 * 失败抛 {@link ApkInstallError}，message 可直接展示。
 */
export async function downloadAndInstallApk(options: {
  url: string;
  versionName: string;
  onProgress?: (progress: ApkDownloadProgress) => void;
}): Promise<void> {
  const fileUri = await downloadApk(options.url, options.versionName, options.onProgress);

  let contentUri: string;
  try {
    contentUri = await FileSystem.getContentUriAsync(fileUri);
  } catch (error) {
    throw new ApkInstallError(
      "prepare",
      "安装包已下载，但无法生成安装用的内容地址，请重试",
      toDetail(error),
    );
  }

  try {
    await IntentLauncher.startActivityAsync("android.intent.action.VIEW", {
      data: contentUri,
      // 1 = Intent.FLAG_GRANT_READ_URI_PERMISSION：缺了它安装器读不到 content:// 里的包
      flags: 1,
      // content:// 没有扩展名，必须显式告诉安装器这是 APK
      type: "application/vnd.android.package-archive",
    });
  } catch (error) {
    const detail = toDetail(error);
    if (isUnknownSourcesBlocked(detail)) {
      throw new ApkInstallError("permission", "系统未允许「安装未知应用」，请授权后重试", detail);
    }
    throw new ApkInstallError("launch", "无法拉起系统安装器，请稍后重试", detail);
  }
}
