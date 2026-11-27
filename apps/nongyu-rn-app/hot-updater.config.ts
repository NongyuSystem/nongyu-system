import { defineConfig } from "hot-updater";
import { expo } from "@hot-updater/expo";
import { standaloneRepository, standaloneStorage } from "@hot-updater/standalone";

/**
 * hot-updater CLI 配置（构建 bundle + 发布）。
 *
 * 自建架构：
 *   CLI ──(admin API)──> nongyu-node-server  /api/admin/ota/raw
 *                            ├── 数据库（MySQL，bundle/release 元数据）
 *                            └── 本地磁盘（bundle 文件，nginx 以 /ota/ 静态提供）
 *
 * 需要的环境变量（见 scripts/ota-deploy.env.example；真值放 scripts/ops/ota-deploy.env）：
 *   OTA_ADMIN_BASE_URL  例如 https://api.example.com/api/admin/ota/raw
 *   OTA_ADMIN_TOKEN     管理端 Bearer token（复用 web-admin 的 admin JWT）
 */

const adminBaseUrl = process.env.OTA_ADMIN_BASE_URL ?? "";
const adminToken = process.env.OTA_ADMIN_TOKEN ?? "";

if (!adminBaseUrl) {
  // 不在这里 throw：`hot-updater build` 只需要 build adapter，不需要服务端地址
  console.warn("[hot-updater] OTA_ADMIN_BASE_URL 未设置，release 步骤会失败");
}

const commonHeaders: Record<string, string> = adminToken
  ? { Authorization: `Bearer ${adminToken}` }
  : {};

export default defineConfig({
  build: expo({
    // 生成 sourcemap 便于线上定位（体积会大一些，按需关闭）
    sourcemap: true,
    resetCache: true,
  }),
  /**
   * bundle 签名：壳里已内嵌公钥（app.json 的 `@hot-updater/expo` 插件
   * publicKeyPath → AndroidManifest 的 `com.hotupdater.PUBLIC_KEY`），
   * 未签名的产物会被客户端**直接拒绝**，因此这里必须开启。
   * 私钥在 `.keys/hot-updater-private-key.pem`（已 gitignore）。
   */
  signing: {
    enabled: true,
    privateKeyPath: "../../.keys/hot-updater-private-key.pem",
  },
  storage: standaloneStorage({
    baseUrl: adminBaseUrl,
    // 必须与服务端 localStorage 适配器的 protocol 一致
    protocol: "nongyu-ota",
    commonHeaders,
  }),
  database: standaloneRepository({
    baseUrl: adminBaseUrl,
    commonHeaders,
  }),
  // 更新判定方式：与客户端 HotUpdater.wrap({ updateStrategy }) 保持一致
  updateStrategy: "appVersion",
});
