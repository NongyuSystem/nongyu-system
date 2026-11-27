import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { isJiaowuSessionExpiredError } from "nongyu-tool-jiaowu";
import { toast } from "@/components/ui/toast";
import { useSessionStore } from "@/stores/session";
import {
  clearJiaowuSessionExpired,
  markJiaowuSessionExpired,
  useJiaowuSessionExpired,
} from "@/modules/jiaowu/auth/sessionExpiredStore";
import { clearJiaowuAspCookie } from "@/storage/mmkv";

export type JiaowuResource =
  | "notice"
  | "competition"
  | "progress"
  | "score"
  | "rank"
  | "exam"
  | "plan"
  | "course";

/** 请求被门控（根本没发出）的原因 */
export type JiaowuGatedReason = "not-logged-in" | "session-expired";

const STALE_MS: Record<JiaowuResource, number> = {
  notice: 3 * 60 * 1000,
  competition: 3 * 60 * 1000,
  exam: 10 * 60 * 1000,
  progress: 15 * 60 * 1000,
  score: 15 * 60 * 1000,
  rank: 15 * 60 * 1000,
  plan: 15 * 60 * 1000,
  course: 15 * 60 * 1000,
};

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
  staleTime?: number;
};

/**
 * 教务统一 Query：分资源 staleTime + 失败抛错 + 下拉刷新保留旧数据
 */
export function useJiaowuQuery<T>({
  resource,
  queryFn,
  requireAuth = false,
  staleTime,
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

  const query = useQuery({
    queryKey: requireAuth
      ? (["jiaowu", resource, studentId] as const)
      : (["jiaowu", resource] as const),
    enabled,
    staleTime: staleTime ?? STALE_MS[resource],
    refetchOnWindowFocus: false,
    retry: 1,
    queryFn: async () => {
      const res = await queryFn();
      if (!res.success) {
        throw new Error(res.message || "教务数据获取失败");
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
   * 下拉刷新：有旧数据时失败仅 Toast，不切整页失败态
   */
  const refresh = async () => {
    try {
      await query.refetch({ throwOnError: true });
    } catch (err) {
      if (query.data !== undefined) {
        const detail = err instanceof Error && err.message ? err.message : "请稍后重试";
        toast.error("刷新失败", {
          description: `已保留上次数据。${detail}`,
        });
      }
    }
  };

  return {
    ...query,
    refresh,
    studentId,
    /** 请求被门控（未发出）时为 true，页壳据此优先渲染重登入口而不是骨架屏 */
    isGated,
    gatedReason,
  };
}
