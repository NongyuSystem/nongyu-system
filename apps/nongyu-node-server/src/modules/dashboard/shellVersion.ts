import { toIsoUtc } from "../../lib/time.js";

/**
 * 壳版本分布的业务归一化（纯函数，便于单测）。
 * 口径见 docs/nongyu-web-admin/specs/数据大屏-壳版本分布.md。
 */

/** 自研 OTA 新壳从 5.x 起；4.x 及以下为 Pushy 老壳 */
export const MODERN_SHELL_MIN_MAJOR = 5;

/** 壳版本区间；30 天 = Track 原始事件保留上限 */
export type ShellVersionRange = 1 | 7 | 30;

export type ShellKind = "modern" | "legacy" | "unknown";

/** 壳版本一行（版本 × 平台），人数按用户去重 */
export type ShellVersionItem = {
  appVersion: string;
  versionCode: number | null;
  platform: string;
  shell: ShellKind;
  /** 无 device_id，与 userCount 同值（1 用户 ≈ 1 设备） */
  deviceCount: number;
  userCount: number;
  lastSeenAt: string | null;
  /** 0–1 小数，四舍五入到 4 位 */
  share: number;
};

/** 按壳（新壳 / 老壳 / 未知）汇总 */
export type ShellVersionTotal = {
  shell: ShellKind;
  deviceCount: number;
  share: number;
};

export type ShellVersionSummary = {
  days: ShellVersionRange;
  from: string;
  to: string;
  totalDeviceCount: number;
  items: ShellVersionItem[];
  shellTotals: ShellVersionTotal[];
};

const SHELL_TOTAL_ORDER: readonly ShellKind[] = ["modern", "legacy", "unknown"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/**
 * 取主版本号：只认 `X.` 形态，避免把 `0.0.0-dev`、空串等误判成新壳。
 */
export function shellMajor(version: string): number | null {
  const matched = /^(\d+)\./.exec(version.trim());
  if (!matched) return null;
  const major = Number(matched[1]);
  return Number.isFinite(major) ? major : null;
}

/**
 * 新壳 / 老壳 / 未知；`major>=5` 新壳，`1<=major<5` 老壳，其余（含 0.x 开发态）未知。
 */
export function classifyShell(version: string): ShellKind {
  const major = shellMajor(version);
  if (major === null || major < 1) return "unknown";
  return major >= MODERN_SHELL_MIN_MAJOR ? "modern" : "legacy";
}

/** 占比：0–1 小数，分母为 0 时返回 0，避免 NaN 传到前端 */
export function shareOf(part: number, total: number): number {
  if (!Number.isFinite(part) || !Number.isFinite(total) || total <= 0) return 0;
  return Math.round((part / total) * 10_000) / 10_000;
}

/**
 * 把 Track `/v1/admin/shell-versions` 的原始行归一成大屏契约。
 * 用户数按版本降序；同一壳的人数求和后重算占比，保证三片之和为 1（四舍五入误差除外）。
 */
export function mapShellVersions(
  raw: unknown,
  versionCodeOf: (platform: string, version: string) => number | null,
  range: { days: ShellVersionRange; from: string; to: string },
): ShellVersionSummary {
  const record = isRecord(raw) ? raw : {};
  const rawItems = Array.isArray(record.items) ? record.items : [];

  const items: ShellVersionItem[] = [];
  let totalDeviceCount = 0;
  for (const entry of rawItems) {
    const row = isRecord(entry) ? entry : {};
    const appVersion = asString(row.app_version).trim();
    if (!appVersion) continue;
    const userCount = asNumber(row.user_count);
    if (userCount <= 0) continue;
    const platform = asString(row.platform).trim();
    const lastSeenAtMs = asNumber(row.last_seen_at_ms);
    totalDeviceCount += userCount;
    items.push({
      appVersion,
      versionCode: versionCodeOf(platform, appVersion),
      platform,
      shell: classifyShell(appVersion),
      deviceCount: userCount,
      userCount,
      lastSeenAt: lastSeenAtMs > 0 ? toIsoUtc(new Date(lastSeenAtMs)) : null,
      share: 0,
    });
  }

  items.sort((a, b) => {
    if (a.userCount === b.userCount) return a.appVersion < b.appVersion ? 1 : -1;
    return b.userCount - a.userCount;
  });
  for (const item of items) {
    item.share = shareOf(item.deviceCount, totalDeviceCount);
  }

  const totalsByShell = new Map<ShellKind, number>();
  for (const item of items) {
    totalsByShell.set(item.shell, (totalsByShell.get(item.shell) ?? 0) + item.deviceCount);
  }
  const shellTotals: ShellVersionTotal[] = [];
  for (const shell of SHELL_TOTAL_ORDER) {
    const deviceCount = totalsByShell.get(shell) ?? 0;
    if (deviceCount <= 0) continue;
    shellTotals.push({ shell, deviceCount, share: shareOf(deviceCount, totalDeviceCount) });
  }

  return {
    days: range.days,
    from: range.from,
    to: range.to,
    totalDeviceCount,
    items,
    shellTotals,
  };
}
