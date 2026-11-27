/**
 * 壳子（原生 APK）更新 · 接口层
 *
 * 只走 `GET /api/app/versions/latest`（无需鉴权，auth:false）；
 * 入参是本机安装包的 versionCode（Android 的 versionCode → expo-application 的 nativeBuildVersion），
 * 服务端用「versionCode 更大」判断是否有新壳子。iOS 不走这条链路。
 *
 * @module modules/app-update/api
 */

import * as Application from "expo-application";
import { appFetch } from "@/api/appClient";
import { APK_BASE_URL } from "@/config/env";

/** `/api/app/versions/latest` 的 data 形状（与后端契约一一对应） */
type LatestApkResponse = {
  latest: boolean;
  versionName: string;
  versionCode: number;
  apkUrl: string;
  sizeBytes: number | null;
  sha256: string | null;
  releaseNotes: string | null;
  forceUpdate: boolean;
  minSupportedVersionCode: number;
};

/** 客户端归一化后的更新信息（apkUrl 已解析成绝对地址） */
export type ApkUpdateInfo = {
  versionName: string;
  versionCode: number;
  apkUrl: string;
  sizeBytes: number | null;
  sha256: string | null;
  releaseNotes: string | null;
  forceUpdate: boolean;
  minSupportedVersionCode: number;
};

/** 当前安装包 versionCode；解析失败按 0 处理（服务端会把所有版本视为更新） */
export function getCurrentVersionCode(): number {
  const code = Number.parseInt(Application.nativeBuildVersion ?? "", 10);
  return Number.isFinite(code) && code > 0 ? code : 0;
}

/**
 * 服务端返回的是相对路径（`/ota/apk/nongyu-5.1.0.apk`），这里拼成可直接下载的绝对地址。
 *
 * 绝对 http(s) 地址原样返回；相对路径先去掉 `/ota/apk/` 前缀，
 * 因为 `APK_BASE_URL` 本身已包含该目录（默认 `${API_BASE_URL}/ota/apk`）。
 */
export function resolveApkUrl(apkUrl: string): string {
  if (/^https?:\/\//i.test(apkUrl)) return apkUrl;
  const rel = apkUrl.replace(/^\/+/, "").replace(/^ota\/apk\//, "");
  return `${APK_BASE_URL}/${rel}`;
}

/** 拉取最新壳子版本；无更高版本（或服务端未登记 APK）时返回 null */
export async function fetchLatestApkUpdate(): Promise<ApkUpdateInfo | null> {
  const versionCode = getCurrentVersionCode();
  const data = await appFetch<LatestApkResponse>(
    `/api/app/versions/latest?platform=android&versionCode=${versionCode}`,
    { auth: false },
  );
  if (!data.latest || !data.apkUrl) return null;
  return {
    versionName: data.versionName,
    versionCode: Number(data.versionCode),
    apkUrl: resolveApkUrl(data.apkUrl),
    sizeBytes: data.sizeBytes ?? null,
    sha256: data.sha256 ?? null,
    releaseNotes: data.releaseNotes ?? null,
    forceUpdate: Boolean(data.forceUpdate),
    minSupportedVersionCode: Number(data.minSupportedVersionCode ?? 0),
  };
}
