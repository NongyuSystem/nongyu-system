# Spec：自建 OTA 客户端接入（切片一：只换客户端）

| 项       | 内容                                                                      |
| -------- | ------------------------------------------------------------------------- |
| 文档性质 | Spec（契约层：做什么、边界、验收）                                        |
| 需求来源 | `docs/versions/version5.md` 第 12–16 行「js bundle 代码热更新基建自搭建」 |
| 上游方案 | `docs/versions/version5-升级方案.md` §3.3                                 |
| 技术依据 | `docs/nongyu-rn-app/tech/JS热更自建-hot-updater文档整理.md`               |
| 状态     | **已确认（2026-10-30）**                                                  |
| 切片范围 | **仅客户端**。服务端、灰度下发、产物托管、自测流程属后续切片              |

> **服务端已就绪（按已定架构）／验收与发布链路见 [`../tech/热更新验收链路.md`](../tech/热更新验收链路.md)**
>
> - 服务端路由：客户端 `/api/app/ota`、管理端 `/api/admin/ota`；bundle 落服务器本地磁盘，由 nginx 以 `/ota/` 静态提供。
> - 发布：`scripts/ota-release.ps1`（参数与 env 见 `scripts/ota-deploy.env.example`；真值放 `scripts/ops/ota-deploy.env`，不入库）。
> - 本文只描述**客户端契约**（初始化/降级/版本页/签名）；服务端的落地进度、待实测项以验收文档 §1.1 与 §8 为准。
> - ⚠️ 两处与本文初稿的差异：① 正式链路只有 `npx hot-updater deploy`（1.1.5 无 `build`/`release` 拆分）；② 壳已内嵌公钥，发布必须签名（`signing` 配置尚未启用，见验收文档 §8-1）。

---

## 1. 背景

v4.0.4 的 OTA 完全依赖 Pushy SaaS（`react-native-update`）：客户端只有一个 58 行 Provider，读 `update.json` 的分平台 `appKey`，能力全部由第三方提供，产物托管/灰度/回滚/统计均不受自己控制。

v5 要将 OTA 迁移到自建的 hot-updater 体系。完整体系含「客户端 + 服务端 + 产物托管 + 灰度 + 自测流程」，一次做完风险过大，故拆切片。

**本切片只做客户端**：把 Pushy 依赖与代码彻底替换为 hot-updater 客户端，服务端地址走环境变量占位。

## 2. 目标

- 移除 `react-native-update` 及全部 Pushy 相关代码、配置、CLI 凭据。
- 接入 `@hot-updater/react-native`，具备：初始化、根组件包装、启动检查、设置页版本诊断。
- 客户端代码收进新包 `packages/nongyu-ota`（单包 + `./client` 子路径），为后续 `./server` 留位。
- 服务端地址可用 `EXPO_PUBLIC_OTA_BASE_URL` 配置；未配置时**安全降级**（不检查、不崩溃、设置页显示「未配置」）。

## 3. 边界（非目标）

本切片**不做**：

1. OTA 服务端（`createHotUpdater`、DB 表、对象存储、HTTPS）。
2. 灰度 / cohort / 强制更新 / 回滚的后台操作能力。
3. ~~产物签名~~ → **本轮已启用**（2026-10-30 决策，见 §4.5）。
4. 自测流程文档与真机验收（待服务端就绪）。
5. 旧壳（Pushy 时代）用户的热更兼容 —— 明确放弃：Pushy 客户端删除后，旧壳用户只能通过安装新 APK 升级。
6. 更新统计口径（hot-updater `insights` 与自研埋点如何并存的决策）。

## 4. 详细需求

### 4.1 依赖

| 包                          | 归属                         | 说明                                 |
| --------------------------- | ---------------------------- | ------------------------------------ |
| `@hot-updater/react-native` | `packages/nongyu-ota` deps   | 客户端运行时（含原生模块）           |
| `hot-updater`               | `apps/nongyu-rn-app` devDeps | CLI                                  |
| `@hot-updater/expo`         | `apps/nongyu-rn-app` devDeps | config plugin（prebuild 写原生工程） |
| `@hot-updater/standalone`   | `apps/nongyu-rn-app` devDeps | 自建 admin 仓库适配器（供后续切片）  |

版本统一以 catalog 管理，当前 `^1.1.5`。

### 4.2 配置项

| 变量 / 字段                | 位置                | 默认         | 说明                                                    |
| -------------------------- | ------------------- | ------------ | ------------------------------------------------------- |
| `EXPO_PUBLIC_OTA_BASE_URL` | `.env`              | 空           | OTA 服务根地址（无尾斜杠）；为空 = 未启用               |
| `EXPO_PUBLIC_OTA_API_KEY`  | `.env`              | 空           | 客户端 API Key（服务端启用 `apiKeys()` 后使用），可为空 |
| `channel`                  | `app.json` 插件参数 | `production` | 原生默认通道                                            |

### 4.3 行为

1. **初始化**：模块级 `HotUpdater.init({ baseURL, requestHeaders, onError, onNotifyAppReady })`，只执行一次。
2. **根组件包装**：`app/_layout.tsx` 默认导出用 `hotUpdater.wrap(...)` 包裹，语义＝检查 → 后台下载 → 下次冷启动生效。
3. **降级**：`EXPO_PUBLIC_OTA_BASE_URL` 为空时返回原组件（不包装、不请求），App 正常启动。
4. **设置页「版本」**：展示
   - 应用版本 / 构建号（`expo-application`，保留现有）
   - OTA 通道（`getChannel()`）、当前 Bundle ID（`getBundleId()`）
   - 未配置时显示「OTA 未配置」而非报错。
5. **错误不冒泡**：初始化与检查失败只记录（`onError`），不阻塞启动、不弹窗打扰。

### 4.4 清理项

- 删除：`src/modules/update/PushyUpdateProvider.tsx`、`src/modules/update/OtaCanaryToastHost.tsx`（临时验证码）、`update.json`、`update.json.example`、`.update`。
- `pnpm-workspace.yaml` 移除 `allowBuilds.react-native-update`。
- `.gitignore` 补 `.tmp-ota/`（内含 Pushy 签名私钥 `*.ppk`；**已于 2026-10-30 随清理一并删除**）。

## 4.5 产物签名（本轮启用）

启用理由：OTA 是「向所有用户下发可执行 JS」的通道，一次破防等于全员 RCE；且 `publicKeyPath` 属原生配置（会进指纹），
**现在不埋、以后要埋就必须重打原生壳**。既然本轮本来就要打壳，边际成本≈0。

| 项       | 值 / 约定                                                                                                      |
| -------- | -------------------------------------------------------------------------------------------------------------- |
| 算法     | RSA-SHA256，密钥 **4096 bit**                                                                                  |
| 公钥     | `apps/nongyu-rn-app/keys/public-key.pem`（SPKI PEM，**入库**，原生信任锚）                                     |
| 私钥     | `.keys/hot-updater-private-key.pem`（仓库根，**已加入 `.gitignore` 与 `.easignore`**，绝不入库、绝不进构建机） |
| 公钥指纹 | SPKI-SHA256 `c825f154a41c668d1ec5ec19e4fe5209795599a54f649b890f6e976a2a73c4ac`                                 |
| 插件参数 | `["@hot-updater/expo", { "channel": "production", "publicKeyPath": "./keys/public-key.pem" }]`                 |

三条硬纪律：

1. **私钥绝不进 EAS**：官方明确禁止通过 `eas.json` / EAS Secrets / 构建产物传递私钥；构建机只该看到公钥。
2. **公钥一旦发布不可更换**：协议无 key ID，换信任锚 = 装机用户全部收不到热更，只能靠新原生包换代。轮换需按官方「先发带新公钥的壳，再切 cohort」的流程做。
3. **私钥泄露的补救只有发新原生包**：OTA 自身无法救回。

对测试流程的影响（官方配置状态表）：

| 壳内公钥         | 发布是否签名 | 结果                         |
| ---------------- | ------------ | ---------------------------- |
| 无               | 不签         | 正常下发（未启用签名的状态） |
| **有（本轮起）** | 不签         | ❌ 更新被拒                  |
| 有               | 签且匹配     | ✅ 生效                      |
| 有               | 签但不匹配   | ❌ 部署/更新被拒             |

> 因此本轮壳产出后，**测试阶段的下发也必须带签名**（`hot-updater deploy` 读取 `.keys/` 私钥）。
> 但在 `EXPO_PUBLIC_OTA_BASE_URL` 为空期间，客户端不发起检查，签名配置处于空转状态，不影响日常预览。

## 5. 验收标准

| #   | 验收点       | 判据                                                                                                                  |
| --- | ------------ | --------------------------------------------------------------------------------------------------------------------- |
| A1  | 依赖替换完成 | `grep` 全仓无 `react-native-update` / `pushy` 代码引用（文档废弃说明除外）                                            |
| A2  | 可安装可编译 | `pnpm install` 通过；`pnpm --filter nongyu-rn-app type-check` 通过                                                    |
| A3  | 未配置时安全 | 不设 `EXPO_PUBLIC_OTA_BASE_URL`，App 正常启动，设置页显示「OTA 未配置」                                               |
| A4  | 已配置时可用 | 设了 `baseURL`（可指向不存在的服务），App 仍能启动；`onError` 有日志，不弹窗、不白屏                                  |
| A5  | 版本页正确   | 展示 app version / build / channel / bundleId 四项，旧 Pushy 文案清除                                                 |
| A6  | 原生壳       | `app.json` 已含 `@hot-updater/expo` 插件（含 `publicKeyPath`）；**需重新 prebuild + 打壳** 才生效                     |
| A7  | 公钥已内嵌   | prebuild 后 `AndroidManifest.xml` 出现 `com.hotupdater.PUBLIC_KEY`（iOS 为 `Info.plist` 的 `HOT_UPDATER_PUBLIC_KEY`） |

## 6. 风险与前置

| #   | 项                                 | 说明                                                                                         |
| --- | ---------------------------------- | -------------------------------------------------------------------------------------------- |
| R1  | 必然重打原生壳                     | 客户端原生模块变更。与「CAS 预览用现有壳」互斥，需分批打壳                                   |
| R2  | RN 0.86.2 + 新架构 + Hermes 兼容性 | 官方未声明上限，需 PoC 验证（属后续切片）                                                    |
| R3  | Node 版本                          | hot-updater CLI 要求 ≥22.23.4，本机 v22.22.3；仅影响 `deploy`，不影响本切片编译              |
| R4  | 无服务端 = 无灰度                  | 本切片完成后 OTA 能力为「可初始化、不可下发」，属预期                                        |
| R5  | workspace 包被 Expo autolink       | `nongyu-ota` 目前只有 JS，不涉及原生 autolink；`packages/*` 能否承载原生模块留待后续切片验证 |
