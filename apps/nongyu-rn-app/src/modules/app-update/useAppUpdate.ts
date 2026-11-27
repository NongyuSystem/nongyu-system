/**
 * 壳子更新 · 全局状态与动作
 *
 * 用 zustand 单例 store：启动时的静默检查（AppUpdateHost）与设置页的手动检查
 * 共用同一份状态，谁先检查都能让同一个弹窗（AppUpdateDialog）显示出来。
 *
 * @module modules/app-update/useAppUpdate
 */

import { useEffect } from "react";
import { Platform } from "react-native";
import { create } from "zustand";

import { toast } from "@/components/ui/toast";
import { APP_UPDATE_IGNORED_VERSION_CODE_KEY, appStorage } from "@/storage/mmkv";
import { fetchLatestApkUpdate, type ApkUpdateInfo } from "./api";
import { ApkInstallError, downloadAndInstallApk } from "./installApk";
import { openUnknownSourcesSettings } from "./unknownSources";

/** 当前阶段：idle 可再次触发；downloading / installing 期间禁止重复触发 */
type UpdatePhase = "idle" | "downloading" | "installing";

type AppUpdateState = {
  /** 服务端给的最新版本（无更新时 null） */
  info: ApkUpdateInfo | null;
  /** 是否展示更新弹窗（「忽略此版本」/已安装后为 false） */
  visible: boolean;
  checking: boolean;
  phase: UpdatePhase;
  /** 下载进度 0–1 */
  progress: number;
  /** 可展示的失败文案 */
  error: string | null;
  /** 失败原因是「未授权安装未知应用」，弹窗据此给「去授权」入口 */
  needsPermission: boolean;
  /** 检查更新；返回 null = 无需提示（无更新 / 已忽略 / 失败，失败详情在 error） */
  check: () => Promise<ApkUpdateInfo | null>;
  /** 下载并拉起系统安装器 */
  downloadAndInstall: () => Promise<void>;
  /** 关闭弹窗（下载中不允许） */
  dismiss: () => void;
  /** 忽略该版本（非强更才可用），下次不再提示同一 versionCode */
  ignoreThisVersion: () => void;
  /** 引导开启「安装未知应用」授权 */
  openPermissionSettings: () => Promise<void>;
};

function readIgnoredVersionCode(): number {
  const raw = appStorage.getString(APP_UPDATE_IGNORED_VERSION_CODE_KEY) ?? "";
  const code = Number.parseInt(raw, 10);
  return Number.isFinite(code) ? code : 0;
}

function toMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return "检查更新失败，请稍后重试";
}

export const useAppUpdateStore = create<AppUpdateState>((set, get) => ({
  info: null,
  visible: false,
  checking: false,
  phase: "idle",
  progress: 0,
  error: null,
  needsPermission: false,

  check: async () => {
    // 下载中重复检查会把进度冲掉，直接忽略
    if (get().checking || get().phase !== "idle") return get().info;
    set({ checking: true, error: null });
    try {
      const info = await fetchLatestApkUpdate();
      if (!info) {
        set({ info: null, visible: false });
        return null;
      }
      // 「忽略此版本」只对非强更有效：强更必须弹窗，否则用户永远升不上去
      if (!info.forceUpdate && info.versionCode === readIgnoredVersionCode()) {
        set({ info, visible: false });
        return null;
      }
      set({ info, visible: true, needsPermission: false, progress: 0 });
      return info;
    } catch (error) {
      if (__DEV__) console.warn("[app-update] check failed:", error);
      set({ error: toMessage(error) });
      return null;
    } finally {
      set({ checking: false });
    }
  },

  downloadAndInstall: async () => {
    const { info, phase } = get();
    if (!info || phase !== "idle") return;
    set({ phase: "downloading", progress: 0, error: null, needsPermission: false });
    try {
      await downloadAndInstallApk({
        url: info.apkUrl,
        versionName: info.versionName,
        onProgress: (p) => set({ progress: p.ratio }),
      });
      // 安装器已接管：收起弹窗，避免用户装完回到 App 还看到「下载中」
      set({ phase: "idle", progress: 1, visible: false, info: null });
      toast.success("已拉起系统安装器，请按提示完成安装");
    } catch (error) {
      const kind = error instanceof ApkInstallError ? error.kind : "launch";
      const message = toMessage(error);
      if (__DEV__) console.warn("[app-update] install failed:", error);
      // 失败时保留弹窗，让用户看到原因（权限问题还能一键去授权）
      set({ phase: "idle", error: message, needsPermission: kind === "permission" });
      toast.error(message);
    }
  },

  dismiss: () => {
    if (get().phase !== "idle") return;
    set({ visible: false, error: null, needsPermission: false });
  },

  ignoreThisVersion: () => {
    const info = get().info;
    if (info) appStorage.set(APP_UPDATE_IGNORED_VERSION_CODE_KEY, String(info.versionCode));
    set({ visible: false, info: null, error: null, needsPermission: false });
  },

  openPermissionSettings: async () => {
    const opened = await openUnknownSourcesSettings();
    if (!opened) {
      toast.info("请到 系统设置 → 应用 → 农屿 → 安装未知应用 中手动允许");
    }
  },
}));

/** 整个 App 生命周期只自动检查一次（多页挂载 useAppUpdate 也不会重复请求） */
let autoChecked = false;

/**
 * 壳子更新 Hook：暴露状态与动作，并在首次挂载时做一次静默检查。
 *
 * 静默检查仅 Android 且非 `__DEV__`：开发态跑的是 dev-client，
 * 没有可安装的正式包，检查出来也没意义。
 */
export function useAppUpdate() {
  const state = useAppUpdateStore();

  useEffect(() => {
    if (autoChecked) return;
    autoChecked = true;
    if (Platform.OS !== "android" || __DEV__) return;
    void useAppUpdateStore.getState().check();
  }, []);

  return state;
}
