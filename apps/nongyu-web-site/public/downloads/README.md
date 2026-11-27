# Android 安装包

- 官方下载地址：`/downloads/nongyu-android.apk`（官网下载按钮写死在 `src/site-config.ts` 的 `downloadAndroidUrl`，**文件名不可改**）
- **APK 不入库**：单个包 30MB+，仓库 `.gitignore` 已忽略 `*.apk` / `*.aab`，本目录只保留本说明文件；构建/下载页照常构建，不会因为缺包而失败
- 当前版本：5.1.0（versionCode 10），以 `apps/nongyu-rn-app/app.json` 为准
- 分发方式（二选一，详见 `docs/common/运维手册.md` 2.3 节）：
  - 官网整包：把新 APK 上传到 WEB 机 `/var/www/site/downloads/nongyu-android.apk`，覆盖即生效，无需重新部署静态站
  - 服务端侧载：走 OTA 的 APK 版本通道，见 `docs/nongyu-rn-app/specs/安卓侧载APK更新.md`
