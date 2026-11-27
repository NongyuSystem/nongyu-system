# Spec：WebVPN 传输适配（校外访问，默认关闭）

| 项       | 内容                                                               |
| -------- | ------------------------------------------------------------------ |
| 状态     | 已落地（2026-10-30，5-dev）；**全局开关默认关闭**                  |
| 来源     | test 分支提交 `416b1df feat(jiaowu): 校外直连失败时经 WebVPN 登录` |
| 技术依据 | [`tech/WebVPN探索.md`](../tech/WebVPN探索.md)                      |
| 上位方案 | `docs/versions/version5-升级方案.md` 项二（2-b webvpn 通道）       |

## 1. 背景

校园网外经常访问不到 `jiaowu.sicau.edu.cn`。川农 WebVPN 是**网瑞达 wengine** 无客户端 HTTPS 反向代理：
把目标站主机名加密成路径段，由网关代发请求。

关键事实（真机实测）：

| 事实                                                                                      | 影响                                          |
| ----------------------------------------------------------------------------------------- | --------------------------------------------- |
| 编码格式 `/{scheme}/{key_hex+AES-CFB(host)}/{明文 path}?query`，`key=iv=wrdvpnisthebest!` | 客户端要自己算，RN 不执行学校注入的 `main.js` |
| 门户 CAS appid `aea49a21-…` 与教务 appid `b54a2f27-…` **不同且不可混用**                  | 校外可能要点两次验证码                        |
| 统一认证 API 经代理**未登录 VPN 也能 200**                                                | 取图/换票不必先登门户                         |
| 教务页经代理**必须已完成门户登录**，否则 302 `/login`                                     | 报名/成绩等业务页强依赖门户票据               |
| 票据 `wengine_vpn_ticket*` 在 `webvpn` 域、HttpOnly、会话级                               | RN 读不到；→ 冷启动需重新登录（本版接受）     |

## 2. 目标与**关键决策**

- ✅ 提供**全局开关**（设置 → 校外访问），**默认关闭**。
- ✅ 关闭时：不探测、不改写、行为与改造前完全一致。
- ✅ 开启时：登录页探测直连；不可达则切 WebVPN，先门户验证码再教务验证码。
- ✅ 编解码与传输切换下沉到 `nongyu-tool-jiaowu`，App 只做开关与界面。

## 3. 边界（非目标）

1. 不做服务端代请求，不把 WebVPN 编成任意 URL 代理（避免 SSRF）。
2. 不实现 iOS 原生模块、不实现「HttpOnly 票据导出 → SecureStore」——**这需要新增原生模块，会作废当前 dev 壳**，留待后续专门一次打壳。
3. 不保证免第二次验证码（学校侧无持久 SSO 的强证据）。
4. 校外模式下暂不支持「手机验证码登录」入口（门户需先按学号密码认证）。

## 4. 实现要点

| 层     | 文件                                                               | 说明                                                                                |
| ------ | ------------------------------------------------------------------ | ----------------------------------------------------------------------------------- |
| 编码   | `packages/nongyu-tool-jiaowu/core/webvpn/encode.ts`                | AES-128-CFB、`segment_size=128`、主机名右补 `0` 到 16 字节、只取 host 长度          |
| 传输   | `core/webvpn/transport.ts`                                         | `direct` / `webvpn` 模式 + `rewriteOutboundUrl()`（仅改写 `jiaowu`/`auth` 两个域）  |
| 请求   | `core/utils/request.ts`                                            | 请求拦截器改写 URL；响应拦截器把「被 302 回 webvpn 登录页」也判定为会话失效         |
| 登录   | `core/login/cas.ts`                                                | `prepareJiaowuTransport(allowWebVpn)`、`loginWebVpnPortal()`、`probeDirectJiaowu()` |
| 开关   | `apps/nongyu-rn-app/src/modules/settings/store/webvpnPrefStore.ts` | MMKV `app:webvpn_enabled`，缺省 `false`                                             |
| 界面   | `src/modules/settings/screens/WebVpnSettingsScreen.tsx`            | 开关 + 四条说明；关闭时立即 `setJiaowuTransport("direct")`                          |
| 登录页 | `src/modules/jiaowu/components/JiaowuLoginForm.tsx`                | 进入时读开关 → 取对应验证码；校外显示提示条；两段式验证码                           |

## 5. 验收

| #   | 判据                                                                                |
| --- | ----------------------------------------------------------------------------------- |
| A1  | 开关关闭（默认）：登录流程、请求 URL 与改造前完全一致（不探测、不改写）             |
| A2  | 开关开启 + 校园网：探测直连成功，仍走直连（一次验证码）                             |
| A3  | 开关开启 + 校外：显示「校外模式」提示条，先门户验证码；若教务仍要认证则提示再输一次 |
| A4  | 编码器对 `auth.sicau.edu.cn` / `jiaowu.sicau.edu.cn` 的密文与探索笔记一致           |
| A5  | 关闭开关后立即回到直连，不需重启 App                                                |
| A6  | 票据/密码不出现在日志与埋点                                                         |
