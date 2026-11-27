/**
 * 教务会话过期状态（跨页面共享）。
 *
 * 背景：统一身份认证改造后教务会话过期无法静默重登，必须由用户主动重新登录。
 * 策略：**不自动跳页**，只在教务页的失败态上给出「重新登录教务」按钮，
 * 由用户点击后进入 `/jiaowu-reauth`。
 *
 * 用最小订阅实现（不引入额外 store 依赖）：`useSyncExternalStore` + 模块级状态。
 *
 * @module modules/jiaowu/auth/sessionExpiredStore
 */

import { useSyncExternalStore } from "react";

let expired = false;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

/** 标记教务会话已过期（由 useJiaowuQuery 在捕获过期错误时调用） */
export function markJiaowuSessionExpired(): void {
  if (expired) return;
  expired = true;
  emit();
}

/** 清除过期标记（重新登录成功 / 拉取到数据后调用） */
export function clearJiaowuSessionExpired(): void {
  if (!expired) return;
  expired = false;
  emit();
}

/** 读取当前标记（非 Hook 场景使用） */
export function isJiaowuSessionExpired(): boolean {
  return expired;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): boolean {
  return expired;
}

/** 订阅过期状态（教务页壳据此显示「重新登录」按钮） */
export function useJiaowuSessionExpired(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
