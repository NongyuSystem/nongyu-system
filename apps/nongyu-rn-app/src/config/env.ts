/**
 * App 运行时环境配置
 *
 * Node 联调：docs/nongyu-node-server/联调指南.md §2.6 / §7.1，docs/nongyu-rn-app/开发文档.md §4.7
 * Track 联调：docs/nongyu-rn-app/联调指南-埋点.md（本机默认 8082，避开 Metro 8081）
 * - 本机 / Expo Web：Node 默认 127.0.0.1:3000；Track 默认 127.0.0.1:8082
 * - Android 模拟器：EXPO_PUBLIC_API_BASE_URL=http://10.0.2.2:3000；Track 用 10.0.2.2:8082
 * - 真机同网：http://<电脑局域网IP>:3000 / :8082
 * - 真机跨网：https://<随机子域>.trycloudflare.com（Node 与 Track 各一条隧道）
 * - 广场联调：可设 EXPO_PUBLIC_DEV_APP_TOKEN（仅 __DEV__，勿提交真实 Token）
 * 改 .env 后须重启 Metro / 重开 App
 */
export const API_BASE_URL =
  process.env.EXPO_PUBLIC_API_BASE_URL?.replace(/\/$/, "") || "http://127.0.0.1:3000";

/**
 * 侧载 APK 下载根目录（无尾斜杠）——仅 Android 壳子更新用。
 *
 * 服务端返回的是相对路径（如 `/ota/apk/nongyu-5.1.0.apk`），客户端据此拼成绝对地址；
 * 为空时默认与 API 同源下的 `/ota/apk`，即 `${API_BASE_URL}/ota/apk`。
 * APK 由运维用 scp 放到服务器 /opt/nongyu-node/ota-storage/apk/（nginx 以 /ota/ 暴露）。
 */
export const APK_BASE_URL =
  process.env.EXPO_PUBLIC_APK_BASE_URL?.replace(/\/$/, "") || `${API_BASE_URL}/ota/apk`;

/** 埋点服务根地址（无尾斜杠）；契约见 docs/nongyu-go-track-server/接口文档.md */
export const TRACK_BASE_URL =
  process.env.EXPO_PUBLIC_TRACK_BASE_URL?.replace(/\/$/, "") || "http://127.0.0.1:8082";

/**
 * 自建 OTA（hot-updater）服务根地址（无尾斜杠）。
 *
 * 为空串表示「未配置」：客户端不发起任何热更请求，App 正常启动，
 * 设置页「版本」显示「OTA 未配置」。见 docs/nongyu-rn-app/specs/自建OTA客户端接入.md
 */
export const OTA_BASE_URL = process.env.EXPO_PUBLIC_OTA_BASE_URL?.replace(/\/$/, "") || "";

/** OTA 客户端 API Key（服务端启用 apiKeys() 插件后必填）；可为空 */
export const OTA_API_KEY = process.env.EXPO_PUBLIC_OTA_API_KEY?.trim() || "";

/** OTA 通道：与 app.json 中 @hot-updater/expo 插件的 channel 保持一致 */
export const OTA_CHANNEL = process.env.EXPO_PUBLIC_OTA_CHANNEL?.trim() || "production";
