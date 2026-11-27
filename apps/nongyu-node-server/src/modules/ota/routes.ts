import { Router } from "express";
import type { NextFunction, Request, Response } from "express";
import { z } from "zod";
import { toNodeHandler } from "@hot-updater/server";
import { asyncHandler } from "../../middlewares/common.js";
import { requireAdminAuth } from "../../middlewares/auth.js";
import { fail, ok } from "../../lib/response.js";
import { ErrorCodes } from "../../lib/errors.js";
import { getHotUpdater } from "./hotUpdater.js";
import { createOtaStorageRouter } from "./storageRoutes.js";

/**
 * 热更新路由。
 *
 * 客户端（App）：`/api/app/ota` —— hot-updater 的 client handler，需按
 *   `checkForUpdate` 的协议访问；`/version` 是公开探活。
 * 管理端（CLI / 后续管理台）：`/api/admin/ota/raw` —— admin handler（protocol 2），
 *   由 `requireAdminAuth` 保护。
 */

export const otaClientRouter = Router();
/** 语义化管理接口：/api/admin/ota/* */
export const otaAdminRouter = Router();
/** hot-updater 原生 admin handler（CLI 用，admin protocol 2）：/api/admin/ota/raw/* */
export const otaAdminRawRouter = Router();

/** 懒初始化：首次请求才建 hot-updater 实例 */
function lazyClientHandler(req: Request, res: Response, next: NextFunction) {
  void toNodeHandler(getHotUpdater().handlers.client)(req, res, next).catch(next);
}

function lazyAdminHandler(req: Request, res: Response, next: NextFunction) {
  void toNodeHandler(getHotUpdater().handlers.admin)(req, res, next).catch(next);
}

/**
 * release 索引一次最多读多少条。管理端一页只有 20 个 bundle，200 条足够覆盖；
 * 超出部分直接忽略（列表仍正常返回，只是这些行没有 release 摘要），不报错。
 */
const RELEASE_SUMMARY_LIMIT = 200;

/** 一个 bundle 最多看多少条 release 记录（同一 bundle 可能被发布到多个渠道） */
const RELEASE_CANDIDATE_LIMIT = 50;

/** bundle 对应的 release 摘要：列表接口拍平到行上，页面据此渲染灰度状态 */
type ReleaseSummary = {
  releaseId: string;
  channel: string;
  enabled: boolean;
  /** 灰度百分比 0–100（千分制换算后的整数） */
  rollout: number;
  shouldForceUpdate: boolean;
  revision: number;
};

/**
 * rollout 千分制换算：hot-updater 的 `rollout_cohort_count` 取值 0–1000，
 * 1000 即 100%；管理端页面用 0–100 的百分比整数，故百分比 = 千分制 / 10 后取整。
 */
function toRolloutPercent(cohortCount: number): number {
  if (!Number.isFinite(cohortCount)) return 0;
  return Math.min(100, Math.max(0, Math.round(cohortCount / 10)));
}

/**
 * 建 `bundleId → release 摘要` 映射。
 *
 * 注意 releaseId vs bundleId：`bundleId` 是 bundle 表主键（一个安装包），
 * `releaseId` 是 release 表主键（一次「向某渠道发布」的策略记录，带 rollout /
 * enabled / revision）。二者不是一回事，也不能互相替代，调整灰度必须落到 releaseId。
 * 一个 bundle 可以被发布到多个渠道 → 可能有多条 release，这里优先取「启用中」的
 * 那一条，其次取最新（listReleases 按 id 倒序，uuidv7 单调递增即时间序）。
 */
async function buildReleaseSummaryMap(): Promise<Map<string, ReleaseSummary>> {
  const hotUpdater = getHotUpdater();
  const [releases, channels] = await Promise.all([
    hotUpdater.core.listReleases({
      limit: RELEASE_SUMMARY_LIMIT,
      order: "desc",
      filter: { kind: "all" },
    }),
    hotUpdater.core.listChannels(),
  ]);
  const channelNames = new Map<string, string>(
    channels.map((channel): [string, string] => [channel.id, channel.name]),
  );

  const summaryByBundleId = new Map<string, ReleaseSummary>();
  for (const release of releases) {
    // bundle_id 为 null 的记录不指向任何安装包（如清理后的墓碑），跳过
    if (release.bundle_id === null) continue;
    const existing = summaryByBundleId.get(release.bundle_id);
    // 已留下「启用中」的记录，或本条与已留下的都是停用：保留先到的（更新的那条）
    if (existing !== undefined && (existing.enabled || !release.enabled)) continue;
    summaryByBundleId.set(release.bundle_id, {
      releaseId: release.id,
      channel: channelNames.get(release.channel_id) ?? release.channel_id,
      enabled: release.enabled,
      rollout: toRolloutPercent(release.rollout_cohort_count),
      shouldForceUpdate: release.should_force_update,
      revision: release.revision,
    });
  }
  return summaryByBundleId;
}

/** 乐观锁冲突：hot-updater 的 ReleaseManagementError / ReleaseCatalogMutationError 都带 code 字段 */
function isVersionConflict(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  return (err as { code?: unknown }).code === "VERSION_CONFLICT";
}

/** 调整灰度入参：三个字段至少给一个；releaseId 可选，用于一个 bundle 对应多条 release 时明确指哪条 */
const rolloutBodySchema = z
  .object({
    rollout: z.number().int().min(0).max(100).optional(),
    enabled: z.boolean().optional(),
    targetCohorts: z.array(z.string().trim().min(1).max(64)).max(50).optional(),
    releaseId: z.string().trim().min(1).max(64).optional(),
  })
  .refine(
    (value) =>
      value.rollout !== undefined ||
      value.enabled !== undefined ||
      value.targetCohorts !== undefined,
    { message: "至少需要提供 rollout / enabled / targetCohorts 之一" },
  );

otaClientRouter.use(lazyClientHandler);

otaAdminRawRouter.use(requireAdminAuth);
// 存储路由必须在 admin handler 之前（后者只处理数据库相关的 /version /bundles 等）
otaAdminRawRouter.use(createOtaStorageRouter());
otaAdminRawRouter.use(lazyAdminHandler);

// 语义化接口同样属于管理端写操作（发布 / 回滚 / 删除 / 调整灰度），必须带管理员 Bearer 票；
// 之前这里漏挂中间件，路由实际是公开的，这里补齐（/raw 已在上面单独套过）。
otaAdminRouter.use(requireAdminAuth);

/** 语义化只读接口：给 web-admin 用，避免前端理解 admin protocol */
otaAdminRouter.get(
  "/channels",
  asyncHandler(async (_req, res) => {
    const channels = await getHotUpdater().core.listChannels();
    ok(res, channels);
  }),
);

otaAdminRouter.get(
  "/bundles",
  asyncHandler(async (req, res) => {
    const platformRaw = typeof req.query.platform === "string" ? req.query.platform : undefined;
    const platform = platformRaw === "android" || platformRaw === "ios" ? platformRaw : undefined;
    const limitRaw = Number(req.query.limit ?? 20);
    const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 100) : 20;
    const cursor = typeof req.query.cursor === "string" ? req.query.cursor : undefined;

    const rows = await getHotUpdater().core.listBundles({ limit, after: cursor, platform });
    // core.listBundles 返回 BundleDetail[]（{ bundle, patches, childCount } 的包装结构），
    // 管理端按顶层字段渲染，这里拍平成一行一个 bundle，避免前端多一层解包。
    // 同时把 release 摘要（releaseId / channel / enabled / rollout / shouldForceUpdate /
    // revision）拍平到顶层，页面据此展示灰度 Tag 并打开灰度弹窗。
    const releaseByBundleId = await buildReleaseSummaryMap();
    const items = rows.map((row) => {
      const wrapped = row as unknown as {
        bundle?: Record<string, unknown>;
        release?: Record<string, unknown>;
      };
      const bundle = wrapped.bundle ?? (row as unknown as Record<string, unknown>);
      const release = wrapped.release;
      const flattened = release ? { ...bundle, release } : bundle;
      const bundleId = typeof bundle.id === "string" ? bundle.id : null;
      const summary = bundleId === null ? undefined : releaseByBundleId.get(bundleId);
      // 没有 release 记录（未发布过）时保持原样，页面对这些行不显示灰度信息
      return summary === undefined ? flattened : { ...flattened, ...summary };
    });
    const total = await getHotUpdater().core.countBundles(platform);
    ok(res, { items, total });
  }),
);

otaAdminRouter.post(
  "/bundles/:id/promote",
  asyncHandler(async (req, res) => {
    const channel = typeof req.body?.channel === "string" ? req.body.channel : "";
    const action = req.body?.action === "move" ? "move" : "copy";
    if (!channel) {
      res.status(400).json({ code: 40001, message: "channel 必填", data: null });
      return;
    }
    const bundle = await getHotUpdater().core.getBundle(req.params.id);
    if (!bundle) {
      res.status(404).json({ code: 40403, message: "bundle 不存在", data: null });
      return;
    }
    const result = await getHotUpdater().core.promoteRelease({
      bundleId: req.params.id,
      targetChannel: channel,
      action,
    } as never);
    ok(res, result);
  }),
);

/**
 * 调整灰度：POST /api/admin/ota/bundles/:id/rollout
 *
 * 路径参数是 bundleId，但策略写入必须用 releaseId（release 表主键）——
 * 这里先按 bundle 反查它的 release 记录，再带 `expectedRevision` 做乐观锁写入。
 */
otaAdminRouter.post(
  "/bundles/:id/rollout",
  asyncHandler(async (req, res) => {
    const body = rolloutBodySchema.parse(req.body);
    const hotUpdater = getHotUpdater();

    // 同一 bundle 可被发布到多个渠道 → 可能有多条 release，按 id 倒序（新→旧）取：
    // 指定了 releaseId 就用指定的；否则优先启用中的那条，其次最新一条。
    const candidates = await hotUpdater.core.listReleases({
      limit: RELEASE_CANDIDATE_LIMIT,
      order: "desc",
      filter: { kind: "bundle", bundleId: req.params.id },
    });
    const target =
      body.releaseId === undefined
        ? (candidates.find((release) => release.enabled) ?? candidates[0])
        : candidates.find((release) => release.id === body.releaseId);
    if (target === undefined) {
      return fail(
        res,
        404,
        ErrorCodes.OTA_RELEASE_NOT_FOUND,
        "该 bundle 没有发布记录，无法调整灰度",
      );
    }

    const patch: {
      rolloutCohortCount?: number;
      enabled?: boolean;
      targetCohorts?: readonly string[];
    } = {};
    // rollout 千分制换算：页面百分比 0–100 → rollout_cohort_count 0–1000（×10）
    if (body.rollout !== undefined) patch.rolloutCohortCount = Math.round(body.rollout * 10);
    if (body.enabled !== undefined) patch.enabled = body.enabled;
    if (body.targetCohorts !== undefined) patch.targetCohorts = body.targetCohorts;

    try {
      const result = await hotUpdater.core.updateReleasePolicy({
        releaseId: target.id,
        expectedRevision: target.revision,
        patch,
      });
      const release = result.release;
      return ok(res, {
        // 回显写入后的生效值；result.release 为 null 时退化为旧值 / 入参
        rollout: toRolloutPercent(release?.rollout_cohort_count ?? target.rollout_cohort_count),
        enabled: release?.enabled ?? body.enabled ?? target.enabled,
      });
    } catch (err) {
      if (isVersionConflict(err)) {
        return fail(
          res,
          409,
          ErrorCodes.VERSION_CONFLICT,
          "该发布记录已被其他人修改，请刷新列表后重试",
          {
            releaseId: target.id,
          },
        );
      }
      throw err;
    }
  }),
);

otaAdminRouter.post(
  "/bundles/:id/delete",
  asyncHandler(async (req, res) => {
    await getHotUpdater().core.deleteBundles([req.params.id]);
    ok(res, null);
  }),
);
