import { config as loadDotenv } from "dotenv";
import { z } from "zod";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(__dirname, "../..");

export function loadEnvFiles(envFile?: string) {
  if (envFile) {
    loadDotenv({ path: path.isAbsolute(envFile) ? envFile : path.resolve(process.cwd(), envFile) });
  } else {
    loadDotenv({ path: path.join(appRoot, ".env") });
    if (process.env.NODE_ENV === "test") {
      loadDotenv({ path: path.join(appRoot, ".env.test"), override: true });
    }
  }
}

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  /** 生产用 127.0.0.1，避免 3000 直接对公网 */
  LISTEN_HOST: z.string().min(1).default("0.0.0.0"),
  /**
   * 反向代理跳数（Express `trust proxy`）。
   *
   * 生产前面有 nginx，若不设置，`req.ip` 恒为 127.0.0.1，
   * 所有客户端会共用一个限流桶（曾导致"登录尝试过于频繁"误伤全体用户）。
   * 默认 1（信任最近一层代理，从 X-Forwarded-For 取真实客户端 IP）。
   */
  TRUST_PROXY: z.coerce.number().int().min(0).max(3).default(1),
  /**
   * 农屿自有登录（学号 + 农屿密码）开关，**默认关闭**。
   *
   * 2026-11-01 撤下：当前 /login 无法验证统一认证，导致"自签 JWT 即可改任意学号密码"。
   * 重新启用前必须先落地服务端代验教务身份（见 docs/versions/农屿自有登录-尝试记录与后续方案.md）。
   * 置为 "1" 时挂载 /api/app/auth/login-password 与 /api/app/auth/password。
   */
  FEATURE_APP_PASSWORD_LOGIN: z.enum(["0", "1"]).default("0"),
  /** 自建热更新开关：1 时挂载 /api/app/ota 与 /api/admin/ota；关闭时不初始化 hot-updater */
  OTA_ENABLED: z.enum(["0", "1"]).default("0"),
  /** bundle 文件落盘目录 */
  OTA_STORAGE_DIR: z.string().min(1).default("/opt/nongyu-node/ota-storage"),
  /** bundle 下载地址前缀（nginx 静态映射到 OTA_STORAGE_DIR） */
  OTA_PUBLIC_BASE_URL: z.string().min(1).default("/ota"),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  MYSQL_HOST: z.string().min(1),
  MYSQL_PORT: z.coerce.number().int().positive().default(3306),
  MYSQL_USER: z.string().min(1),
  MYSQL_PASSWORD: z.string(),
  MYSQL_DATABASE: z.string().min(1),
  JWT_SECRET: z.string().min(16),
  /** App Access Token TTL，如 60d */
  JWT_APP_TTL: z.string().default("60d"),
  /**
   * 历史字段：Admin JWT 已改为不设 exp，读取后忽略。
   * 保留以免旧 .env 校验失败。
   */
  JWT_ADMIN_TTL: z.string().default("7d"),
  BCRYPT_COST: z.coerce.number().int().min(4).max(15).default(10),
  BUSINESS_TZ: z.string().default("Asia/Shanghai"),
  /**
   * 浏览器跨域白名单。留空 = 开发/test 放行本地 Vite Origin，生产禁止跨域（依赖 Nginx 同源反代）。
   * `*` = 任意 Origin（仅联调/过渡）；否则逗号分隔，如 `http://101.43.34.229,http://localhost:5173`
   */
  CORS_ORIGIN: z.string().default(""),
  INTERNAL_TOKEN: z.string().min(16),
  /** Track 根地址，无尾斜杠；Node 代理 Admin 指标时使用 */
  TRACK_BASE_URL: z
    .string()
    .min(1)
    .default("http://127.0.0.1:8082")
    .transform((value) => value.replace(/\/+$/, "")),
  SUPER_ADMIN_STUDENT_NO: z
    .string()
    .regex(/^\d{9}$/)
    .default("202308596"),
  /** 超管出厂默认密码；未配置时无库超管仅能靠已设哈希登录 */
  SUPER_ADMIN_DEFAULT_PASSWORD: z.string().default(""),
  /** 平台 LLM Key 池开关 */
  LLM_POOL_ENABLED: z
    .union([z.boolean(), z.enum(["true", "false", "1", "0"])])
    .default("true")
    .transform((v) => v === true || v === "true" || v === "1"),
  LLM_POOL_DEFAULT_MODEL: z.string().min(1).default("glm-4.7-flash"),
  LLM_POOL_DEFAULT_BASE_URL: z
    .string()
    .min(1)
    .default("https://open.bigmodel.cn/api/paas/v4")
    .transform((value) => value.replace(/\/+$/, "")),
  LLM_POOL_QUEUE_WAIT_MS: z.coerce.number().int().positive().default(15_000),
  LLM_POOL_FIRST_TOKEN_TIMEOUT_MS: z.coerce.number().int().positive().default(12_000),
  LLM_POOL_MAX_KEY_RETRIES: z.coerce.number().int().min(0).max(10).default(2),
  LLM_POOL_USER_DAILY_LIMIT: z.coerce.number().int().positive().default(100),
  LLM_POOL_LEASE_MAX_MS: z.coerce.number().int().positive().default(300_000),
  /** AES 密钥材料；池开启时加解密路径要求长度 ≥16 */
  LLM_KEY_ENCRYPTION_SECRET: z.string().default(""),
});

export type Env = z.infer<typeof envSchema>;

let cached: Env | null = null;

export function getEnv(): Env {
  if (cached) return cached;
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const detail = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid environment: ${detail}`);
  }
  cached = parsed.data;
  return cached;
}

export function resetEnvCache() {
  cached = null;
}
