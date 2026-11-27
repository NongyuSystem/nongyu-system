import axios from "axios";
import type { DashboardLoadKey } from "../types/dashboard";
import { AdminApiError } from "./adminApi";
import { AUTH_ERROR_CODES } from "./constants";

/** 大屏单路请求的最多同时在途数。
 *
 * 大屏一次进入会拉 15 路数据；Track 端是「单连接 + 同步 better-sqlite3」，
 * 并发越高越只能在事件循环里排队，队尾请求很容易被上游超时判成 503。
 * 浏览器 HTTP/1.1 对同源也只有 6 条连接，一次性打满反而更容易在弱网下丢包。
 */
export const DASHBOARD_MAX_CONCURRENCY = 4;

/** 瞬态失败的重试次数（不含首次） */
const MAX_RETRIES = 2;
const RETRY_BASE_DELAY_MS = 400;
const RETRY_JITTER_MS = 150;
/** 单路请求重试的时间预算：超时类失败不再叠加一轮超时 */
const RETRY_BUDGET_MS = 12_000;

/** 简单信号量：限制在途请求数，避免一次性打满网关与 Track */
export function createRequestLimit(limit: number) {
  let active = 0;
  const waiting: Array<() => void> = [];

  function settle() {
    const next = waiting.shift();
    if (next) next();
  }

  return async function runLimited<T>(task: () => Promise<T>): Promise<T> {
    // 醒来后重新抢额度：名额可能已被同批的其它请求拿走
    while (active >= limit) {
      await new Promise<void>((resolve) => {
        waiting.push(resolve);
      });
    }
    active += 1;
    try {
      return await task();
    } finally {
      active -= 1;
      settle();
    }
  };
}

const RETRYABLE_CODES = new Set<number>([
  AUTH_ERROR_CODES.INTERNAL,
  AUTH_ERROR_CODES.RATE_LIMITED,
  AUTH_ERROR_CODES.TRACK_UNAVAILABLE,
  AUTH_ERROR_CODES.TRACK_BAD_GATEWAY,
]);

export function isTransientRequestError(err: unknown): boolean {
  if (err instanceof AdminApiError) {
    if (RETRYABLE_CODES.has(err.code)) return true;
    return err.httpStatus === 429 || err.httpStatus >= 500;
  }
  // axios 没有 response：超时、连接被重置、被浏览器中断——都值得重试
  if (axios.isAxiosError(err)) {
    return err.response ? err.response.status >= 500 : true;
  }
  return err instanceof Error && err.name === "AbortError";
}

/** 瞬态失败自动重试（指数退避 + 抖动）；鉴权/校验类错误直接抛出 */
export async function withTransientRetry<T>(task: () => Promise<T>): Promise<T> {
  const startedAt = Date.now();
  let attempt = 0;

  for (;;) {
    try {
      return await task();
    } catch (err) {
      attempt += 1;
      if (attempt > MAX_RETRIES) throw err;
      if (!isTransientRequestError(err)) throw err;
      if (Date.now() - startedAt >= RETRY_BUDGET_MS) throw err;
      const delay = RETRY_BASE_DELAY_MS * 2 ** (attempt - 1);
      await new Promise((resolve) => {
        setTimeout(resolve, delay + Math.floor(Math.random() * RETRY_JITTER_MS));
      });
    }
  }
}

const TRACK_LOAD_KEYS: ReadonlySet<DashboardLoadKey> = new Set<DashboardLoadKey>([
  "trackOverview",
  "screenViews",
  "screenDwell",
  "buttonClicks",
  "perfP50",
  "perfP95",
  "webVitalP50",
  "webVitalP95",
  "crashes",
  "dauTrend",
  "onlinePeakTrend",
  "shellVersions",
]);

/** 该路数据来自埋点服务（Track）而非本库 */
export function isTrackLoadKey(key: DashboardLoadKey): boolean {
  return TRACK_LOAD_KEYS.has(key);
}

export function dashboardErrorMessage(err: unknown, track: boolean): string {
  if (err instanceof AdminApiError) {
    if (err.code === AUTH_ERROR_CODES.ADMIN_REQUIRED) {
      return "当前会话无权查看大屏，请先在农屿 App 使用该学号登录完成建档。";
    }
    if (
      track &&
      (err.code === AUTH_ERROR_CODES.TRACK_UNAVAILABLE ||
        err.code === AUTH_ERROR_CODES.TRACK_BAD_GATEWAY)
    ) {
      return "埋点指标暂不可用";
    }
    return err.serverMessage;
  }
  return "网络异常，请稍后重试";
}

/**
 * 跑一路大屏请求：限并发 → 瞬态重试 → 只回填自己那一路的数据与错误。
 *
 * 关键约定：**任意一路失败只污染它自己的卡**，不再让一组 Promise.all 一起变红。
 * `runLimited` 由页面实例创建（`createRequestLimit`），避免上一份页面的在途请求
 * 把新页面的请求堵在队列里。
 */
export async function runKeyedTask<T>(options: {
  key: DashboardLoadKey;
  run: () => Promise<T>;
  apply: (value: T) => void;
  silent: boolean;
  runLimited: <R>(task: () => Promise<R>) => Promise<R>;
  setError: (key: DashboardLoadKey, message: string | null) => void;
  setPending: (key: DashboardLoadKey, pending: boolean) => void;
}): Promise<void> {
  const { key, run, apply, silent, runLimited, setError, setPending } = options;
  setPending(key, true);
  try {
    const value = await runLimited(() => withTransientRetry(run));
    apply(value);
    setError(key, null);
  } catch (err) {
    // 静默刷新失败不打断既有画面，保留上一次成功的数据
    if (!silent) setError(key, dashboardErrorMessage(err, isTrackLoadKey(key)));
  } finally {
    setPending(key, false);
  }
}
