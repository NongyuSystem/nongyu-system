/**
 * 农屿自建 OTA 包入口。
 *
 * 对外只经子路径导出，避免服务端依赖被打进 RN bundle：
 * - `nongyu-ota/client` —— 客户端运行时（当前唯一实现）
 * - `nongyu-ota/server` —— 服务端（预留，未实现）
 *
 * 本文件保持轻量：仅转发客户端出口，便于 `import { createOtaClient } from "nongyu-ota"`。
 *
 * @module nongyu-ota
 */

export * from "./client";
