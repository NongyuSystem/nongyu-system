import { AdminApiError, adminApi, unwrapData } from "./adminApi";
import type { ApiEnvelope } from "./adminApi";
import {
  ADMIN_OTA_BUNDLES_PATH,
  ADMIN_OTA_CHANNELS_PATH,
  ADMIN_OTA_RELEASES_PATH,
  AUTH_ERROR_CODES,
  DEFAULT_OTA_BUNDLE_LIMIT,
} from "./constants";
import type {
  OtaBundleListQuery,
  OtaBundlePage,
  OtaBundlePlatform,
  OtaBundleRow,
  OtaChannel,
  OtaPromoteBody,
  OtaRolloutBody,
  OtaRolloutResult,
} from "../types/ota";

export type {
  OtaBundleListQuery,
  OtaBundlePage,
  OtaBundlePlatform,
  OtaBundleRow,
  OtaChannel,
  OtaPlatform,
  OtaPromoteAction,
  OtaPromoteBody,
  OtaRolloutBody,
  OtaRolloutResult,
} from "../types/ota";

/**
 * 自建 OTA 管理端接口封装（hot-updater）。
 *
 * 后端契约按 `{ code, message, data }` 信封返回，非 0 由 axios 拦截器统一 reject
 * 成 `AdminApiError`，与 adminApi 其它接口保持一致。
 *
 * 归一化策略：后端字段命名尚未最终对齐（bundle 字段可能平铺、也可能嵌一层
 * `release`，版本号可能落在 `metadata.app_version`），这里对同一语义收多个候选键，
 * 取第一个命中值；拿不到就留 null，绝不猜值。
 */

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** 取多个候选键里第一个非空值 */
function readFirst(record: UnknownRecord, keys: readonly string[]): unknown {
  for (const key of keys) {
    const value = record[key];
    if (value !== undefined && value !== null) return value;
  }
  return undefined;
}

function readAcross(sources: readonly UnknownRecord[], keys: readonly string[]): unknown {
  for (const source of sources) {
    const value = readFirst(source, keys);
    if (value !== undefined) return value;
  }
  return undefined;
}

function readString(record: UnknownRecord, keys: readonly string[]): string | null {
  return asString(readFirst(record, keys));
}

function asString(value: unknown): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed === "" ? null : trimmed;
  }
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function asBoolean(value: unknown): boolean | null {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (normalized === "true" || normalized === "1" || normalized === "yes") return true;
    if (normalized === "false" || normalized === "0" || normalized === "no") return false;
  }
  return null;
}

/** 秒级 / 毫秒级 / ISO 字符串 → ISO 字符串 */
function asIsoTime(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    const ms = value > 1e11 ? value : value * 1000;
    const fromNumber = new Date(ms);
    return Number.isNaN(fromNumber.getTime()) ? null : fromNumber.toISOString();
  }
  const text = asString(value);
  if (text === null) return null;
  if (/^\d+$/.test(text)) return asIsoTime(Number(text));
  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function asPlatform(value: unknown): OtaBundlePlatform {
  const text = asString(value)?.toLowerCase();
  return text === "ios" || text === "android" ? text : "unknown";
}

/** 灰度百分比：只认 0–100 的数字（后端已做过千分制换算），取整；其他值视为未知 */
function asRolloutPercent(value: unknown): number | null {
  const parsed = asNumber(value);
  if (parsed === null || parsed < 0 || parsed > 100) return null;
  return Math.round(parsed);
}

/** 渠道名：后端可能给字符串、也可能给 `{ id, name }` 对象 */
function asChannelName(value: unknown): string | null {
  if (isRecord(value)) {
    return (
      readString(value, ["name", "label", "channel", "channelName"]) ??
      readString(value, ["id", "key"])
    );
  }
  return asString(value);
}

function normalizeChannel(raw: unknown): OtaChannel | null {
  if (typeof raw === "string") {
    const name = raw.trim();
    return name === "" ? null : { id: name, name };
  }
  if (!isRecord(raw)) return null;
  const name = readString(raw, ["name", "label", "channel", "channelName", "channel_name"]);
  const id = readString(raw, ["id", "channelId", "channel_id", "key"]) ?? name;
  if (id === null) return null;
  return { id, name: name ?? id };
}

/**
 * 单行 bundle 归一化。候选键覆盖：hot-updater 的 snake_case 行、CLI 的 camelCase
 * `Bundle`、以及平铺了 release 摘要的联表结果。
 */
function normalizeBundle(raw: unknown): OtaBundleRow | null {
  if (!isRecord(raw)) return null;
  const id = readString(raw, ["id", "bundleId", "bundle_id"]);
  if (id === null) return null;

  const release = isRecord(raw.release) ? raw.release : null;
  const metadata = isRecord(raw.metadata) ? raw.metadata : null;
  /** bundle 自身字段 + 内嵌 release 摘要 */
  const sources: readonly UnknownRecord[] = release === null ? [raw] : [raw, release];
  /** 版本号/commit 也可能落在 metadata 里 */
  const deepSources: readonly UnknownRecord[] =
    metadata === null ? sources : [metadata, ...sources];

  // releaseId vs bundle id：前者是 release 表主键（灰度策略挂在它上面），
  // 后者是 bundle 主键。后端未下发 release 摘要时这三个字段整体缺失。
  const releaseId = asString(readAcross(sources, ["releaseId", "release_id"]));
  const rollout = asRolloutPercent(readAcross(sources, ["rollout", "rolloutPercent"]));
  const revision = asNumber(readAcross(sources, ["revision"]));

  return {
    id,
    ...(releaseId === null ? {} : { releaseId }),
    platform: asPlatform(readAcross(sources, ["platform"])),
    channel: asChannelName(
      readAcross(sources, ["channel", "channelName", "channel_name", "channelId", "channel_id"]),
    ),
    appVersion: asString(readAcross(deepSources, ["appVersion", "app_version", "appVersionName"])),
    fingerprintHash: asString(
      readAcross(sources, ["fingerprintHash", "fingerprint_hash", "fingerprint"]),
    ),
    createdAt: asIsoTime(
      readAcross(sources, ["createdAt", "created_at", "createdAtMs", "created_at_ms"]),
    ),
    enabled: asBoolean(readAcross(sources, ["enabled", "isEnabled", "is_enabled"])),
    ...(rollout === null ? {} : { rollout }),
    ...(revision === null ? {} : { revision }),
    fileSize: asNumber(
      readAcross(sources, ["fileSize", "file_size", "byteSize", "byte_size", "size"]),
    ),
    gitCommitHash: asString(
      readAcross(deepSources, ["gitCommitHash", "git_commit_hash", "gitCommit"]),
    ),
    message: asString(readAcross(sources, ["message"])),
    targetAppVersion: asString(readAcross(sources, ["targetAppVersion", "target_app_version"])),
    shouldForceUpdate: asBoolean(
      readAcross(sources, ["shouldForceUpdate", "should_force_update", "forceUpdate"]),
    ),
    fileHash: asString(
      readAcross(sources, ["fileHash", "file_hash", "manifestFileHash", "manifest_file_hash"]),
    ),
    metadata,
  };
}

function malformed(what: string): AdminApiError {
  return new AdminApiError(AUTH_ERROR_CODES.INTERNAL, `${what}格式异常`, 500);
}

/** GET /api/admin/ota/channels */
export async function listOtaChannels(): Promise<OtaChannel[]> {
  const response = await adminApi.get<ApiEnvelope<unknown>>(ADMIN_OTA_CHANNELS_PATH);
  const data = unwrapData<unknown>(response.data);
  let rawList: unknown[] | null = null;
  if (Array.isArray(data)) {
    rawList = data;
  } else if (isRecord(data) && Array.isArray(data.items)) {
    rawList = data.items;
  }
  if (rawList === null) throw malformed("渠道列表");
  return rawList.map(normalizeChannel).filter((channel): channel is OtaChannel => channel !== null);
}

/**
 * GET /api/admin/ota/bundles?platform=&limit=&cursor=
 *
 * keyset 分页：优先用后端下发的 `nextCursor`；未下发时，若「还有更多」为真
 * （后端 `hasMore`，否则退化为本页是否满页）则用本页最后一条 id 作游标。
 */
export async function listOtaBundles(query: OtaBundleListQuery = {}): Promise<OtaBundlePage> {
  const limit = query.limit ?? DEFAULT_OTA_BUNDLE_LIMIT;
  const response = await adminApi.get<ApiEnvelope<unknown>>(ADMIN_OTA_BUNDLES_PATH, {
    params: {
      platform: query.platform,
      limit,
      cursor: query.cursor,
    },
  });
  const data = unwrapData<unknown>(response.data);
  if (!isRecord(data)) throw malformed("Bundle 列表");

  const rawItems: unknown[] = Array.isArray(data.items) ? data.items : [];
  const items = rawItems.map(normalizeBundle).filter((row): row is OtaBundleRow => row !== null);

  const total = asNumber(data.total) ?? items.length;
  const explicitCursor = readString(data, ["nextCursor", "next_cursor"]);
  const hasMore = asBoolean(readFirst(data, ["hasMore", "has_more"]));
  const canAdvance = hasMore ?? items.length >= limit;
  const lastId = items.length > 0 ? (items[items.length - 1]?.id ?? null) : null;
  const nextCursor = explicitCursor ?? (canAdvance ? lastId : null);

  return { items, total, nextCursor };
}

/** POST /api/admin/ota/bundles/:id/promote —— 发布（copy）/ 回滚（move）到指定渠道 */
export async function promoteOtaBundle(bundleId: string, body: OtaPromoteBody): Promise<void> {
  await adminApi.post<ApiEnvelope<unknown>>(
    `${ADMIN_OTA_BUNDLES_PATH}/${encodeURIComponent(bundleId)}/promote`,
    body,
  );
}

/** POST /api/admin/ota/bundles/:id/delete */
export async function deleteOtaBundle(bundleId: string): Promise<void> {
  await adminApi.post<ApiEnvelope<unknown>>(
    `${ADMIN_OTA_BUNDLES_PATH}/${encodeURIComponent(bundleId)}/delete`,
  );
}

/**
 * POST /api/admin/ota/bundles/:id/rollout —— 调整灰度 / 启用暂停。
 *
 * 入参 `rollout` 是百分比整数（0–100），后端换算成千分制写入 release 策略；
 * 传 bundleId 即可，后端按 bundle 反查 releaseId。返回后端回显的生效值，
 * 拿不到时返回 null（页面按「已提交」处理并刷新列表）。
 */
export async function setBundleRollout(
  bundleId: string,
  body: OtaRolloutBody,
): Promise<OtaRolloutResult | null> {
  const response = await adminApi.post<ApiEnvelope<unknown>>(
    `${ADMIN_OTA_BUNDLES_PATH}/${encodeURIComponent(bundleId)}/rollout`,
    body,
  );
  const data = unwrapData<unknown>(response.data);
  if (!isRecord(data)) return null;
  const rollout = asRolloutPercent(data.rollout);
  const enabled = asBoolean(data.enabled);
  if (rollout === null || enabled === null) return null;
  return { rollout, enabled };
}

/** GET /api/admin/ota/releases?channel= —— 形状由后端决定，这里不做猜测式归一化 */
export async function listOtaReleases(channel: string): Promise<unknown[]> {
  const response = await adminApi.get<ApiEnvelope<unknown>>(ADMIN_OTA_RELEASES_PATH, {
    params: { channel },
  });
  const data = unwrapData<unknown>(response.data);
  return Array.isArray(data) ? data : [];
}
