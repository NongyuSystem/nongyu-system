import { appStorage } from "@/storage/mmkv";
import type { JiaowuResource } from "@/modules/jiaowu/constants/resources";

/**
 * 教务数据本地持久化缓存（MMKV）。
 *
 * 语义（见 docs/nongyu-rn-app/tech/教务请求缓存方案.md v3）：
 * - 只在抓取成功后写入；空结果（`[]` / `null`）也算「已获取」，避免空学期反复打教务网。
 * - 只有「无缓存」才会触发首次抓取，否则一律等用户主动刷新。
 * - 键含学号作用域：公开资源（通知 / 竞赛）固定 `public`，其余按学号隔离，换号不串数据。
 *
 * @module modules/jiaowu/data/jiaowuCacheStore
 */

/** 缓存键前缀（含版本号：结构升级时递增，旧数据整体失效） */
const CACHE_PREFIX = "jiaowu:data:v1:";
/** 当前缓存结构版本 */
const CACHE_VERSION = 1;

/** 公开资源（不区分学号）的作用域名 */
export const PUBLIC_CACHE_SCOPE = "public";

/** 读缓存结果 */
export type JiaowuCacheSnapshot<T> = {
  data: T;
  /** 写入时间（epoch ms） */
  savedAt: number;
};

type StoredRecord<T> = {
  v: number;
  savedAt: number;
  data: T;
};

function cacheKey(resource: JiaowuResource, scope: string): string {
  return `${CACHE_PREFIX}${scope}:${resource}`;
}

/**
 * 读取某资源在某作用域下的缓存；无缓存 / 结构损坏 / 版本不符一律返回 null（等价「没缓存」）
 */
export function readJiaowuCache<T>(
  resource: JiaowuResource,
  scope: string,
): JiaowuCacheSnapshot<T> | null {
  const raw = appStorage.getString(cacheKey(resource, scope));
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as StoredRecord<T> | null;
    if (!parsed || typeof parsed !== "object") return null;
    if (parsed.v !== CACHE_VERSION) return null;
    if (typeof parsed.savedAt !== "number" || !Number.isFinite(parsed.savedAt)) return null;
    if (!("data" in parsed)) return null;
    return { data: parsed.data, savedAt: parsed.savedAt };
  } catch {
    return null;
  }
}

/**
 * 写入缓存。落盘失败（序列化异常 / 配额）只吞掉：页面数据已经拿到了，不该因缓存失败而报错
 */
export function writeJiaowuCache<T>(resource: JiaowuResource, scope: string, data: T): void {
  try {
    const record: StoredRecord<T> = { v: CACHE_VERSION, savedAt: Date.now(), data };
    appStorage.set(cacheKey(resource, scope), JSON.stringify(record));
  } catch {
    // 忽略：缓存是加速手段，不是数据来源
  }
}

/**
 * 清空本机全部教务缓存（登出 / 登录态失效）
 *
 * 连公开作用域（通知 / 竞赛）一起清：登出后不该残留任何教务痕迹。
 */
export function clearAllJiaowuCache(): void {
  for (const key of appStorage.getAllKeys()) {
    if (key.startsWith(CACHE_PREFIX)) appStorage.delete(key);
  }
}
