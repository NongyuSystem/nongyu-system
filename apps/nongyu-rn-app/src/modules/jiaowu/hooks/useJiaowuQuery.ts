import { CancelledError, useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { isJiaowuSessionExpiredError } from "nongyu-tool-jiaowu";
import { toast } from "@/components/ui/toast";
import { useSessionStore } from "@/stores/session";
import {
  clearJiaowuSessionExpired,
  markJiaowuSessionExpired,
  useJiaowuSessionExpired,
} from "@/modules/jiaowu/auth/sessionExpiredStore";
import {
  PUBLIC_CACHE_SCOPE,
  readJiaowuCache,
  writeJiaowuCache,
} from "@/modules/jiaowu/data/jiaowuCacheStore";
import type { JiaowuResource } from "@/modules/jiaowu/constants/resources";
import { clearJiaowuAspCookie } from "@/storage/mmkv";

export type { JiaowuResource };

/** 请求被门控（根本没发出）的原因 */
export type JiaowuGatedReason = "not-logged-in" | "session-expired";

type ToolResult<T> = {
  success: boolean;
  result: T;
  message?: string;
};

type UseJiaowuQueryOptions<T> = {
  resource: JiaowuResource;
  queryFn: () => Promise<ToolResult<T>>;
  /** 需登录时未登录不发请求 */
  requireAuth?: boolean;
};

/**
 * 写盘前的会话校验。
 *
 * 登出 / 登录态失效会把教务缓存清空，但抓取途中的请求仍会 resolve：
 * 此时把结果写回 MMKV 等于「清完又复活」。只允许仍是发起时那个账号的请求落盘；
 * 公开资源（通知 / 竞赛）不分账号，始终可写。
 */
function canWriteCache(scope: string): boolean {
  if (scope === PUBLIC_CACHE_SCOPE) return true;
  return useSessionStore.getState().profile?.studentId === scope;
}

/**
 * 教务统一 Query：**本地持久化缓存 + 仅手动刷新**。
 *
 * 口径（tech/教务请求缓存方案.md v3）：
 * - 有本地缓存 → 首屏直接用 `initialData` 渲染，`staleTime: Infinity` 保证不做任何自动重取；
 * - 无本地缓存 → 抓取一次，成功即落盘（MMKV），空结果也落盘；
 * - 只有用户主动刷新（顶栏按钮 / 下拉 / 重试）才会再次打教务网；
 * - 刷新失败时有旧数据只 Toast，不把整页打回失败态。
 */
export function useJiaowuQuery<T>({
  resource,
  queryFn,
  requireAuth = false,
}: UseJiaowuQueryOptions<T>) {
  const studentId = useSessionStore((s) => s.profile?.studentId);
  // 订阅 token：重新登录后 token 变化会触发重算，避免"登录了但 query 仍禁用"
  const token = useSessionStore((s) => s.token);
  /** 教务会话过期订阅（过期时禁用请求，由页壳给出重登入口） */
  const sessionExpired = useJiaowuSessionExpired();

  /**
   * 门控只看两件事：**是否已登录** + **会话是否被标记过期**。
   *
   * 历史实现曾以「MMKV 里是否存有 ASP Cookie 字符串」为准，但 RN 的 XHR 读不到
   * `Set-Cookie`，真实会话只在原生 Cookie 罐（`withCredentials`）里：
   * 这串 Cookie 永远是空的 → `enabled` 恒为 false → 成绩/排名/考试/进度/培养方案
   * 永远不发请求，页面停在骨架屏。会话是否真的有效，交给请求结果去判定。
   */
  const isGated = requireAuth && (!studentId || sessionExpired);
  const gatedReason: JiaowuGatedReason | null = isGated
    ? studentId
      ? "session-expired"
      : "not-logged-in"
    : null;
  const enabled = !isGated;

  /** 缓存作用域：公开资源不分账号，其余按学号隔离（换号必然换键，不串数据） */
  const cacheScope = requireAuth ? (studentId ?? null) : PUBLIC_CACHE_SCOPE;

  /** 冷启动首屏直接吃落盘数据；门控或无缓存时为 null（走首次抓取或空态） */
  const cached = useMemo(
    () => (enabled && cacheScope ? readJiaowuCache<T>(resource, cacheScope) : null),
    [cacheScope, enabled, resource],
  );

  const query = useQuery({
    queryKey: requireAuth
      ? (["jiaowu", resource, studentId] as const)
      : (["jiaowu", resource] as const),
    enabled,
    // 永不「过期」：杜绝 SWR 式后台自动刷新，数据只由用户手动刷新
    staleTime: Number.POSITIVE_INFINITY,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: 1,
    initialData: cached?.data,
    initialDataUpdatedAt: cached?.savedAt,
    queryFn: async () => {
      const res = await queryFn();
      if (!res.success) {
        throw new Error(res.message || "教务数据获取失败");
      }
      // 抓取成功即落盘：下一次冷启动不必再打教务网（写前校验会话，避免登出后写回个人数据）
      if (cacheScope && canWriteCache(cacheScope)) {
        writeJiaowuCache(resource, cacheScope, res.result);
      }
      return res.result;
    },
  });

  /**
   * 教务会话过期：**不自动跳页**，只标记状态；
   * 教务页壳（JiaowuPageShell）据此把失败态换成带「重新登录教务」按钮的提示。
   */
  useEffect(() => {
    if (!query.error) return;
    if (!isJiaowuSessionExpiredError(query.error)) return;
    markJiaowuSessionExpired();
    // 死会话不要留到下次冷启动
    clearJiaowuAspCookie();
  }, [query.error]);

  // 重新拿到数据说明会话已恢复，清掉过期标记
  useEffect(() => {
    if (query.data === undefined) return;
    clearJiaowuSessionExpired();
  }, [query.data]);

  // token 变化（重新登录成功）后让 enabled 重算
  void token;

  /**
   * 主动刷新：有旧数据时失败仅 Toast，不切整页失败态。
   * 页壳顶栏按钮 / 下拉刷新 / 回到顶部 / 失败页重试都复用它，页面不再各写一套。
   *
   * 互斥：三个入口可能在同一帧被触发，用 ref 保证只有一次在飞请求；
   * 配合 `cancelRefetch: false`，已在进行中的请求会被复用而不是取消
   * （取消会抛 `CancelledError`，旧实现会据此误报「刷新失败」）。
   */
  const { refetch, data } = query;
  const refreshingRef = useRef(false);
  const refresh = useCallback(async () => {
    if (refreshingRef.current) return;
    refreshingRef.current = true;
    try {
      await refetch({ throwOnError: true, cancelRefetch: false });
    } catch (err) {
      // 卸载 / 主动取消不是失败，不打扰用户
      if (err instanceof CancelledError) return;
      if (data !== undefined) {
        const detail = err instanceof Error && err.message ? err.message : "请稍后重试";
        toast.error("刷新失败", {
          description: `已保留上次数据。${detail}`,
        });
      }
    } finally {
      refreshingRef.current = false;
    }
  }, [data, refetch]);

  return {
    ...query,
    refresh,
    studentId,
    /** 请求被门控（未发出）时为 true，页壳据此优先渲染重登入口而不是骨架屏 */
    isGated,
    gatedReason,
  };
}
