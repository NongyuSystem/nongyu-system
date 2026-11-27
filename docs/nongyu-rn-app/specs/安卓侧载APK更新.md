# 安卓侧载 APK 更新（壳子更新）

> 状态：已实现，待 5.1.0 正式包验收
> 关联：`docs/nongyu-rn-app/specs/自建OTA客户端接入.md`（JS 热更新）、`docs/nongyu-rn-app/tech/热更新验收链路.md`

## 1. 背景与边界

农屿分两类更新：

| 类型       | 内容                            | 通道                                    |
| ---------- | ------------------------------- | --------------------------------------- |
| 纯 JS 更新 | 业务代码、文案、界面            | hot-updater 热更新（`appVersion` 维度） |
| 壳子更新   | 原生模块、权限、`app.json` 配置 | 下载新 APK 安装                         |

**本期范围**：仅 Android、仅侧载（不上应用商店），由 App 内检测 → 下载 → 拉起系统安装器。
**不做**：iOS、商店跳转、静默安装（Android 不允许）。

## 2. 接口契约

```http
GET /api/app/versions/latest?platform=android&versionCode=9
（无鉴权）
```

```json
{
  "code": 0,
  "message": "ok",
  "data": {
    "latest": true,
    "versionName": "5.1.0",
    "versionCode": 10,
    "apkUrl": "/ota/apk/nongyu-5.1.0.apk",
    "sizeBytes": 58234112,
    "sha256": null,
    "releaseNotes": "首个侧载包",
    "forceUpdate": false,
    "minSupportedVersionCode": 0
  }
}
```

- `latest`：服务端最新 `versionCode` > 入参时 true；无更高版本时回显入参 `versionCode`。
- `forceUpdate = force_update || versionCode < minSupportedVersionCode`。
- 数据源：现有 `app_versions` 表（migration `014_apk_version.sql` 增 `apk_url/size_bytes/sha256/min_supported_version_code`）。
- 只取 `COALESCE(apk_url, download_url)` 非空的已发布记录，避免纯 OTA 记录盖住壳子版本。
- 缺 `versionCode` → `400 / 40001`。

## 3. 客户端流程

```text
启动（仅 Android + 非 __DEV__）
  → useAppUpdate.check() 静默调 /versions/latest
  → latest=false：静默结束
  → latest=true：AppUpdateDialog（版本号 / 更新说明 / 大小 / 强更标记）
      → 立即更新：
          createDownloadResumable（进度回调）→ cache 目录
          → FileSystem.getContentUriAsync(file://)  // Android 7+ 必须 content://
          → IntentLauncher.startActivityAsync(VIEW, { data: contentUri, flags: 1,
              type: "application/vnd.android.package-archive" })
      → 失败分类：download / prepare / launch / permission
          permission 类 → 引导 MANAGE_UNKNOWN_APP_SOURCES（package:com.nongyu.app）
      → 稍后 / 忽略此版本（MMKV 持久化，非强更才有）
```

## 4. 原生依赖（必须重打壳）

| 项                                                | 说明                                                     |
| ------------------------------------------------- | -------------------------------------------------------- |
| `android.permission.REQUEST_INSTALL_PACKAGES`     | `app.json` 声明，prebuild 后进 AndroidManifest           |
| `expo-intent-launcher`                            | 原生模块，JS 无法热更引入                                |
| `expo-file-system/legacy` 的 `getContentUriAsync` | 复用 Expo 内置 FileProvider，无需自写 provider_paths.xml |

## 5. 验收清单（2026-11-01 已实测通过）

| #   | 步骤                                                 | 期望                                       | 结果                           |
| --- | ---------------------------------------------------- | ------------------------------------------ | ------------------------------ |
| 1   | `curl /api/app/versions/latest?versionCode=9`        | `latest:true`, `versionCode:10`            | ✅ 返回 5.1.0 / 33548312 字节  |
| 2   | 5.0.0 装机打开 App                                   | 无法自更新（该壳无模块），只能手动装 5.1.0 | ✅ 符合预期                    |
| 3   | 安装 5.1.0 → 打开                                    | 无弹窗（已是最新）                         | ✅ `latest:false`              |
| 4   | 服务端插一条 `versionCode=11` 记录（APK 仍指 5.1.0） | 打开 App 弹「发现新版本」                  | ✅ 弹「发现新版本 5.2.0」      |
| 5   | 点立即更新                                           | 进度条 → 系统安装器弹出                    | ✅ 下载完成并成功拉起安装器    |
| 6   | 拒绝「安装未知应用」授权                             | 弹出引导，可跳设置                         | 未触发（设备已授权），逻辑保留 |
| 7   | 删除测试记录                                         | 恢复无更新                                 | ✅ 已撤回，当前仅保留 5.1.0    |

**结论**：壳子自更新链路（检测 → 下载 → 拉起安装器）已在真机验证通过。

> 生产约定：APK 放在 `/opt/nongyu-node/ota-storage/apk/`，通过 `https://8.137.82.17/ota/apk/<name>.apk` 分发；
> 当前正式最新版为 **5.1.0 / versionCode 10**，`app_versions` 里只保留该条记录。

## 6. 已知限制

- `sha256` 只透传不校验（未引入 `expo-crypto`）。
- 无法用 JS 读取「安装未知应用」授权状态，只能失败后引导。
- 壳子版本与热更新耦合：`appVersion` 变化后，旧壳收不到新 OTA，必须走 APK 升级。
