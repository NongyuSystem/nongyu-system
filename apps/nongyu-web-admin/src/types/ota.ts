/**
 * 自建 OTA（hot-updater）管理端类型。
 *
 * 后端返回的是 hot-updater 的 Bundle / Release 摘要，字段命名可能与
 * `@hot-updater/protocol` 的 `Bundle` 不同（bundle 本身没有 channel/appVersion，
 * 这些来自 release 或 metadata）。因此这里全部按「可选」建模，由
 * `src/lib/otaApi.ts` 做归一化与缺省处理。
 */

/** 原生平台（hot-updater `Platform`）。 */
export type OtaPlatform = "ios" | "android";

/** 展示用平台：后端若给未知值，统一落到 unknown 而不是猜。 */
export type OtaBundlePlatform = OtaPlatform | "unknown";

/** 表格一行 Bundle（已归一化，未知字段为 null）。 */
export type OtaBundleRow = {
  /** hot-updater bundle id（uuidv7） */
  id: string;
  /**
   * release 表主键（releaseId）。注意与上面的 bundle id 不同：
   * bundleId 指向一个安装包，releaseId 指向「某次向某渠道发布」的策略记录，
   * 灰度（rollout / enabled / revision）都挂在 release 上。后端未下发时为 undefined。
   */
  releaseId?: string;
  platform: OtaBundlePlatform;
  /** Bundle 当前所在渠道（来自 release 摘要；后端未下发时为 null） */
  channel: string | null;
  /** 构建时的原生 app 版本（metadata.app_version） */
  appVersion: string | null;
  fingerprintHash: string | null;
  /** 统一归一化为 ISO 字符串，便于 formatAdminDateTime 展示 */
  createdAt: string | null;
  enabled: boolean | null;
  /** 灰度百分比 0–100 整数（后端由 rollout_cohort_count 千分制 / 10 换算） */
  rollout?: number;
  /** release 的乐观锁版本号，调整策略时回传后端做并发校验 */
  revision?: number;
  /** 字节数 */
  fileSize: number | null;
  gitCommitHash: string | null;
  message: string | null;
  targetAppVersion: string | null;
  shouldForceUpdate: boolean | null;
  fileHash: string | null;
  /** 原始 metadata，保留未知字段便于排查（不直接渲染） */
  metadata: Record<string, unknown> | null;
};

/** `GET /api/admin/ota/bundles` 归一化后的分页结果。 */
export type OtaBundlePage = {
  items: OtaBundleRow[];
  total: number;
  /** keyset 下一页游标；null 表示没有下一页 */
  nextCursor: string | null;
};

export type OtaBundleListQuery = {
  platform?: OtaPlatform;
  limit?: number;
  cursor?: string;
};

/** `GET /api/admin/ota/channels` 一行。 */
export type OtaChannel = {
  id: string;
  name: string;
};

/** promote：copy = 发布到目标渠道（源渠道保留）；move = 回滚（指针移动） */
export type OtaPromoteAction = "copy" | "move";

export type OtaPromoteBody = {
  channel: string;
  action?: OtaPromoteAction;
};

/**
 * 调整灰度（`POST /api/admin/ota/bundles/:id/rollout`）入参。
 * 三个字段至少给一个；`rollout` 是页面口径的百分比整数（0–100），
 * 后端负责换算成 hot-updater 的千分制 `rollout_cohort_count`（×10）。
 */
export type OtaRolloutBody = {
  rollout?: number;
  enabled?: boolean;
  /** 定向 cohort 列表；传空数组表示清空定向 */
  targetCohorts?: string[];
};

/** 调整灰度返回：后端回显写入后的生效值 */
export type OtaRolloutResult = {
  /** 灰度百分比 0–100 整数 */
  rollout: number;
  enabled: boolean;
};
