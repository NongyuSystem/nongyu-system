/**
 * 教务传输模式。
 *
 * 直连是默认。只有登录页探测到教务不可达，或冷启动恢复了 WebVPN 票据时，才切到 webvpn。
 * 业务请求与 CAS 请求都走 {@link rewriteOutboundUrl}，避免漏改 service / Location。
 */

import { encodeWebVpnUrl } from "./encode";

export type JiaowuTransportMode = "direct" | "webvpn";

/** 需要编码的校内主机。其它主机（含已经是 webvpn 的地址）不动。 */
const REWRITE_HOSTS = new Set(["jiaowu.sicau.edu.cn", "auth.sicau.edu.cn"]);

let mode: JiaowuTransportMode = "direct";

/**
 * 单调递增的选择序号。
 *
 * 解决竞态：冷启动探测与登录页探测可能并发，先发起、后返回的探测
 * 会把用户刚做出的选择（例如刚关掉「校外访问」）覆盖掉。
 * 调用方用 {@link beginTransportChoice} 取号，结果返回后用
 * {@link isLatestTransportChoice} 判断是否已过期。
 */
let choiceSeq = 0;

/** 开始一次新的传输选择，返回本次序号 */
export function beginTransportChoice(): number {
  choiceSeq += 1;
  return choiceSeq;
}

/** 本次选择是否仍是最新的（false = 已被后续选择取代，应丢弃结果） */
export function isLatestTransportChoice(seq: number): boolean {
  return seq === choiceSeq;
}

/**
 * 当前传输模式
 */
export function getJiaowuTransport(): JiaowuTransportMode {
  return mode;
}

/**
 * 切换传输模式。直连时后续请求保持原 URL。
 *
 * 同时推进序号：任何更早发起、更晚返回的探测都会判为过期。
 */
export function setJiaowuTransport(next: JiaowuTransportMode): void {
  mode = next;
  choiceSeq += 1;
}

/**
 * 从绝对 URL 取出主机名。相对路径返回空串。
 */
function hostOf(url: string): string {
  const matched = /^https?:\/\/([^/?#]+)/i.exec(url);
  if (!matched?.[1]) return "";
  return matched[1].replace(/:\d+$/, "").toLowerCase();
}

/**
 * WebVPN 模式下改写校内绝对地址。直连模式原样返回。
 */
export function rewriteOutboundUrl(url: string): string {
  if (mode !== "webvpn" || !url) return url;
  const host = hostOf(url);
  if (!REWRITE_HOSTS.has(host)) return url;
  return encodeWebVpnUrl(url);
}
