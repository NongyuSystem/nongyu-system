/**
 * 壳子更新 · 「安装未知应用」授权引导
 *
 * 为什么需要它：Android 8+ 把「允许安装未知应用」改成了按来源应用单独授权
 * （AppOps / REQUEST_INSTALL_PACKAGES）。没授权时拉起安装器不会报错但装不上，
 * 用户只会看到安装器的「已阻止」提示。
 *
 * 为什么不能直接「检测」授权状态：Expo 没有读取该 AppOp 的 JS API
 * （需要原生 PackageManager.canRequestPackageInstalls()），所以采用保守策略：
 * 先照常拉起安装器，若失败信息像权限问题（见 isUnknownSourcesBlocked），
 * 就在弹窗里给一个「去开启授权」的入口跳到本应用的授权页。
 *
 * @module modules/app-update/unknownSources
 */

import * as Application from "expo-application";
import * as IntentLauncher from "expo-intent-launcher";

/** 本应用包名（Android 授权页按包名精确定位到「农屿」） */
const APP_PACKAGE = Application.applicationId ?? "com.nongyu.app";

/**
 * 打开本应用的「安装未知应用」授权页。
 *
 * 不同 ROM 对带 `package:` data 的支持不一致，因此按可用性依次降级尝试：
 * 带包名的未知来源页 → 未知来源应用列表 → 应用详情页 → 安全设置页。
 * @returns 是否有任一入口成功打开（false 表示需要用户手动去系统设置里找）
 */
export async function openUnknownSourcesSettings(): Promise<boolean> {
  const attempts: { action: string; data?: string }[] = [
    { action: "android.settings.MANAGE_UNKNOWN_APP_SOURCES", data: `package:${APP_PACKAGE}` },
    { action: "android.settings.MANAGE_UNKNOWN_APP_SOURCES" },
    { action: "android.settings.APPLICATION_DETAILS_SETTINGS", data: `package:${APP_PACKAGE}` },
    { action: "android.settings.SECURITY_SETTINGS" },
  ];

  for (const attempt of attempts) {
    try {
      await IntentLauncher.startActivityAsync(
        attempt.action,
        attempt.data ? { data: attempt.data } : undefined,
      );
      return true;
    } catch {
      // 该 ROM 没有这个设置页，继续试下一个入口
    }
  }
  return false;
}

/**
 * 安装失败信息是否指向「未授权安装未知应用」
 *
 * 安装器 / 权限拒绝的报错在不同机型上文案不同，这里做一次关键字兜底匹配。
 */
export function isUnknownSourcesBlocked(message: string): boolean {
  const pattern =
    /REQUEST_INSTALL_PACKAGES|INSTALL_FAILED|not allowed|Permission Denial|SecurityException|未知来源|未知应用/i;
  return pattern.test(message);
}
