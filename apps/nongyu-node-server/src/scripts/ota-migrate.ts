import { loadEnvFiles, getEnv } from "../config/env.js";
import { closePool } from "../lib/db.js";
import { getHotUpdaterDatabase } from "../modules/ota/hotUpdater.js";

/**
 * 热更新表结构迁移（hot-updater 自带 schema）。
 *
 * 与业务迁移（`src/scripts/migrate.ts`）相互独立：
 * OTA 的表由 hot-updater 的 ToolingDatabase 生成，存在同一 MySQL 实例里。
 */
loadEnvFiles(process.env.ENV_FILE);
getEnv();

async function main() {
  const database = getHotUpdaterDatabase();
  if (!database.createMigrator) {
    throw new Error("当前数据库适配器不支持迁移");
  }
  const migrator = database.createMigrator();
  const plan = await migrator.up();
  // up() 返回待执行的迁移计划（含 execute）；真正落库要显式执行
  if (plan && typeof plan.execute === "function") {
    await plan.execute();
    console.log("ota migrations executed");
  } else {
    console.log("ota migrations done (nothing pending)", plan ?? "");
  }
}

main()
  .then(async () => {
    await closePool();
    process.exit(0);
  })
  .catch(async (err) => {
    console.error(err);
    await closePool();
    process.exit(1);
  });
