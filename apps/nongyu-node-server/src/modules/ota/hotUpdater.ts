import { createHotUpdater, type RuntimeHotUpdaterAPI } from "@hot-updater/server";
// 包 exports 只提供 import/require，没有 types 条件，运行时用导出子路径 + 下面抑制类型解析问题
// @ts-expect-error - subpath 无 types 声明
import { kyselyAdapter } from "@hot-updater/server/adapters/kysely";
import { Kysely, MysqlDialect } from "kysely";
import { createPool } from "mysql2";
import { getEnv } from "../../config/env.js";
import { createLocalStorageAdapter } from "./storage.js";

/**
 * 自建热更新（hot-updater）服务端实例。
 *
 * - 元数据存现有 MySQL（复用同一实例，独立表）；
 * - bundle 文件存本地磁盘，由 nginx 以 `OTA_PUBLIC_BASE_URL` 静态提供；
 * - 懒加载：只有真正访问 OTA 路由时才建连接，`OTA_ENABLED=0` 时不初始化。
 */

let instance: RuntimeHotUpdaterAPI | null = null;

export function getHotUpdater(): RuntimeHotUpdaterAPI {
  if (instance) return instance;
  const env = getEnv();

  const db = new Kysely<Record<string, unknown>>({
    dialect: new MysqlDialect({
      pool: createPool({
        host: env.MYSQL_HOST,
        port: env.MYSQL_PORT,
        user: env.MYSQL_USER,
        password: env.MYSQL_PASSWORD,
        database: env.MYSQL_DATABASE,
        connectionLimit: 4,
      }),
    }),
  });

  instance = createHotUpdater({
    database: kyselyAdapter({ db, provider: "mysql" }),
    storage: createLocalStorageAdapter({
      rootDir: env.OTA_STORAGE_DIR,
      publicBaseUrl: env.OTA_PUBLIC_BASE_URL,
    }),
    // 客户端路由默认公开（App 不携带管理端凭证）；后续如需黑白名单可换插件
    clientAccess: "public",
  });

  return instance;
}

/** 迁移用：返回 ToolingDatabase（含 createMigrator） */
export function getHotUpdaterDatabase() {
  return getHotUpdater().database;
}
