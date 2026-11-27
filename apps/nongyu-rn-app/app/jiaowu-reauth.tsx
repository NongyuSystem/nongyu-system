/**
 * 教务会话过期 · 重新登录 路由。
 *
 * 由 `useJiaowuQuery` 在捕获 `JiaowuSessionExpiredError` 时跳转进来；
 * 独立于全局 `/login`（后者被 AuthRoot 用作未登录门禁，已登录用户会被弹走）。
 */
export { JiaowuReauthScreen as default } from "@/modules/jiaowu/screens/JiaowuReauthScreen";
